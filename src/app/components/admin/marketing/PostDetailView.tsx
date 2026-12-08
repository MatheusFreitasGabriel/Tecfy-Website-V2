"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FaArrowLeft, FaArrowUpRightFromSquare, FaCheck, FaCopy, FaPen, FaRocket, FaShareNodes, FaTrash } from "react-icons/fa6";
import { postContentTypes } from "@/lib/admin/crm/options";
import type { AdminUserOption, LeadNoteRow } from "@/lib/admin/crm/types";
import type { FieldErrors } from "@/lib/admin/crm/validation";
import {
  ANALYSIS_DAYS,
  analysisDueDay,
  analysisState,
  engagementRate,
  metricsToForm,
  postToForm,
  validateMetricsForm,
  type MetricsForm,
  type PostForm,
} from "@/lib/admin/marketing/marketingValidation";
import { POST_METRICS, type MarketingChannel, type MarketingPost } from "@/lib/admin/marketing/types";
import Button from "../form/Button";
import ConfirmDialog from "../form/ConfirmDialog";
import { Field, Select, TextArea, TextInput } from "../form/Field";
import Modal from "../form/Modal";
import NotesTimeline from "../shared/NotesTimeline";
import { Card, SectionHeader } from "../shared/entityVisuals";
import { useNotes } from "../shared/useNotes";
import PostFormModal from "./PostFormModal";
import { AnalysisBadge, ChannelAvatar, PostStatusBadge, dateTime, mktRequest, percent1, shortDay } from "./marketingVisuals";

interface PostDetailViewProps {
  post: MarketingPost;
  channel: MarketingChannel;
  channels: MarketingChannel[];
  campaign: { id: string; name: string } | null;
  notes: LeadNoteRow[];
  admins: AdminUserOption[];
  pillars: string[];
  basePath: string;
  today: string;
  initialTab: string | null;
}

type Tab = "conteudo" | "analises" | "historico";
const TABS: { value: Tab; label: string }[] = [
  { value: "conteudo", label: "Conteúdo" },
  { value: "analises", label: "Análises" },
  { value: "historico", label: "Histórico" },
];

function CopyText({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } catch {
          /* sem permissão de área de transferência */
        }
      }}
      className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-semibold text-admin-text-description hover:bg-admin-card hover:text-text-primary"
    >
      {copied ? <FaCheck aria-hidden className="h-3 w-3" /> : <FaCopy aria-hidden className="h-3 w-3" />}
      {copied ? "Copiado" : "Copiar"}
    </button>
  );
}

