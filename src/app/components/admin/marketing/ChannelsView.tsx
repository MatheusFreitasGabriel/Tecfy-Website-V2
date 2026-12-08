"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FaArrowRight, FaFolderOpen, FaPlus } from "react-icons/fa6";
import { emptyChannelForm, type ChannelForm } from "@/lib/admin/marketing/marketingValidation";
import { channelSummary, pendingAnalyses } from "@/lib/admin/marketing/marketingMetrics";
import type { FieldErrors } from "@/lib/admin/crm/validation";
import type { MarketingData } from "@/lib/admin/marketing/types";
import Button from "../form/Button";
import { ReloadButton } from "../shared/ListControls";
import ChannelFormModal from "./ChannelFormModal";
import { ChannelAvatar, Kpi, channelSubtitle, colorVar, integer, mktRequest, shortDay, signed } from "./marketingVisuals";

interface ChannelsViewProps extends Omit<MarketingData, "dates"> {
  basePath: string;
  today: string;
}

/** Operacional do marketing: cada canal é uma pasta (posts, ideias, seguidores) + análises pendentes. */
export default function ChannelsView({ channels, posts, followers, basePath, today }: ChannelsViewProps) {
  const router = useRouter();
  const [showArchived, setShowArchived] = useState(false);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [serverFields, setServerFields] = useState<FieldErrors>({});
  const [reloading, startReload] = useTransition();

  const active = channels.filter((c) => !c.archived);
  const archivedCount = channels.length - active.length;
  const visible = showArchived ? channels : active;
  const summaries = useMemo(() => new Map(channels.map((c) => [c.id, channelSummary(c, posts, followers, today)])), [channels, posts, followers, today]);
  const activeIds = new Set(active.map((c) => c.id));
  const pending = pendingAnalyses(posts.filter((p) => activeIds.has(p.channel_id)), today);
  const totalFollowers = active.reduce((s, c) => s + (summaries.get(c.id)?.followers ?? 0), 0);
  const followersKnown = active.some((c) => summaries.get(c.id)?.followers !== null);
  const delta = active.reduce((s, c) => s + (summaries.get(c.id)?.delta7 ?? 0), 0);
  const postsMonth = active.reduce((s, c) => s + (summaries.get(c.id)?.posts_month ?? 0), 0);
  const ideas = active.reduce((s, c) => s + (summaries.get(c.id)?.ideas ?? 0), 0);
  const channelName = new Map(channels.map((c) => [c.id, c]));

  const create = async (form: ChannelForm) => {
    setSaving(true);
    setServerError(null);
    const result = await mktRequest<{ id: string }>(`${basePath}/api/crm/marketing/channels`, "POST", { request_id: crypto.randomUUID(), channel: form });
    setSaving(false);
    if (!result.ok) {
      setServerError(result.text);
      setServerFields(result.fields ?? {});
      return;
    }
    router.push(`${basePath}/marketing/operacional/${result.data.id}`);
  };

  const openCreate = () => {
    setServerError(null);
    setServerFields({});
    setCreating(true);
  };

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
        <div className="flex min-w-0 flex-col gap-2.5">
          <p className="text-[13px] font-medium uppercase tracking-[0.06em] text-secondary">Marketing</p>
          <div className="flex items-center gap-4">
            <h1 className="text-[32px] font-semibold leading-[38px] text-text-primary">Operacional</h1>
            <span className="flex h-7 min-w-[38px] items-center justify-center rounded-lg bg-admin-badge px-2.5 text-sm font-semibold text-admin-badge-text">{integer.format(active.length)}</span>
          </div>
          <p className="text-sm font-medium leading-5 text-admin-text-description">Seus canais como pastas: registre cada post, o roteiro, as análises e os seguidores de cada perfil.</p>
        </div>
        <div className="flex gap-3">
          <ReloadButton onClick={() => startReload(() => router.refresh())} reloading={reloading} />
          <Button icon={FaPlus} onClick={openCreate}>
            Novo canal
          </Button>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Seguidores" value={followersKnown ? integer.format(totalFollowers) : "—"} hint={followersKnown ? `${signed(delta)} nos últimos 7 dias` : "Registre os seguidores em cada canal"} tip="Soma do último registro de cada canal ativo." />
        <Kpi label="Posts no mês" value={integer.format(postsMonth)} hint="publicados neste mês" />
        <Kpi label="Em produção" value={integer.format(ideas)} hint="ideias, roteiros, prontos e agendados" />
        <Kpi label="Análises pendentes" value={integer.format(pending.length)} hint={pending.length ? `${pending.filter((p) => p.late).length} atrasadas` : "Tudo em dia"} tip="Posts com 14 dias ou mais de publicados sem as análises registradas." />
      </div>

      {pending.length > 0 && (
        <section aria-label="Análises pendentes" className="flex flex-col gap-3 rounded-xl bg-background-kpi p-5 outline outline-1 -outline-offset-1 outline-admin-stage-amber/40">
          <div>
            <h2 className="text-base font-semibold text-text-primary">Hora de coletar as análises</h2>
            <p className="text-xs font-medium text-admin-text-hint">Abra a rede, pegue os números destes posts e registre na página de cada um.</p>
          </div>
          <ul className="flex flex-col divide-y divide-admin-table-divider">
            {pending.slice(0, 8).map((p) => {
              const ch = channelName.get(p.channel_id);
              return (
                <li key={p.id} className="flex items-center gap-3 py-2.5">
                  {ch && <ChannelAvatar channel={ch} size="sm" />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-text-primary">{p.title}</p>
                    <p className="text-xs font-medium text-admin-text-description">
                      {ch?.name} · coleta desde {shortDay(p.due)}
                      {p.late && <span className="text-admin-danger"> · atrasada</span>}
                    </p>
                  </div>
                  <Link href={`${basePath}/marketing/operacional/posts/${p.id}?aba=analises`} className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg px-3 text-[13px] font-semibold text-text-primary outline outline-1 -outline-offset-1 outline-admin-card-border hover:bg-admin-card">
                    Registrar
                    <FaArrowRight aria-hidden className="h-3 w-3" />
                  </Link>
                </li>
              );
            })}
          </ul>
          {pending.length > 8 && <p className="text-xs text-admin-text-hint">E mais {pending.length - 8}. Veja todos no Dashboard de marketing.</p>}
        </section>
      )}

      <section aria-label="Canais" className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-text-primary">Canais</h2>
          {archivedCount > 0 && (
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-admin-text-description">
              <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} className="h-4 w-4 accent-white" />
              Mostrar arquivados ({archivedCount})
            </label>
          )}
        </div>
        {visible.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-xl bg-background-kpi px-6 py-16 text-center outline outline-1 -outline-offset-1 outline-admin-table-border">
            <FaFolderOpen aria-hidden className="h-8 w-8 text-admin-text-hint" />
            <p className="text-base font-semibold text-text-primary">Nenhum canal ainda</p>
            <p className="max-w-[520px] text-sm text-admin-text-description">
              Crie um canal para cada perfil: Instagram pessoal, Instagram da empresa, Threads, LinkedIn pessoal, LinkedIn da empresa… Dentro de cada um você registra os posts e os seguidores.
            </p>
            <Button icon={FaPlus} onClick={openCreate}>
              Novo canal
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {visible.map((c) => {
              const s = summaries.get(c.id)!;
              return (
                <Link
                  key={c.id}
                  href={`${basePath}/marketing/operacional/${c.id}`}
                  style={colorVar(c.color)}
                  className={`group relative flex flex-col gap-5 overflow-hidden rounded-xl bg-background-kpi p-5 outline outline-1 -outline-offset-1 outline-admin-table-border transition-colors hover:outline-(--pc)/60 ${c.archived ? "opacity-60" : ""}`}
                >
                  <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-(--pc)" />
                  <div className="flex items-center gap-3">
                    <ChannelAvatar channel={c} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-base font-semibold text-text-primary group-hover:underline">{c.name}</p>
                      <p className="truncate text-xs font-medium text-admin-text-description">{channelSubtitle(c)}</p>
                    </div>
                    {c.archived && <span className="rounded border border-border-card px-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-white/50">Arquivado</span>}
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-admin-text-hint">Seguidores</p>
                      <p className="text-lg font-semibold text-text-primary">{s.followers === null ? "—" : integer.format(s.followers)}</p>
                      <p className={`text-xs font-medium ${s.delta7 === null ? "text-admin-text-hint" : s.delta7 >= 0 ? "text-admin-success" : "text-admin-danger"}`}>
                        {s.delta7 === null ? (s.last_record ? `em ${shortDay(s.last_record)}` : "sem registro") : `${signed(s.delta7)} em 7 dias`}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-admin-text-hint">Posts no mês</p>
                      <p className="text-lg font-semibold text-text-primary">{integer.format(s.posts_month)}</p>
                      <p className="text-xs font-medium text-admin-text-hint">{integer.format(s.ideas)} em produção</p>
                    </div>
                    <div>
                      <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-admin-text-hint">Análises</p>
                      <p className={`text-lg font-semibold ${s.pending ? "text-admin-stage-amber" : "text-text-primary"}`}>{integer.format(s.pending)}</p>
                      <p className="text-xs font-medium text-admin-text-hint">{s.pending ? "pendentes" : "em dia"}</p>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {creating && (
        <ChannelFormModal mode="create" initial={emptyChannelForm()} busy={saving} serverError={serverError} serverFields={serverFields} onClose={() => setCreating(false)} onSubmit={create} />
      )}
    </div>
  );
}
