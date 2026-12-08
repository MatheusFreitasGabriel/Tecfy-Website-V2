"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FaArrowLeft,
  FaArrowRight,
  FaArrowUpRightFromSquare,
  FaBoxArchive,
  FaChevronLeft,
  FaChevronRight,
  FaPen,
  FaPlus,
  FaRocket,
  FaTrash,
  FaUsers,
} from "react-icons/fa6";
import { postContentTypes, postStatuses, type PostStatus } from "@/lib/admin/crm/options";
import type { AdminUserOption } from "@/lib/admin/crm/types";
import type { FieldErrors } from "@/lib/admin/crm/validation";
import { analysisState, brDay, channelToForm, emptyPostForm, engagementRate, type ChannelForm, type PostForm } from "@/lib/admin/marketing/marketingValidation";
import { followerMoves, followerWeeks, publishedBetween, statsByType, weeksBack } from "@/lib/admin/marketing/marketingMetrics";
import { scheduleLabel } from "@/lib/admin/marketing/marketingSchedule";
import type { FollowerEntry, MarketingChannel, PostRow } from "@/lib/admin/marketing/types";
import Button from "../form/Button";
import ConfirmDialog from "../form/ConfirmDialog";
import { FilterSelect, ReloadButton, SearchInput, matchesSearch } from "../shared/ListControls";
import ChannelFormModal from "./ChannelFormModal";
import FollowerModal from "./FollowerModal";
import PostFormModal from "./PostFormModal";
import { BarList, GainLossChart, LineChart, Panel, StackedBars } from "./marketingCharts";
import { AnalysisBadge, ChannelAvatar, GoalProgress, PostStatusBadge, channelSubtitle, compact, integer, mktRequest, num, percent1, shortDay, signed } from "./marketingVisuals";

interface ChannelViewProps {
  channel: MarketingChannel;
  posts: PostRow[];
  followers: FollowerEntry[];
  campaignNames: Record<string, string>;
  admins: AdminUserOption[];
  basePath: string;
  currentUid: string;
  today: string;
  initialTab: string | null;
}

