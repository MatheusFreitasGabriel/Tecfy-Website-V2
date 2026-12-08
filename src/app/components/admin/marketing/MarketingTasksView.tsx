"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FaBullseye,
  FaCalendarDay,
  FaCheck,
  FaChevronLeft,
  FaChevronRight,
  FaFire,
  FaGripVertical,
  FaPlus,
  FaStar,
  FaTrash,
  FaWandMagicSparkles,
} from "react-icons/fa6";
import { postContentTypes, type PostContentType } from "@/lib/admin/crm/options";
import type { AdminUserOption } from "@/lib/admin/crm/types";
import type { FieldErrors } from "@/lib/admin/crm/validation";
import { addDays, emptyPostForm, type PostForm } from "@/lib/admin/marketing/marketingValidation";
import { weekStart } from "@/lib/admin/marketing/marketingMetrics";
import {
  builtinDates,
  dayPlan,
  hasSchedule,
  heatmap,
  mixProgress,
  onTimeRate,
  overduePosts,
  scheduleLabel,
  streak,
  suggestType,
  totalCompliance,
  channelCompliance,
} from "@/lib/admin/marketing/marketingSchedule";
import type { MarketingChannel, PostRow, SpecialDate } from "@/lib/admin/marketing/types";
import Button from "../form/Button";
import Modal from "../form/Modal";
import FilterTabs from "../shared/FilterTabs";
import { ReloadButton } from "../shared/ListControls";
import ConsistencyHeatmap from "./ConsistencyHeatmap";
import ContentCalendar, { DRAG_TYPE } from "./ContentCalendar";
import PostFormModal from "./PostFormModal";
import PublishModal from "./PublishModal";
import ScheduleModal from "./ScheduleModal";
import SpecialDateModal from "./SpecialDateModal";
import { Panel } from "./marketingCharts";
import { ChannelAvatar, FORMAT_ICON, Kpi, colorVar, integer, mktRequest, percent, shortDay } from "./marketingVisuals";

interface MarketingTasksViewProps {
  channels: MarketingChannel[];
  posts: PostRow[];
  dates: SpecialDate[];
  admins: AdminUserOption[];
  basePath: string;
  currentUid: string;
  today: string;
}