function TextBlock({ title, text, empty }: { title: string; text: string | null; empty: string }) {
  return (
    <Card>
      <SectionHeader title={title} action={text ? <CopyText text={text} /> : undefined} />
      {text ? <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-admin-text-label">{text}</p> : <p className="mt-3 text-sm text-admin-text-hint">{empty}</p>}
    </Card>
  );
}

/** Página do post: conteúdo (roteiro, legenda), análises (14 dias depois) e histórico. */
export default function PostDetailView({ post, channel, channels, campaign, notes: initialNotes, admins, pillars, basePath, today, initialTab }: PostDetailViewProps) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>(TABS.some((t) => t.value === initialTab) ? (initialTab as Tab) : post.status === "publicado" ? "analises" : "conteudo");
  const [refreshing, startRefresh] = useTransition();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editFields, setEditFields] = useState<FieldErrors>({});
  const [duplicating, setDuplicating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const notes = useNotes(initialNotes);
  const state = analysisState(post, today);
  const refresh = () => startRefresh(() => router.refresh());
  const disabled = busy || refreshing;
  const channelHref = `${basePath}/marketing/operacional/${channel.id}`;

  const patch = async (body: unknown, success: string) => {
    setBusy(true);
    setNotice(null);
    const result = await mktRequest<{ changed?: boolean; id?: string }>(`${basePath}/api/crm/marketing/posts/${post.id}`, "PATCH", body);
    setBusy(false);
    if (!result.ok) {
      setNotice({ tone: "error", text: result.text });
      return result;
    }
    setNotice({ tone: "success", text: result.data.changed === false ? "Nada mudou." : success });
    refresh();
    return result;
  };

  const saveEdit = async (form: PostForm) => {
    setBusy(true);
    setEditError(null);
    const result = await mktRequest<{ changed: boolean }>(`${basePath}/api/crm/marketing/posts/${post.id}`, "PATCH", { post: form });
    setBusy(false);
    if (!result.ok) {
      setEditError(result.text);
      setEditFields(result.fields ?? {});
      return;
    }
    setEditing(false);
    setNotice({ tone: "success", text: result.data.changed ? "Post atualizado. As alterações estão no histórico." : "Nada mudou." });
    refresh();
  };

  const remove = async () => {
    setBusy(true);
    const result = await mktRequest(`${basePath}/api/crm/marketing/posts/${post.id}`, "DELETE", {});
    setBusy(false);
    setConfirmDelete(false);
    if (!result.ok) setNotice({ tone: "error", text: result.text });
    else router.push(channelHref);
  };

  const published = post.published_at ? dateTime(post.published_at) : null;

  return (
    <div className="flex flex-col gap-6">
      <Link href={channelHref} className="inline-flex w-fit items-center gap-2 text-sm font-medium text-admin-text-description hover:text-text-primary">
        <FaArrowLeft aria-hidden className="h-3 w-3" />
        {channel.name}
      </Link>

      <header className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 gap-4">
          <ChannelAvatar channel={channel} size="lg" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="break-words text-[26px] font-semibold leading-[32px] text-text-primary">{post.title}</h1>
              <PostStatusBadge status={post.status} />
              <AnalysisBadge state={state} />
            </div>
            <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-admin-text-description">
              <span>{postContentTypes.label(post.content_type)}</span>
              {post.pillar && <span>· {post.pillar}</span>}
              {published ? <span>· publicado em {published}</span> : post.planned_date ? <span>· planejado para {shortDay(post.planned_date, true)}</span> : null}
              {campaign && (
                <span>
                  ·{" "}
                  <Link href={`${basePath}/marketing/campanhas/${campaign.id}`} className="text-admin-accent hover:underline">
                    {campaign.name}
                  </Link>
                </span>
              )}
              {post.owner_name && <span>· {post.owner_name}</span>}
              {post.url && (
                <a href={post.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-admin-accent hover:underline">
                  · ver post
                  <FaArrowUpRightFromSquare aria-hidden className="h-2.5 w-2.5" />
                </a>
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          {post.status !== "publicado" && post.status !== "descartado" && (
            <Button icon={FaRocket} onClick={() => patch({ status: "publicado" }, `Publicado. A tarefa de coletar as análises foi criada para daqui a ${ANALYSIS_DAYS} dias.`)} disabled={disabled}>
              Marcar como publicado
            </Button>
          )}
          {post.status === "descartado" && (
            <Button variant="secondary" onClick={() => patch({ status: "ideia" }, "Post recuperado como ideia.")} disabled={disabled}>
              Recuperar como ideia
            </Button>
          )}
          <Button
            variant="secondary"
            icon={FaPen}
            onClick={() => {
              setEditError(null);
              setEditFields({});
              setEditing(true);
            }}
            disabled={disabled}
          >
            Editar
          </Button>
          {channels.length > 1 && (
            <Button variant="ghost" icon={FaShareNodes} onClick={() => setDuplicating(true)} disabled={disabled}>
              Duplicar para outro canal
            </Button>
          )}
          {post.status !== "publicado" && (
            <Button variant="danger" icon={FaTrash} onClick={() => setConfirmDelete(true)} disabled={disabled}>
              Excluir
            </Button>
          )}
        </div>
      </header>

      {notice && (
        <p role={notice.tone === "error" ? "alert" : "status"} className={`rounded-lg px-4 py-3 text-sm font-medium ${notice.tone === "error" ? "bg-admin-danger/10 text-admin-danger" : "bg-admin-success/10 text-admin-success"}`}>
          {notice.text}
        </p>
      )}

      <div role="tablist" aria-label="Seções do post" className="flex gap-1 overflow-x-auto border-b border-admin-divider">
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
            {t.value === "analises" && (state === "pendente" || state === "atrasada") && <span aria-label="pendente" className="h-2 w-2 rounded-full bg-admin-stage-amber" />}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {tab === "conteudo" && (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
            <div className="flex min-w-0 flex-col gap-6">
              <TextBlock title="Gancho" text={post.hook} empty="Sem gancho. A primeira frase / os primeiros segundos." />
              <TextBlock title="Roteiro" text={post.script} empty="Sem roteiro ainda. Use “Editar” para escrever." />
              <TextBlock title="Legenda" text={post.caption} empty="Sem legenda." />
            </div>
            <div className="flex flex-col gap-6">
              <TextBlock title="Chamada para ação" text={post.cta} empty="Sem CTA." />
              <TextBlock title="Hashtags" text={post.hashtags} empty="Sem hashtags." />
              {post.source_post_id && (
                <Card>
                  <p className="text-sm text-admin-text-description">
                    Criado a partir de{" "}
                    <Link href={`${basePath}/marketing/operacional/posts/${post.source_post_id}`} className="text-admin-accent hover:underline">
                      outro post
                    </Link>
                    .
                  </p>
                </Card>
              )}
            </div>
          </div>
        )}
        {tab === "analises" && <MetricsPanel post={post} channel={channel} today={today} disabled={disabled} onSave={(form) => patch({ metrics: form }, "Análises salvas.")} onPublish={() => patch({ status: "publicado" }, "Publicado.")} />}
        {tab === "historico" && (
          <Card>
            <SectionHeader title="Histórico e observações" />
            <NotesTimeline
              postUrl={`${basePath}/api/crm/marketing/posts/${post.id}/notes`}
              initial={null}
              notes={notes.notes}
              loadError={false}
              onRetry={refresh}
              onAdded={(note: LeadNoteRow) => notes.prepend(note)}
              subject="post"
            />
          </Card>
        )}
      </div>

      {editing && (
        <PostFormModal
          mode="edit"
          channelName={channel.name}
          initial={postToForm(post)}
          admins={admins}
          pillars={pillars}
          basePath={basePath}
          busy={busy}
          serverError={editError}
          serverFields={editFields}
          onClose={() => setEditing(false)}
          onSubmit={saveEdit}
        />
      )}
      {duplicating && (
        <DuplicateModal
          channels={channels.filter((c) => c.id !== channel.id && !c.archived)}
          busy={busy}
          onClose={() => setDuplicating(false)}
          onConfirm={async (channelId) => {
            const result = await patch({ duplicate: { channel_id: channelId, request_id: crypto.randomUUID() } }, "Duplicado como ideia.");
            setDuplicating(false);
            if (result.ok && result.data.id) router.push(`${basePath}/marketing/operacional/posts/${result.data.id}`);
          }}
        />
      )}
      {confirmDelete && (
        <ConfirmDialog
          title="Excluir post"
          tone="danger"
          confirmLabel="Excluir"
          busy={busy}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={remove}
          message="O post ainda não foi publicado. Ele e o histórico serão apagados. Se quiser só tirar da produção, use a situação “Descartado”."
        />
      )}
    </div>
  );
}

function DuplicateModal({ channels, busy, onClose, onConfirm }: { channels: MarketingChannel[]; busy: boolean; onClose: () => void; onConfirm: (channelId: string) => void }) {
  const [target, setTarget] = useState(channels[0]?.id ?? "");
  return (
    <Modal
      title="Duplicar para outro canal"
      description="Copia título, tipo, tema, gancho, roteiro, legenda, CTA, hashtags e campanha como uma IDEIA no outro canal (sem data, link nem análises)."
      onClose={() => !busy && onClose()}
      widthClass="max-w-[520px]"
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button onClick={() => target && onConfirm(target)} disabled={busy || !target}>
            {busy ? "Duplicando..." : "Duplicar"}
          </Button>
        </div>
      }
    >
      {channels.length ? (
        <Field label="Canal de destino">
          {(p) => <Select {...p} options={channels.map((c) => ({ value: c.id, label: c.name }))} value={target} onChange={(e) => setTarget(e.target.value)} />}
        </Field>
      ) : (
        <p className="text-sm text-admin-text-description">Não há outro canal ativo.</p>
      )}
    </Modal>
  );
}

/** Análises do post: números padrão + métricas extras do canal + aprendizados. */
function MetricsPanel({ post, channel, today, disabled, onSave, onPublish }: { post: MarketingPost; channel: MarketingChannel; today: string; disabled: boolean; onSave: (form: MetricsForm) => Promise<unknown>; onPublish: () => void }) {
  const [form, setForm] = useState<MetricsForm>(() => metricsToForm(post, channel.extra_metrics));
  const [errors, setErrors] = useState<FieldErrors>({});
  const state = analysisState(post, today);

  if (post.status !== "publicado") {
    return (
      <Card>
        <p className="text-sm text-admin-text-description">As análises são registradas depois que o post vai ao ar. Marque como publicado e, {ANALYSIS_DAYS} dias depois, o painel avisa para coletar os números.</p>
        {post.status !== "descartado" && (
          <Button icon={FaRocket} className="mt-4" onClick={onPublish} disabled={disabled}>
            Marcar como publicado
          </Button>
        )}
      </Card>
    );
  }

  const parsed = validateMetricsForm(form, channel.extra_metrics);
  const m = parsed.ok ? parsed.value.metrics : post.metrics;
  const rate = engagementRate(m);
  const viewToLead = m.views && m.leads !== null ? m.leads / m.views : null;
  const leadToMql = m.leads && m.mql !== null ? m.mql / m.leads : null;
  const due = analysisDueDay(post.published_at!);

  const submit = async () => {
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    await onSave(form);
  };

  return (
    <div className="flex flex-col gap-6">
      {state === "aguardando" && (
        <p className="rounded-lg bg-admin-tip px-4 py-3 text-sm font-medium text-admin-tip-text">
          A coleta está marcada para <strong className="text-admin-tip-title">{shortDay(due, true)}</strong> ({ANALYSIS_DAYS} dias depois da publicação), quando os números já estabilizaram. Dá para preencher antes, se quiser.
        </p>
      )}
      {(state === "pendente" || state === "atrasada") && (
        <p className={`rounded-lg px-4 py-3 text-sm font-medium ${state === "atrasada" ? "bg-admin-danger/10 text-admin-danger" : "bg-admin-stage-amber/10 text-admin-stage-amber"}`}>
          Já passaram {ANALYSIS_DAYS} dias da publicação. Abra a rede, pegue os números e salve aqui. A tarefa “Coletar análises” é concluída sozinha.
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-admin-drawer-card p-4">
          <p className="text-xs font-medium text-admin-drawer-muted">Taxa de engajamento</p>
          <p className="mt-1 text-xl font-semibold text-text-primary">{rate === null ? "—" : percent1.format(rate)}</p>
          <p className="text-[11px] font-medium text-admin-text-hint">(curtidas + comentários + compart. + salvamentos) ÷ {m.reach ? "alcance" : "visualizações"}</p>
        </div>
        <div className="rounded-xl bg-admin-drawer-card p-4">
          <p className="text-xs font-medium text-admin-drawer-muted">Visualização → lead</p>
          <p className="mt-1 text-xl font-semibold text-text-primary">{viewToLead === null ? "—" : percent1.format(viewToLead)}</p>
        </div>
        <div className="rounded-xl bg-admin-drawer-card p-4">
          <p className="text-xs font-medium text-admin-drawer-muted">Lead → MQL</p>
          <p className="mt-1 text-xl font-semibold text-text-primary">{leadToMql === null ? "—" : percent1.format(leadToMql)}</p>
        </div>
      </div>

      <Card>
        <SectionHeader title="Números do post" />
        <p className="mt-1 text-xs text-admin-text-hint">Deixe em branco o que a rede não mostra. Aceita “12.345”, “1,2 mil”, “3,4k”.</p>
        <form
          className="mt-5 grid grid-cols-2 gap-x-4 gap-y-[18px] md:grid-cols-4 xl:grid-cols-7"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {POST_METRICS.map((metric) => (
            <Field key={metric.key} label={metric.label} error={errors[`m_${metric.key}`]}>
              {(p) => <TextInput {...p} inputMode="numeric" value={form.metrics[metric.key] ?? ""} onChange={(e) => setForm((f) => ({ ...f, metrics: { ...f.metrics, [metric.key]: e.target.value } }))} />}
            </Field>
          ))}
        </form>
        {channel.extra_metrics.length > 0 && (
          <div className="mt-6 border-t border-admin-divider pt-5">
            <h4 className="text-sm font-semibold text-text-primary">Métricas de {channel.name}</h4>
            <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-[18px] md:grid-cols-4">
              {channel.extra_metrics.map((d) => (
                <Field key={d.id} label={d.label} error={errors[`x_${d.id}`]} hint={d.format === "tempo" ? "segundos ou m:ss" : d.format === "percentual" ? "em %" : undefined}>
                  {(p) => (
                    <TextInput
                      {...p}
                      inputMode="decimal"
                      value={form.extra[d.id] ?? ""}
                      onChange={(e) => setForm((f) => ({ ...f, extra: { ...f.extra, [d.id]: e.target.value } }))}
                    />
                  )}
                </Field>
              ))}
            </div>
          </div>
        )}
        <div className="mt-6 border-t border-admin-divider pt-5">
          <Field label="Aprendizados" error={errors.insights} hint="O que funcionou, o que não funcionou, o que repetir.">
            {(p) => <TextArea {...p} heightClass="h-[110px]" value={form.insights} onChange={(e) => setForm((f) => ({ ...f, insights: e.target.value }))} placeholder="Ex.: o gancho com pergunta segurou bem; o CTA no fim gerou 4 directs." />}
          </Field>
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-admin-text-hint">{post.metrics_collected_at ? `Registradas pela primeira vez em ${dateTime(post.metrics_collected_at)}. Alterações vão para o histórico.` : "Ainda não registradas."}</p>
          <Button icon={FaCheck} onClick={submit} disabled={disabled}>
            {disabled ? "Salvando..." : "Salvar análises"}
          </Button>
        </div>
      </Card>
    </div>
  );
}