type Tab = "posts" | "producao" | "seguidores" | "analise";
const TABS: { value: Tab; label: string }[] = [
  { value: "posts", label: "Posts" },
  { value: "producao", label: "Ideias e produção" },
  { value: "seguidores", label: "Seguidores" },
  { value: "analise", label: "Análise do canal" },
];
const BOARD: PostStatus[] = ["ideia", "roteiro", "pronto", "agendado"];
const PERIODS = [
  { value: "", label: "Todo o período" },
  { value: "30", label: "Últimos 30 dias" },
  { value: "90", label: "Últimos 90 dias" },
  { value: "365", label: "Últimos 12 meses" },
];
const addDaysIso = (day: string, n: number) => {
  const t = new Date(`${day}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
/** Data que identifica o post na lista: publicação, senão a planejada. */
const postDay = (p: PostRow) => (p.published_at ? brDay(p.published_at) : p.planned_date);

/** Pasta do canal: posts, quadro de produção, seguidores e análise. */
export default function ChannelView({ channel, posts, followers, campaignNames, admins, basePath, currentUid, today, initialTab }: ChannelViewProps) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>(TABS.some((t) => t.value === initialTab) ? (initialTab as Tab) : "posts");
  const [refreshing, startRefresh] = useTransition();
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [postModal, setPostModal] = useState<PostStatus | null>(null);
  const [postError, setPostError] = useState<string | null>(null);
  const [postFields, setPostFields] = useState<FieldErrors>({});
  const [followerModal, setFollowerModal] = useState(false);
  const [editing, setEditing] = useState(false);
  const [channelError, setChannelError] = useState<string | null>(null);
  const [channelFields, setChannelFields] = useState<FieldErrors>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const refresh = () => startRefresh(() => router.refresh());
  const own = useMemo(() => [...followers].sort((a, b) => a.date.localeCompare(b.date)), [followers]);
  const last = own.at(-1) ?? null;
  const pillars = useMemo(() => [...new Set(posts.flatMap((p) => (p.pillar ? [p.pillar] : [])))].sort((a, b) => a.localeCompare(b, "pt-BR")), [posts]);
  const disabled = busy || refreshing;

  const run = async (url: string, method: "POST" | "PATCH" | "DELETE", body: unknown, success: string) => {
    setBusy(true);
    setNotice(null);
    const result = await mktRequest(url, method, body);
    setBusy(false);
    if (!result.ok) {
      setNotice({ tone: "error", text: result.text });
      return result;
    }
    setNotice({ tone: "success", text: success });
    refresh();
    return result;
  };

  const createPost = async (form: PostForm) => {
    setBusy(true);
    setPostError(null);
    const result = await mktRequest<{ id: string }>(`${basePath}/api/crm/marketing/posts`, "POST", { request_id: crypto.randomUUID(), channel_id: channel.id, post: form });
    setBusy(false);
    if (!result.ok) {
      setPostError(result.text);
      setPostFields(result.fields ?? {});
      return;
    }
    setPostModal(null);
    setNotice({ tone: "success", text: form.status === "publicado" ? "Post registrado. A tarefa de coletar as análises foi criada para daqui a 14 dias." : "Post criado." });
    refresh();
  };

  const saveChannel = async (form: ChannelForm) => {
    setBusy(true);
    setChannelError(null);
    const result = await mktRequest(`${basePath}/api/crm/marketing/channels/${channel.id}`, "PATCH", { channel: form });
    setBusy(false);
    if (!result.ok) {
      setChannelError(result.text);
      setChannelFields(result.fields ?? {});
      return;
    }
    setEditing(false);
    setNotice({ tone: "success", text: "Canal atualizado." });
    refresh();
  };

  const removeChannel = async () => {
    setBusy(true);
    const result = await mktRequest(`${basePath}/api/crm/marketing/channels/${channel.id}`, "DELETE", {});
    setBusy(false);
    setConfirmDelete(false);
    if (!result.ok) setNotice({ tone: "error", text: result.text });
    else router.push(`${basePath}/marketing/operacional`);
  };

  const openPost = (status: PostStatus) => {
    setPostError(null);
    setPostFields({});
    setPostModal(status);
  };

  return (
    <div className="flex flex-col gap-6">
      <Link href={`${basePath}/marketing/operacional`} className="inline-flex w-fit items-center gap-2 text-sm font-medium text-admin-text-description hover:text-text-primary">
        <FaArrowLeft aria-hidden className="h-3 w-3" />
        Operacional
      </Link>

      <header className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <ChannelAvatar channel={channel} size="lg" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="break-words text-[28px] font-semibold leading-[34px] text-text-primary">{channel.name}</h1>
              {channel.archived && <span className="rounded border border-border-card px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-white/50">Arquivado</span>}
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm font-medium text-admin-text-description">
              {channelSubtitle(channel)}
              {channel.url && (
                <a href={channel.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-admin-accent hover:underline">
                  abrir perfil
                  <FaArrowUpRightFromSquare aria-hidden className="h-2.5 w-2.5" />
                </a>
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button icon={FaPlus} onClick={() => openPost("ideia")} disabled={disabled}>
            Novo post
          </Button>
          <Button variant="secondary" icon={FaUsers} onClick={() => setFollowerModal(true)} disabled={disabled}>
            Registrar seguidores
          </Button>
          <Button
            variant="secondary"
            icon={FaPen}
            onClick={() => {
              setChannelError(null);
              setChannelFields({});
              setEditing(true);
            }}
            disabled={disabled}
          >
            Editar
          </Button>
          <Button variant="ghost" icon={FaBoxArchive} onClick={() => run(`${basePath}/api/crm/marketing/channels/${channel.id}`, "PATCH", { archived: !channel.archived }, channel.archived ? "Canal desarquivado." : "Canal arquivado.")} disabled={disabled}>
            {channel.archived ? "Desarquivar" : "Arquivar"}
          </Button>
          {posts.length === 0 && (
            <Button variant="danger" icon={FaTrash} onClick={() => setConfirmDelete(true)} disabled={disabled}>
              Excluir
            </Button>
          )}
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div className="flex flex-col justify-center gap-1 rounded-xl bg-background-kpi p-5 outline outline-1 -outline-offset-1 outline-admin-table-border">
          <p className="text-xs font-medium uppercase tracking-[0.06em] text-admin-text-description">Seguidores</p>
          <p className="text-2xl font-semibold text-text-primary">{last ? integer.format(last.followers) : "—"}</p>
          <p className="text-xs font-medium text-admin-text-hint">{last ? `Último registro: ${shortDay(last.date, true)}` : "Registre o número de seguidores toda semana."}</p>
        </div>
        <div className="flex flex-col justify-center gap-3 rounded-xl bg-background-kpi p-5 outline outline-1 -outline-offset-1 outline-admin-table-border">
          {channel.follower_goal ? (
            <GoalProgress label="Meta de seguidores" value={last?.followers ?? 0} goal={channel.follower_goal} />
          ) : (
            <p className="text-sm text-admin-text-hint">Defina uma meta de seguidores em “Editar” para acompanhar o progresso.</p>
          )}
          <p className="text-xs font-medium text-admin-text-hint">
            {integer.format(posts.filter((p) => p.status === "publicado").length)} publicados · {integer.format(posts.filter((p) => BOARD.includes(p.status)).length)} em produção ·{" "}
            {integer.format(posts.filter((p) => ["pendente", "atrasada"].includes(analysisState(p, today))).length)} análises pendentes
          </p>
          <p className="text-xs font-medium text-admin-text-hint">
            Meta de frequência:{" "}
            <Link href={`${basePath}/marketing/tarefas`} className="text-admin-accent hover:underline">
              {scheduleLabel(channel) ?? "não definida"}
            </Link>
          </p>
        </div>
      </div>

      {notice && (
        <p role={notice.tone === "error" ? "alert" : "status"} className={`rounded-lg px-4 py-3 text-sm font-medium ${notice.tone === "error" ? "bg-admin-danger/10 text-admin-danger" : "bg-admin-success/10 text-admin-success"}`}>
          {notice.text}
        </p>
      )}

      <div className="flex items-end justify-between gap-3 border-b border-admin-divider">
        <div role="tablist" aria-label="Seções do canal" className="flex gap-1 overflow-x-auto">
          {TABS.map((t) => (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={tab === t.value}
              onClick={() => setTab(t.value)}
              className="-mb-px inline-flex h-11 shrink-0 items-center gap-2 border-b-2 border-transparent px-4 text-sm font-semibold text-admin-text-description hover:text-text-primary aria-selected:border-admin-primary aria-selected:text-text-primary"
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="pb-1.5">
          <ReloadButton onClick={refresh} reloading={refreshing} />
        </div>
      </div>

      <div role="tabpanel">
        {tab === "posts" && <PostsTab posts={posts} channel={channel} campaignNames={campaignNames} basePath={basePath} today={today} onNew={() => openPost("publicado")} />}
        {tab === "producao" && (
          <ProductionBoard
            posts={posts}
            basePath={basePath}
            disabled={disabled}
            onNew={() => openPost("ideia")}
            onMove={(p, status) => run(`${basePath}/api/crm/marketing/posts/${p.id}`, "PATCH", { status }, status === "publicado" ? "Post publicado. A tarefa de coletar as análises foi criada para daqui a 14 dias." : `Movido para ${postStatuses.label(status)}.`)}
          />
        )}
        {tab === "seguidores" && (
          <FollowersTab
            entries={own}
            today={today}
            disabled={disabled}
            onAdd={() => setFollowerModal(true)}
            onDelete={(e) => run(`${basePath}/api/crm/marketing/followers`, "DELETE", { id: e.id }, "Registro removido.")}
          />
        )}
        {tab === "analise" && <AnalysisTab posts={posts} basePath={basePath} today={today} />}
      </div>

      {postModal && (
        <PostFormModal
          mode="create"
          channelName={channel.name}
          initial={{ ...emptyPostForm(admins.some((a) => a.uid === currentUid) ? currentUid : "", postModal), ...(postModal === "publicado" ? { published_date: today } : {}) }}
          admins={admins}
          pillars={pillars}
          basePath={basePath}
          busy={busy}
          serverError={postError}
          serverFields={postFields}
          onClose={() => setPostModal(null)}
          onSubmit={createPost}
        />
      )}
      {followerModal && (
        <FollowerModal
          basePath={basePath}
          channelId={channel.id}
          channelName={channel.name}
          today={today}
          lastFollowers={last?.followers ?? null}
          onClose={() => setFollowerModal(false)}
          onSaved={() => {
            setFollowerModal(false);
            setNotice({ tone: "success", text: "Seguidores registrados." });
            refresh();
          }}
        />
      )}
      {editing && (
        <ChannelFormModal mode="edit" initial={channelToForm(channel)} busy={busy} serverError={channelError} serverFields={channelFields} onClose={() => setEditing(false)} onSubmit={saveChannel} />
      )}
      {confirmDelete && (
        <ConfirmDialog
          title="Excluir canal"
          tone="danger"
          confirmLabel="Excluir"
          busy={busy}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={removeChannel}
          message="O canal não tem posts. Ele e os registros de seguidores serão apagados. Para guardar o histórico, arquive em vez de excluir."
        />
      )}
    </div>
  );
}

// ── Aba Posts ────────────────────────────────────────────────────────────────

function PostsTab({ posts, channel, campaignNames, basePath, today, onNew }: { posts: PostRow[]; channel: MarketingChannel; campaignNames: Record<string, string>; basePath: string; today: string; onNew: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [type, setType] = useState("");
  const [period, setPeriod] = useState("");
  const [analysis, setAnalysis] = useState("");
  const campaignOptions = [...new Set(posts.flatMap((p) => (p.campaign_id ? [p.campaign_id] : [])))].map((id) => ({ value: id, label: campaignNames[id] ?? "Campanha removida" }));
  const [campaign, setCampaign] = useState("");

  const list = useMemo(() => {
    const from = period ? addDaysIso(today, -Number(period)) : null;
    return posts
      .filter((p) => {
        if (status && p.status !== status) return false;
        if (!status && p.status === "descartado") return false;
        if (type && p.content_type !== type) return false;
        if (campaign && p.campaign_id !== campaign) return false;
        const state = analysisState(p, today);
        if (analysis === "pendente" && state !== "pendente" && state !== "atrasada") return false;
        if (analysis === "coletada" && state !== "coletada") return false;
        const day = postDay(p);
        if (from && (!day || day < from)) return false;
        return matchesSearch(query, p.title, p.pillar, campaignNames[p.campaign_id ?? ""]);
      })
      .sort((a, b) => (postDay(b) ?? b.created_at ?? "").localeCompare(postDay(a) ?? a.created_at ?? ""));
  }, [posts, status, type, campaign, analysis, period, query, today, campaignNames]);

  const href = (id: string) => `${basePath}/marketing/operacional/posts/${id}`;
  const extra = channel.extra_metrics[0];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 lg:flex-row">
        <SearchInput value={query} onChange={setQuery} placeholder="Buscar por título, tema ou campanha" />
        <Button icon={FaPlus} onClick={onNew}>
          Registrar post publicado
        </Button>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 xl:grid-cols-5">
        <FilterSelect label="Situação" value={status} options={postStatuses.options} allLabel="Todas (menos descartados)" onChange={setStatus} />
        <FilterSelect label="Tipo" value={type} options={postContentTypes.options} allLabel="Todos os tipos" onChange={setType} />
        <FilterSelect label="Análise" value={analysis} options={[{ value: "pendente", label: "Pendentes / atrasadas" }, { value: "coletada", label: "Registradas" }]} allLabel="Todas" onChange={setAnalysis} />
        <FilterSelect label="Campanha" value={campaign} options={campaignOptions} allLabel="Todas" onChange={setCampaign} />
        <FilterSelect label="Período" value={period} options={PERIODS.slice(1)} allLabel={PERIODS[0].label} onChange={setPeriod} />
      </div>
      <div className="overflow-hidden rounded-xl bg-admin-table outline outline-1 -outline-offset-1 outline-admin-table-border">
        {list.length === 0 ? (
          <p className="px-6 py-14 text-center text-sm text-admin-text-description">{posts.length ? "Nenhum post com esses filtros." : "Nenhum post neste canal ainda. Registre o primeiro ou comece pelas ideias."}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1020px] border-collapse">
              <thead className="bg-admin-table-head">
                <tr className="text-left text-xs font-medium leading-[18px] text-admin-table-head-text">
                  <th scope="col" className="px-3 py-[13px] pl-6 font-medium">Post</th>
                  <th scope="col" className="px-3 py-[13px] font-medium">Data</th>
                  <th scope="col" className="px-3 py-[13px] font-medium">Situação</th>
                  <th scope="col" className="px-3 py-[13px] text-right font-medium">Visualizações</th>
                  <th scope="col" className="px-3 py-[13px] text-right font-medium">Engajamento</th>
                  <th scope="col" className="px-3 py-[13px] text-right font-medium">Leads / MQL</th>
                  {extra && <th scope="col" className="px-3 py-[13px] text-right font-medium">{extra.label}</th>}
                  <th scope="col" className="px-3 py-[13px] pr-6 font-medium">Análise</th>
                </tr>
              </thead>
              <tbody>
                {list.map((p, i) => {
                  const rate = engagementRate(p.metrics);
                  const day = postDay(p);
                  return (
                    <tr key={p.id} onClick={(e) => !(e.target as HTMLElement).closest("a, button") && router.push(href(p.id))} className={`h-[62px] cursor-pointer border-b border-admin-table-divider last:border-0 hover:bg-admin-card ${i % 2 ? "bg-admin-table-alt" : "bg-admin-table"}`}>
                      <td className="max-w-[340px] px-3 pl-6">
                        <Link href={href(p.id)} className="block truncate text-sm font-semibold text-text-primary hover:underline">
                          {p.title}
                        </Link>
                        <p className="mt-[3px] truncate text-xs font-medium text-admin-table-subtext">
                          {[postContentTypes.label(p.content_type), p.pillar, p.campaign_id ? campaignNames[p.campaign_id] : null].filter(Boolean).join(" · ")}
                        </p>
                      </td>
                      <td className="px-3 text-[13px] font-medium text-admin-text-label">{day ? shortDay(day, true) : "—"}</td>
                      <td className="px-3">
                        <PostStatusBadge status={p.status} />
                      </td>
                      <td className="px-3 text-right text-[13px] font-semibold text-text-primary">{num(p.metrics.views)}</td>
                      <td className="px-3 text-right text-[13px] font-medium text-text-primary">{rate === null ? "—" : percent1.format(rate)}</td>
                      <td className="px-3 text-right text-[13px] font-medium text-text-primary">
                        {num(p.metrics.leads)} / {num(p.metrics.mql)}
                      </td>
                      {extra && <td className="px-3 text-right text-[13px] font-medium text-text-primary">{p.extra_metrics[extra.id] === null || p.extra_metrics[extra.id] === undefined ? "—" : p.extra_metrics[extra.id]!.toLocaleString("pt-BR")}</td>}
                      <td className="px-3 pr-6">
                        <AnalysisBadge state={analysisState(p, today)} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Aba Ideias e produção ────────────────────────────────────────────────────

function ProductionBoard({ posts, basePath, disabled, onNew, onMove }: { posts: PostRow[]; basePath: string; disabled: boolean; onNew: () => void; onMove: (p: PostRow, status: PostStatus) => void }) {
  const discarded = posts.filter((p) => p.status === "descartado").length;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-admin-text-description">Da ideia ao agendado. Use as setas para avançar; “Publicar” marca como publicado agora e cria o alerta de 14 dias.</p>
        <Button icon={FaPlus} onClick={onNew}>
          Nova ideia
        </Button>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {BOARD.map((status, col) => {
          const items = posts.filter((p) => p.status === status).sort((a, b) => (a.planned_date ?? "9999").localeCompare(b.planned_date ?? "9999") || (b.created_at ?? "").localeCompare(a.created_at ?? ""));
          return (
            <section key={status} aria-label={postStatuses.label(status)} className="flex min-w-0 flex-col gap-3 rounded-xl bg-background-kpi p-3 outline outline-1 -outline-offset-1 outline-admin-table-border">
              <header className="flex items-center justify-between px-1">
                <h3 className="text-sm font-semibold text-text-primary">{postStatuses.label(status)}</h3>
                <span className="rounded-md bg-admin-badge px-1.5 text-xs font-semibold text-admin-badge-text">{items.length}</span>
              </header>
              {items.length === 0 && <p className="px-1 py-4 text-center text-xs text-admin-text-hint">Vazio</p>}
              {items.map((p) => (
                <article key={p.id} className="flex flex-col gap-2 rounded-lg bg-admin-card p-3 outline outline-1 -outline-offset-1 outline-admin-card-border">
                  <Link href={`${basePath}/marketing/operacional/posts/${p.id}`} className="text-sm font-semibold leading-5 text-text-primary hover:underline">
                    {p.title}
                  </Link>
                  <p className="text-xs font-medium text-admin-text-description">
                    {[postContentTypes.label(p.content_type), p.pillar, p.planned_date ? `para ${shortDay(p.planned_date)}` : null].filter(Boolean).join(" · ")}
                  </p>
                  <div className="flex items-center gap-1">
                    {col > 0 && (
                      <button type="button" disabled={disabled} onClick={() => onMove(p, BOARD[col - 1])} aria-label={`Voltar para ${postStatuses.label(BOARD[col - 1])}`} className="inline-flex h-8 w-8 items-center justify-center rounded-md text-admin-text-hint hover:bg-admin-badge hover:text-text-primary disabled:opacity-50">
                        <FaChevronLeft aria-hidden className="h-3 w-3" />
                      </button>
                    )}
                    {col < BOARD.length - 1 && (
                      <button type="button" disabled={disabled} onClick={() => onMove(p, BOARD[col + 1])} aria-label={`Avançar para ${postStatuses.label(BOARD[col + 1])}`} className="inline-flex h-8 w-8 items-center justify-center rounded-md text-admin-text-hint hover:bg-admin-badge hover:text-text-primary disabled:opacity-50">
                        <FaChevronRight aria-hidden className="h-3 w-3" />
                      </button>
                    )}
                    {(status === "pronto" || status === "agendado") && (
                      <button type="button" disabled={disabled} onClick={() => onMove(p, "publicado")} className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-semibold text-admin-success hover:bg-admin-success/10 disabled:opacity-50">
                        <FaRocket aria-hidden className="h-3 w-3" />
                        Publicar
                      </button>
                    )}
                    {status === "ideia" && (
                      <button type="button" disabled={disabled} onClick={() => onMove(p, "descartado")} className="ml-auto inline-flex h-8 items-center rounded-md px-2 text-xs font-semibold text-admin-text-hint hover:bg-admin-badge hover:text-admin-danger disabled:opacity-50">
                        Descartar
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </section>
          );
        })}
      </div>
      {discarded > 0 && <p className="text-xs text-admin-text-hint">{discarded} descartados (filtre por “Descartado” na aba Posts para ver ou recuperar).</p>}
    </div>
  );
}

// ── Aba Seguidores ───────────────────────────────────────────────────────────

function FollowersTab({ entries, today, disabled, onAdd, onDelete }: { entries: FollowerEntry[]; today: string; disabled: boolean; onAdd: () => void; onDelete: (e: FollowerEntry) => void }) {
  const [toDelete, setToDelete] = useState<FollowerEntry | null>(null);
  const weeks = weeksBack(today, 12);
  const channelId = entries[0]?.channel_id ?? "";
  const fw = followerWeeks(entries, channelId ? [channelId] : [], weeks);
  const moves = new Map(followerMoves(entries).map((m) => [m.date, m]));
  const rows = [...entries].reverse();
  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Panel title="Ganhos × perdidos por semana" subtitle="Últimas 12 semanas">
          <GainLossChart weeks={fw} />
        </Panel>
        <Panel title="Total de seguidores" subtitle="Fim de cada semana">
          <LineChart labels={weeks} series={[{ id: "total", label: "Seguidores", color: "white", points: fw.map((w) => w.followers) }]} emptyText="Sem registros ainda." />
        </Panel>
      </div>
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-text-primary">Registros</h3>
          <Button icon={FaPlus} onClick={onAdd} disabled={disabled}>
            Registrar seguidores
          </Button>
        </div>
        <div className="overflow-hidden rounded-xl bg-admin-table outline outline-1 -outline-offset-1 outline-admin-table-border">
          {rows.length === 0 ? (
            <p className="px-6 py-12 text-center text-sm text-admin-text-description">Nenhum registro ainda. Uma vez por semana, anote o total (e, se a rede mostrar, quantos ganhou e perdeu).</p>
          ) : (
            <table className="w-full border-collapse">
              <thead className="bg-admin-table-head">
                <tr className="text-left text-xs font-medium text-admin-table-head-text">
                  <th scope="col" className="px-3 py-[13px] pl-6 font-medium">Data</th>
                  <th scope="col" className="px-3 py-[13px] text-right font-medium">Total</th>
                  <th scope="col" className="px-3 py-[13px] text-right font-medium">Ganhos</th>
                  <th scope="col" className="px-3 py-[13px] text-right font-medium">Perdidos</th>
                  <th scope="col" className="px-3 py-[13px] text-right font-medium">Saldo</th>
                  <th scope="col" className="w-[64px] px-3 py-[13px] pr-6"><span className="sr-only">Ações</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((e, i) => {
                  const m = moves.get(e.date);
                  return (
                    <tr key={e.id} className={`h-[52px] border-b border-admin-table-divider last:border-0 ${i % 2 ? "bg-admin-table-alt" : "bg-admin-table"}`}>
                      <td className="px-3 pl-6 text-[13px] font-medium text-admin-text-label">{shortDay(e.date, true)}</td>
                      <td className="px-3 text-right text-[13px] font-semibold text-text-primary">{integer.format(e.followers)}</td>
                      <td className="px-3 text-right text-[13px] font-medium text-admin-success">{m?.baseline ? "—" : `+${integer.format(m?.gained ?? 0)}`}{m?.estimated && e.gained === null ? "*" : ""}</td>
                      <td className="px-3 text-right text-[13px] font-medium text-admin-danger">{m?.baseline ? "—" : `−${integer.format(m?.lost ?? 0)}`}{m?.estimated && e.lost === null ? "*" : ""}</td>
                      <td className="px-3 text-right text-[13px] font-semibold text-text-primary">{m?.baseline ? "base" : signed((m?.gained ?? 0) - (m?.lost ?? 0))}</td>
                      <td className="px-3 pr-6 text-right">
                        <button type="button" disabled={disabled} onClick={() => setToDelete(e)} aria-label={`Remover registro de ${shortDay(e.date, true)}`} className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-admin-text-hint hover:bg-admin-card hover:text-admin-danger disabled:opacity-50">
                          <FaTrash aria-hidden className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        {rows.some((e) => e.gained === null || e.lost === null) && rows.length > 1 && <p className="text-xs text-admin-text-hint">* calculado pela diferença entre os totais (a rede não informou).</p>}
      </section>
      {toDelete && (
        <ConfirmDialog
          title="Remover registro"
          tone="danger"
          confirmLabel="Remover"
          onCancel={() => setToDelete(null)}
          onConfirm={() => {
            onDelete(toDelete);
            setToDelete(null);
          }}
          message={`Remove o registro de ${shortDay(toDelete.date, true)} (${integer.format(toDelete.followers)} seguidores).`}
        />
      )}
    </div>
  );
}

// ── Aba Análise do canal ─────────────────────────────────────────────────────

function AnalysisTab({ posts, basePath, today }: { posts: PostRow[]; basePath: string; today: string }) {
  const [days, setDays] = useState("90");
  const from = addDaysIso(today, -Number(days));
  const published = publishedBetween(posts, from, today);
  const byType = statsByType(published);
  const weeks = weeksBack(today, 12);
  const perWeek = weeks.map((w) => published.filter((p) => {
    const d = brDay(p.published_at!);
    return d >= w && d <= addDaysIso(w, 6);
  }).length);
  const byPillar = [...new Set(published.flatMap((p) => (p.pillar ? [p.pillar] : [])))].map((pillar) => {
    const list = published.filter((p) => p.pillar === pillar && p.metrics.views !== null);
    const avg = list.length ? list.reduce((s, p) => s + (p.metrics.views ?? 0), 0) / list.length : 0;
    return { id: pillar, label: pillar, value: avg, display: compact.format(avg), sub: `${published.filter((p) => p.pillar === pillar).length} posts` };
  }).sort((a, b) => b.value - a.value);
  const top = [...published].filter((p) => p.metrics.views !== null).sort((a, b) => (b.metrics.views ?? 0) - (a.metrics.views ?? 0)).slice(0, 5);
  const totals = {
    views: published.reduce((s, p) => s + (p.metrics.views ?? 0), 0),
    leads: published.reduce((s, p) => s + (p.metrics.leads ?? 0), 0),
    mql: published.reduce((s, p) => s + (p.metrics.mql ?? 0), 0),
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <p className="text-sm text-admin-text-description">
          {integer.format(published.length)} posts publicados · {compact.format(totals.views)} visualizações · {integer.format(totals.leads)} leads · {integer.format(totals.mql)} MQL
        </p>
        <div className="w-[220px]">
          <FilterSelect label="Período" value={days} options={PERIODS.slice(1)} onChange={(v) => setDays(v || "90")} />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Panel title="Média de visualizações por tipo" subtitle="Só posts com visualizações registradas">
          <BarList
            items={byType.filter((t) => t.avg_views !== null).map((t) => ({ id: t.type, label: postContentTypes.label(t.type), value: t.avg_views ?? 0, display: compact.format(t.avg_views ?? 0), sub: `${t.posts} posts${t.avg_engagement !== null ? ` · ${percent1.format(t.avg_engagement)} eng.` : ""}` }))}
            emptyText="Registre as análises dos posts para comparar os tipos."
          />
        </Panel>
        <Panel title="Média de visualizações por tema">
          <BarList items={byPillar} emptyText="Preencha o tema/pilar dos posts para comparar." />
        </Panel>
        <Panel title="Posts publicados por semana" subtitle="Últimas 12 semanas">
          <StackedBars labels={weeks} stacks={[{ id: "posts", label: "Posts", color: "slate", values: perWeek }]} emptyText="Nenhum post publicado nas últimas semanas." />
        </Panel>
        <Panel title="Melhores posts" subtitle="Por visualizações no período">
          {top.length === 0 ? (
            <p className="py-8 text-center text-sm text-admin-text-hint">Sem análises registradas no período.</p>
          ) : (
            <ol className="flex flex-col divide-y divide-admin-table-divider">
              {top.map((p, i) => (
                <li key={p.id} className="flex items-center gap-3 py-2.5">
                  <span className="w-5 text-sm font-semibold text-admin-text-hint">{i + 1}</span>
                  <Link href={`${basePath}/marketing/operacional/posts/${p.id}`} className="min-w-0 flex-1 truncate text-sm font-medium text-text-primary hover:underline">
                    {p.title}
                  </Link>
                  <span className="text-sm font-semibold text-text-primary">{compact.format(p.metrics.views ?? 0)}</span>
                  <FaArrowRight aria-hidden className="h-3 w-3 text-admin-text-hint" />
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </div>
    </div>
  );
}