const MONTH_FMT = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
const monthLabel = (day: string) => {
  const s = MONTH_FMT.format(new Date(`${day.slice(0, 7)}-01T12:00:00Z`));
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const lastOfMonth = (day: string) => {
  const d = new Date(`${day.slice(0, 7)}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1, 0);
  return d.toISOString().slice(0, 10);
};
const shiftMonth = (day: string, n: number) => {
  const d = new Date(`${day.slice(0, 7)}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
};
const pct = (r: number | null) => (r === null ? "—" : percent.format(r));

type CreateState = { day: string; channelId: string; type: PostContentType };

/** Marketing → Tarefas do marketing: metas de frequência, Hoje, calendário de conteúdo, consistência e datas especiais. */
export default function MarketingTasksView({ channels: allChannels, posts: serverPosts, dates, admins, basePath, currentUid, today }: MarketingTasksViewProps) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const refresh = () => startRefresh(() => router.refresh());
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("");
  const [view, setView] = useState<"mes" | "semana">("mes");
  const [anchor, setAnchor] = useState(`${today.slice(0, 7)}-01`);
  const [weekAnchor, setWeekAnchor] = useState(weekStart(today));
  const [showHolidays, setShowHolidays] = useState(true);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [publishing, setPublishing] = useState<PostRow | null>(null);
  const [creating, setCreating] = useState<CreateState | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createFields, setCreateFields] = useState<FieldErrors>({});
  const [dateModal, setDateModal] = useState<string | null>(null);
  // Reagendamentos otimistas (somem quando chega a lista nova do servidor).
  const [moved, setMoved] = useState<{ base: PostRow[]; map: Record<string, string | null> }>({ base: serverPosts, map: {} });
  const movedMap = useMemo<Record<string, string | null>>(() => (moved.base === serverPosts ? moved.map : {}), [moved, serverPosts]);

  const active = useMemo(() => allChannels.filter((c) => !c.archived), [allChannels]);
  const channels = useMemo(() => (filter ? active.filter((c) => c.id === filter) : active), [active, filter]);
  const byId = useMemo(() => new Map(allChannels.map((c) => [c.id, c])), [allChannels]);
  const posts = useMemo(() => {
    const ids = new Set(channels.map((c) => c.id));
    return serverPosts.filter((p) => ids.has(p.channel_id)).map((p) => (p.id in movedMap ? { ...p, planned_date: movedMap[p.id] } : p));
  }, [serverPosts, channels, movedMap]);
  const allDates = useMemo(() => {
    const year = Number(today.slice(0, 4));
    const builtin = showHolidays ? [year - 1, year, year + 1].flatMap(builtinDates) : [];
    return [...dates, ...builtin].sort((a, b) => a.date.localeCompare(b.date));
  }, [dates, showHolidays, today]);

  const week = weekStart(today);
  const weekEnd = addDays(week, 6);
  const monthStart = `${today.slice(0, 7)}-01`;
  const stats = useMemo(() => {
    const todayPlan = dayPlan(channels, posts, today);
    return {
      week: totalCompliance(channels, posts, week, weekEnd),
      month: totalCompliance(channels, posts, monthStart, lastOfMonth(today)),
      today: {
        slots: todayPlan.reduce((s, c) => s + c.slots, 0),
        done: todayPlan.reduce((s, c) => s + (c.slots ? Math.min(c.published.length, c.slots) : 0), 0),
      },
      onTime: onTimeRate(posts, addDays(today, -29), today),
      overdue: overduePosts(posts, today),
      streak: streak(channels, posts, today),
      heat: heatmap(channels, posts, today, 26),
      todayPlan,
    };
  }, [channels, posts, today, week, weekEnd, monthStart]);
  const ideas = useMemo(() => posts.filter((p) => ["ideia", "roteiro", "pronto"].includes(p.status) && !p.planned_date).sort((a, b) => a.title.localeCompare(b.title, "pt-BR")), [posts]);
  const pillars = useMemo(() => [...new Set(serverPosts.flatMap((p) => (p.pillar ? [p.pillar] : [])))].sort((a, b) => a.localeCompare(b, "pt-BR")), [serverPosts]);
  const scheduled = active.filter(hasSchedule);
  const disabled = busy || refreshing;

  const flash = (tone: "success" | "error", text: string) => setNotice({ tone, text });

  const move = async (postId: string, day: string | null) => {
    const post = serverPosts.find((p) => p.id === postId);
    if (!post) return;
    if (post.status === "publicado") {
      flash("error", "Post publicado não muda de data. Edite a data de publicação na página do post.");
      return;
    }
    const current = postId in movedMap ? movedMap[postId] : post.planned_date;
    if (current === day) return;
    setMoved({ base: serverPosts, map: { ...movedMap, [postId]: day } });
    setBusy(true);
    const result = await mktRequest(`${basePath}/api/crm/marketing/posts/${postId}`, "PATCH", { planned_date: day });
    setBusy(false);
    if (!result.ok) {
      const { [postId]: _undo, ...rest } = movedMap;
      void _undo;
      setMoved({ base: serverPosts, map: rest });
      flash("error", result.text);
      return;
    }
    flash("success", day ? `“${post.title}” agendado para ${shortDay(day, true)}.` : `“${post.title}” voltou para o banco de ideias.`);
    refresh();
  };

  const openCreate = (day: string, channelId?: string) => {
    const channel = byId.get(channelId ?? "") ?? channels[0];
    if (!channel) {
      flash("error", "Crie um canal no Operacional primeiro.");
      return;
    }
    setCreateError(null);
    setCreateFields({});
    setCreating({ day, channelId: channel.id, type: suggestType(channel, serverPosts, weekStart(day)) });
  };

  const createPost = async (form: PostForm, channelId?: string) => {
    if (!channelId) return;
    setBusy(true);
    setCreateError(null);
    const result = await mktRequest<{ id: string }>(`${basePath}/api/crm/marketing/posts`, "POST", { request_id: crypto.randomUUID(), channel_id: channelId, post: form });
    setBusy(false);
    if (!result.ok) {
      setCreateError(result.text);
      setCreateFields(result.fields ?? {});
      return;
    }
    setCreating(null);
    flash("success", form.status === "publicado" ? "Post registrado. A tarefa de coletar as análises foi criada para daqui a 14 dias." : "Post agendado no calendário.");
    refresh();
  };

  const removeDate = async (d: SpecialDate) => {
    setBusy(true);
    const result = await mktRequest(`${basePath}/api/crm/marketing/dates`, "DELETE", { id: d.id });
    setBusy(false);
    if (!result.ok) flash("error", result.text);
    else {
      flash("success", "Data removida.");
      refresh();
    }
  };

  const upcoming = allDates.filter((d) => d.date >= today && d.date <= addDays(today, 60));
  const calendarAnchor = view === "mes" ? anchor : weekAnchor;
  const calendarTitle = view === "mes" ? monthLabel(anchor) : `${shortDay(weekAnchor)} – ${shortDay(addDays(weekAnchor, 6), true)}`;
  const step = (n: number) => (view === "mes" ? setAnchor(shiftMonth(anchor, n)) : setWeekAnchor(addDays(weekAnchor, 7 * n)));

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-col gap-2">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-admin-text-hint">Marketing</p>
          <h1 className="text-[28px] font-semibold leading-[34px] text-text-primary">Tarefas do marketing</h1>
          <p className="max-w-[640px] text-sm text-admin-text-description">Quantos posts sair por dia em cada canal, o calendário de conteúdo e o quanto da meta você está cumprindo.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Canal"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="h-11 border border-admin-button-border bg-transparent px-3 text-sm font-medium text-text-primary outline-none focus:border-white/60"
          >
            <option value="" className="bg-background">
              Todos os canais
            </option>
            {active.map((c) => (
              <option key={c.id} value={c.id} className="bg-background">
                {c.name}
              </option>
            ))}
          </select>
          <Button variant="secondary" icon={FaBullseye} onClick={() => setScheduleOpen(true)} disabled={disabled}>
            Metas de frequência
          </Button>
          <Button icon={FaWandMagicSparkles} onClick={() => setPlanOpen(true)} disabled={disabled || !scheduled.length}>
            Planejar semana
          </Button>
          <ReloadButton onClick={refresh} reloading={refreshing} />
        </div>
      </header>

      {notice && (
        <p role={notice.tone === "error" ? "alert" : "status"} className={`rounded-lg px-4 py-3 text-sm font-medium ${notice.tone === "error" ? "bg-admin-danger/10 text-admin-danger" : "bg-admin-success/10 text-admin-success"}`}>
          {notice.text}
        </p>
      )}

      {!active.length ? (
        <div className="flex flex-col items-start gap-3 rounded-xl bg-admin-card p-8">
          <p className="text-base font-semibold text-text-primary">Nenhum canal ainda</p>
          <p className="text-sm text-admin-text-description">Crie os canais (Instagram, LinkedIn…) no Operacional e depois defina a meta de frequência de cada um aqui.</p>
          <Link href={`${basePath}/marketing/operacional`} className="text-sm font-semibold text-admin-accent hover:underline">
            Ir para o Operacional
          </Link>
        </div>
      ) : (
        <>
          {!scheduled.length && (
            <div className="flex flex-col gap-3 rounded-xl border border-dashed border-admin-card-border p-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-admin-text-description">
                <strong className="text-text-primary">Defina as metas de frequência</strong> (quantos posts por dia em cada canal) para ver as vagas no calendário e as porcentagens.
              </p>
              <Button icon={FaBullseye} onClick={() => setScheduleOpen(true)}>
                Definir metas
              </Button>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-6">
            <Kpi label="Meta da semana" value={pct(stats.week.ratio)} hint={`${integer.format(stats.week.done)} de ${integer.format(stats.week.slots)} vagas`} tip="Posts publicados nesta semana (seg–dom) ÷ vagas da meta de frequência." />
            <Kpi label="Hoje" value={stats.today.slots ? `${stats.today.done}/${stats.today.slots}` : "—"} hint={stats.today.slots ? (stats.today.done >= stats.today.slots ? "Meta do dia cumprida" : `Faltam ${stats.today.slots - stats.today.done}`) : "Sem vagas hoje"} />
            <Kpi label="No prazo" value={pct(stats.onTime.ratio)} hint={`${stats.onTime.onTime} de ${stats.onTime.total} nos últimos 30 dias`} tip="Posts publicados na data planejada (ou antes), entre os que tinham data planejada." />
            <Kpi label="Atrasados" value={integer.format(stats.overdue.length)} hint="Planejados e ainda não postados" />
            <Kpi label="Sequência" value={`${stats.streak.current} ${stats.streak.current === 1 ? "dia" : "dias"}`} hint={`Recorde: ${stats.streak.best}`} tip="Dias seguidos cumprindo a meta de todos os canais. Dias sem vagas não contam nem quebram a sequência." />
            <Kpi label="Meta do mês" value={pct(stats.month.ratio)} hint={`${integer.format(stats.month.done)} de ${integer.format(stats.month.slots)} vagas`} />
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <Panel title="Hoje" subtitle={shortDay(today, true)}>
              <TodayPanel
                plan={stats.todayPlan}
                byId={byId}
                basePath={basePath}
                disabled={disabled}
                onPublish={setPublishing}
                onCreate={(channelId) => openCreate(today, channelId)}
              />
            </Panel>
            <Panel title="Meta da semana por canal" subtitle={`${shortDay(week)} – ${shortDay(weekEnd, true)}`}>
              <WeekGoals channels={channels} posts={posts} week={week} weekEnd={weekEnd} />
            </Panel>
          </div>

          <section className="flex flex-col gap-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-semibold text-text-primary">Calendário de conteúdo</h2>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1">
                  <button type="button" aria-label="Anterior" onClick={() => step(-1)} className="inline-flex h-9 w-9 items-center justify-center text-admin-text-description hover:bg-white/5 hover:text-text-primary">
                    <FaChevronLeft aria-hidden className="h-3 w-3" />
                  </button>
                  <span className="min-w-[170px] text-center text-sm font-semibold text-text-primary">{calendarTitle}</span>
                  <button type="button" aria-label="Próximo" onClick={() => step(1)} className="inline-flex h-9 w-9 items-center justify-center text-admin-text-description hover:bg-white/5 hover:text-text-primary">
                    <FaChevronRight aria-hidden className="h-3 w-3" />
                  </button>
                </div>
                <Button
                  variant="ghost"
                  icon={FaCalendarDay}
                  onClick={() => {
                    setAnchor(`${today.slice(0, 7)}-01`);
                    setWeekAnchor(weekStart(today));
                  }}
                >
                  Hoje
                </Button>
                <FilterTabs label="Visualização" value={view} options={[{ value: "mes", label: "Mês" }, { value: "semana", label: "Semana" }]} onChange={setView} />
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-admin-text-label">
                  <input type="checkbox" checked={showHolidays} onChange={(e) => setShowHolidays(e.target.checked)} className="accent-white" />
                  Datas comemorativas
                </label>
                <Button variant="secondary" icon={FaStar} onClick={() => setDateModal(today)} disabled={disabled}>
                  Data especial
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 2xl:grid-cols-[minmax(0,1fr)_280px]">
              <ContentCalendar view={view} anchor={calendarAnchor} channels={channels} posts={posts} dates={allDates} today={today} basePath={basePath} busy={busy} onMove={move} onCreate={openCreate} />
              <IdeaBank ideas={ideas} byId={byId} basePath={basePath} busy={busy} onDropBack={(id) => move(id, null)} />
            </div>
            <p className="text-xs text-admin-text-hint">Arraste um post (ou uma ideia do banco) para outro dia para reagendar. Clique num dia para criar um post nele. Vagas tracejadas = posts que faltam para a meta.</p>
          </section>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <Panel
              title="Consistência"
              subtitle="Últimos 6 meses"
              action={
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-admin-stage-amber">
                  <FaFire aria-hidden className="h-3.5 w-3.5" />
                  {stats.streak.current} {stats.streak.current === 1 ? "dia" : "dias"} · recorde {stats.streak.best}
                </span>
              }
            >
              <ConsistencyHeatmap weeks={stats.heat} />
            </Panel>
            <Panel title="Atrasados" subtitle="Planejados para antes de hoje e não postados">
              {!stats.overdue.length ? (
                <p className="text-sm text-admin-text-hint">Nada atrasado. 👏</p>
              ) : (
                <ul className="flex flex-col divide-y divide-admin-divider">
                  {stats.overdue.slice(0, 12).map((p) => {
                    const ch = byId.get(p.channel_id);
                    return (
                      <li key={p.id} className="flex flex-wrap items-center gap-3 py-2.5">
                        {ch && <ChannelAvatar channel={ch} size="sm" />}
                        <div className="min-w-0 flex-1">
                          <Link href={`${basePath}/marketing/operacional/posts/${p.id}`} className="block truncate text-sm font-semibold text-text-primary hover:underline">
                            {p.title}
                          </Link>
                          <p className="text-xs text-admin-danger">Planejado para {shortDay(p.planned_date!, true)}</p>
                        </div>
                        <div className="flex gap-1">
                          <button type="button" disabled={disabled} onClick={() => move(p.id, today)} className="h-8 px-2.5 text-xs font-semibold text-admin-text-label hover:bg-white/5 disabled:opacity-40">
                            Para hoje
                          </button>
                          <button type="button" disabled={disabled} onClick={() => setPublishing(p)} className="h-8 px-2.5 text-xs font-semibold text-admin-success hover:bg-admin-success/10 disabled:opacity-40">
                            Marcar postado
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>
          </div>

          <Panel title="Datas especiais" subtitle="Próximos 60 dias" action={<Button variant="ghost" icon={FaPlus} onClick={() => setDateModal(today)} disabled={disabled}>Adicionar</Button>}>
            {!upcoming.length ? (
              <p className="text-sm text-admin-text-hint">Nenhuma data nos próximos 60 dias.</p>
            ) : (
              <ul className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
                {upcoming.map((d) => (
                  <li key={d.id} className="flex items-start gap-3 rounded-lg bg-admin-drawer-card px-4 py-3">
                    <span className="w-12 shrink-0 text-center">
                      <span className="block text-lg font-semibold leading-6 text-text-primary">{d.date.slice(8)}</span>
                      <span className="block text-[10px] font-semibold uppercase text-admin-text-hint">{shortDay(d.date).split(" ").at(-1)}</span>
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-text-primary">{d.title}</p>
                      <p className="text-xs text-admin-text-hint">
                        {d.builtin ? "Comemorativa" : d.kind === "tema" ? "Tema do período" : d.kind === "lancamento" ? "Lançamento" : "Comemorativa"}
                        {d.notes ? ` · ${d.notes}` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <button type="button" onClick={() => openCreate(d.date)} disabled={disabled} className="h-7 px-2 text-xs font-semibold text-admin-accent hover:bg-white/5 disabled:opacity-40">
                        Criar post
                      </button>
                      {!d.builtin && (
                        <button type="button" aria-label={`Remover ${d.title}`} onClick={() => removeDate(d)} disabled={disabled} className="inline-flex h-7 w-7 items-center justify-center text-admin-text-hint hover:text-admin-danger disabled:opacity-40">
                          <FaTrash aria-hidden className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </>
      )}

      {scheduleOpen && (
        <ScheduleModal
          channels={allChannels}
          basePath={basePath}
          initialChannelId={filter || undefined}
          onClose={() => setScheduleOpen(false)}
          onSaved={(n) => {
            setScheduleOpen(false);
            flash("success", n ? "Metas de frequência salvas." : "Nada mudou.");
            refresh();
          }}
        />
      )}
      {planOpen && (
        <PlanWeekModal
          basePath={basePath}
          today={today}
          byId={byId}
          onClose={() => setPlanOpen(false)}
          onDone={(created) => {
            setPlanOpen(false);
            flash("success", created ? `${created} ${created === 1 ? "rascunho criado" : "rascunhos criados"} no calendário. Agora é só completar tema e roteiro.` : "A semana já estava planejada.");
            refresh();
          }}
        />
      )}
      {publishing && (
        <PublishModal
          post={publishing}
          channelName={byId.get(publishing.channel_id)?.name ?? "Canal"}
          basePath={basePath}
          onClose={() => setPublishing(null)}
          onDone={() => {
            setPublishing(null);
            flash("success", "Marcado como postado. A tarefa de coletar as análises foi criada para daqui a 14 dias.");
            refresh();
          }}
        />
      )}
      {creating && (
        <PostFormModal
          mode="create"
          channelName=""
          channelOptions={active.map((c) => ({ value: c.id, label: c.name }))}
          initialChannelId={creating.channelId}
          initial={{ ...emptyPostForm(admins.some((a) => a.uid === currentUid) ? currentUid : "", creating.day < today ? "publicado" : "ideia"), content_type: creating.type, planned_date: creating.day, ...(creating.day < today ? { published_date: creating.day } : {}) }}
          admins={admins}
          pillars={pillars}
          basePath={basePath}
          busy={busy}
          serverError={createError}
          serverFields={createFields}
          onClose={() => setCreating(null)}
          onSubmit={createPost}
        />
      )}
      {dateModal && (
        <SpecialDateModal
          basePath={basePath}
          initialDate={dateModal}
          onClose={() => setDateModal(null)}
          onSaved={() => {
            setDateModal(null);
            flash("success", "Data especial adicionada ao calendário.");
            refresh();
          }}
        />
      )}
    </div>
  );
}

function TodayPanel({
  plan,
  byId,
  basePath,
  disabled,
  onPublish,
  onCreate,
}: {
  plan: ReturnType<typeof dayPlan>;
  byId: Map<string, MarketingChannel>;
  basePath: string;
  disabled: boolean;
  onPublish: (p: PostRow) => void;
  onCreate: (channelId: string) => void;
}) {
  const rows = plan.filter((c) => c.slots > 0 || c.published.length || c.planned.length);
  if (!rows.length) return <p className="text-sm text-admin-text-hint">Nenhum post planejado nem vaga de meta para hoje.</p>;
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((row) => {
        const ch = byId.get(row.channel_id)!;
        const missing = Math.max(0, row.slots - row.published.length - row.planned.length);
        const met = row.slots > 0 && row.published.length >= row.slots;
        return (
          <li key={row.channel_id} style={colorVar(ch.color)} className="flex flex-col gap-2 rounded-lg border-l-2 border-(--pc) bg-admin-drawer-card px-4 py-3">
            <div className="flex items-center gap-3">
              <ChannelAvatar channel={ch} size="sm" />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-text-primary">{ch.name}</span>
              <span className={`text-xs font-semibold ${met ? "text-admin-success" : "text-admin-text-description"}`}>
                {row.slots ? `${row.published.length}/${row.slots}` : `${row.published.length} postado(s)`}
                {met && " ✓"}
              </span>
            </div>
            {row.published.map((p) => (
              <PostLine key={p.id} post={p} basePath={basePath} done />
            ))}
            {row.planned.map((p) => (
              <PostLine key={p.id} post={p} basePath={basePath} action={
                <button type="button" disabled={disabled} onClick={() => onPublish(p)} className="inline-flex h-8 shrink-0 items-center gap-1.5 bg-white px-3 text-xs font-bold text-background hover:bg-white/85 disabled:opacity-40">
                  <FaCheck aria-hidden className="h-3 w-3" />
                  Marcar postado
                </button>
              } />
            ))}
            {missing > 0 && (
              <button type="button" disabled={disabled} onClick={() => onCreate(ch.id)} className="flex items-center gap-2 rounded border border-dashed border-(--pc)/50 px-3 py-2 text-left text-xs font-semibold text-(--pc) hover:bg-(--pc)/10 disabled:opacity-40">
                <FaPlus aria-hidden className="h-2.5 w-2.5" />
                Falta {missing} no {ch.name} · criar
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function PostLine({ post, basePath, done = false, action }: { post: PostRow; basePath: string; done?: boolean; action?: React.ReactNode }) {
  const Icon = FORMAT_ICON[post.content_type];
  return (
    <div className="flex items-center gap-3 pl-1">
      <Icon aria-hidden className="h-3 w-3 shrink-0 text-(--pc)" />
      <Link href={`${basePath}/marketing/operacional/posts/${post.id}`} className={`min-w-0 flex-1 truncate text-sm hover:underline ${done ? "text-admin-text-hint line-through" : "text-admin-text-label"}`}>
        {post.title}
      </Link>
      <span className="hidden text-xs text-admin-text-hint sm:inline">{postContentTypes.label(post.content_type)}</span>
      {done ? <FaCheck aria-label="postado" className="h-3 w-3 shrink-0 text-admin-success" /> : action}
    </div>
  );
}

function WeekGoals({ channels, posts, week, weekEnd }: { channels: MarketingChannel[]; posts: PostRow[]; week: string; weekEnd: string }) {
  const list = channels.filter(hasSchedule);
  if (!list.length) return <p className="text-sm text-admin-text-hint">Sem metas de frequência definidas.</p>;
  return (
    <ul className="flex flex-col gap-4">
      {list.map((c) => {
        const r = channelCompliance(c, posts, week, weekEnd);
        const mix = mixProgress(c, posts, week);
        return (
          <li key={c.id} style={colorVar(c.color)} className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <ChannelAvatar channel={c} size="sm" />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-text-primary">{c.name}</span>
              <span className="text-xs font-semibold text-admin-text-description">
                {r.done}/{r.slots} · {pct(r.ratio)}
              </span>
            </div>
            {r.slots > 0 && (
              <div className="h-1.5 w-full overflow-hidden bg-admin-badge" role="progressbar" aria-valuemin={0} aria-valuemax={r.slots} aria-valuenow={Math.min(r.done, r.slots)} aria-label={`${c.name}: meta da semana`}>
                <div className="h-full bg-(--pc)" style={{ width: `${Math.round((r.ratio ?? 0) * 100)}%` }} />
              </div>
            )}
            {mix.length > 0 && (
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {mix.map((m) => {
                  const Icon = FORMAT_ICON[m.type];
                  return (
                    <span key={m.type} title={m.planned ? `${m.planned} planejado(s)` : undefined} className={`inline-flex items-center gap-1 text-xs font-medium ${m.done >= m.target ? "text-admin-success" : "text-admin-text-hint"}`}>
                      <Icon aria-hidden className="h-2.5 w-2.5" />
                      {postContentTypes.label(m.type)} {m.done}/{m.target}
                    </span>
                  );
                })}
              </div>
            )}
            <p className="text-[11px] text-admin-text-hint">{scheduleLabel(c)}</p>
          </li>
        );
      })}
    </ul>
  );
}

function IdeaBank({ ideas, byId, basePath, busy, onDropBack }: { ideas: PostRow[]; byId: Map<string, MarketingChannel>; basePath: string; busy: boolean; onDropBack: (id: string) => void }) {
  const [over, setOver] = useState(false);
  return (
    <aside
      aria-label="Banco de ideias"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE) || busy) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const id = e.dataTransfer.getData(DRAG_TYPE);
        if (id) onDropBack(id);
      }}
      className={`flex max-h-[760px] flex-col gap-3 rounded-xl p-4 outline outline-1 -outline-offset-1 ${over ? "bg-white/10 outline-white/40" : "bg-admin-card outline-admin-card-border"}`}
    >
      <div>
        <p className="text-sm font-semibold text-text-primary">Banco de ideias</p>
        <p className="text-xs text-admin-text-hint">Ideias sem data. Arraste para um dia do calendário (ou solte aqui para tirar a data).</p>
      </div>
      {!ideas.length ? (
        <p className="text-xs text-admin-text-hint">Nenhuma ideia solta. Crie ideias na pasta de cada canal.</p>
      ) : (
        <ul className="flex flex-col gap-1.5 overflow-y-auto">
          {ideas.map((p) => {
            const ch = byId.get(p.channel_id);
            const Icon = FORMAT_ICON[p.content_type];
            return (
              <li
                key={p.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(DRAG_TYPE, p.id);
                  e.dataTransfer.effectAllowed = "move";
                }}
                style={ch ? colorVar(ch.color) : undefined}
                className="flex cursor-grab items-center gap-2 rounded border-l-2 border-(--pc) bg-admin-drawer-card px-2 py-2 active:cursor-grabbing"
              >
                <FaGripVertical aria-hidden className="h-3 w-3 shrink-0 text-admin-text-hint" />
                <Icon aria-hidden className="h-3 w-3 shrink-0 text-(--pc)" />
                <div className="min-w-0 flex-1">
                  <Link href={`${basePath}/marketing/operacional/posts/${p.id}`} draggable={false} className="block truncate text-xs font-semibold text-admin-text-label hover:underline">
                    {p.title}
                  </Link>
                  <p className="truncate text-[10px] text-admin-text-hint">{ch?.name ?? "Canal"}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}

function PlanWeekModal({ basePath, today, byId, onClose, onDone }: { basePath: string; today: string; byId: Map<string, MarketingChannel>; onClose: () => void; onDone: (created: number) => void }) {
  const thisWeek = weekStart(today);
  const [week, setWeek] = useState(thisWeek);
  const [preview, setPreview] = useState<{ week: string; drafts: { channel_id: string; day: string; content_type: PostContentType }[] } | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async (w: string) => {
    setWeek(w);
    setBusy(true);
    setError(null);
    const result = await mktRequest<{ drafts: { channel_id: string; day: string; content_type: PostContentType }[] }>(`${basePath}/api/crm/marketing/plan-week`, "POST", { week: w, preview: true });
    setBusy(false);
    if (!result.ok) setError(result.text);
    else setPreview({ week: w, drafts: result.data.drafts });
  };
  useEffect(() => {
    let alive = true;
    mktRequest<{ drafts: { channel_id: string; day: string; content_type: PostContentType }[] }>(`${basePath}/api/crm/marketing/plan-week`, "POST", { week: thisWeek, preview: true }).then((result) => {
      if (!alive) return;
      setBusy(false);
      if (!result.ok) setError(result.text);
      else setPreview({ week: thisWeek, drafts: result.data.drafts });
    });
    return () => {
      alive = false;
    };
  }, [basePath, thisWeek]);

  const create = async () => {
    setBusy(true);
    setError(null);
    const result = await mktRequest<{ created: number }>(`${basePath}/api/crm/marketing/plan-week`, "POST", { week });
    setBusy(false);
    if (!result.ok) setError(result.text);
    else onDone(result.data.created);
  };

  const drafts = preview?.week === week ? preview.drafts : null;
  const groups = new Map<string, { day: string; content_type: PostContentType }[]>();
  for (const d of drafts ?? []) groups.set(d.channel_id, [...(groups.get(d.channel_id) ?? []), d]);

  return (
    <Modal
      title="Planejar semana"
      description="Cria rascunhos (ideia com data) nas vagas vazias de cada canal, com o formato que falta na meta. Depois é só completar tema e roteiro."
      onClose={() => !busy && onClose()}
      widthClass="max-w-[620px]"
      footer={
        <div className="flex flex-col gap-3">
          {error && (
            <p role="alert" className="text-sm font-medium text-admin-danger">
              {error}
            </p>
          )}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              Cancelar
            </Button>
            <Button icon={FaWandMagicSparkles} onClick={create} disabled={busy || !drafts?.length}>
              {busy ? "Aguarde..." : drafts?.length ? `Criar ${drafts.length} ${drafts.length === 1 ? "rascunho" : "rascunhos"}` : "Criar rascunhos"}
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <FilterTabs
          label="Semana"
          value={week}
          options={[
            { value: thisWeek, label: `Esta semana (${shortDay(thisWeek)})` },
            { value: addDays(thisWeek, 7), label: `Próxima (${shortDay(addDays(thisWeek, 7))})` },
            { value: addDays(thisWeek, 14), label: `Em 2 semanas` },
          ]}
          onChange={(w) => void load(w)}
        />
        {!drafts ? (
          <p className="text-sm text-admin-text-hint">{busy ? "Calculando as vagas..." : ""}</p>
        ) : !drafts.length ? (
          <p className="text-sm text-admin-text-description">Todas as vagas dessa semana já têm post. Nada a criar.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {[...groups.entries()].map(([channelId, list]) => {
              const ch = byId.get(channelId);
              return (
                <li key={channelId} className="flex flex-col gap-2 rounded-lg bg-admin-drawer-card px-4 py-3">
                  <div className="flex items-center gap-2">
                    {ch && <ChannelAvatar channel={ch} size="sm" />}
                    <span className="flex-1 text-sm font-semibold text-text-primary">{ch?.name ?? "Canal"}</span>
                    <span className="text-xs font-semibold text-admin-text-description">{list.length}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {list.map((d, i) => {
                      const Icon = FORMAT_ICON[d.content_type];
                      return (
                        <span key={`${d.day}-${i}`} className="inline-flex items-center gap-1 rounded bg-admin-badge px-2 py-1 text-[11px] font-medium text-admin-text-label">
                          <Icon aria-hidden className="h-2.5 w-2.5" />
                          {shortDay(d.day)} · {postContentTypes.label(d.content_type)}
                        </span>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}
