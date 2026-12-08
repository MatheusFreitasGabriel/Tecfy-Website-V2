"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FaArrowLeft, FaBan, FaBoxArchive, FaCheck, FaCopy, FaPause, FaPen, FaPlay, FaRocket, FaRotateLeft, FaTrash } from "react-icons/fa6";
import { campaignObjectives, dealStatuses, leadQualifications, leadStages, postContentTypes, postStatuses } from "@/lib/admin/crm/options";
import { campaignStatus, campaignToForm, trackingUrl, type CampaignForm } from "@/lib/admin/crm/campaignValidation";
import type { AdminUserOption, CampaignDetail, LeadNoteRow } from "@/lib/admin/crm/types";
import type { FieldErrors } from "@/lib/admin/crm/validation";
import Button from "../form/Button";
import ConfirmDialog from "../form/ConfirmDialog";
import { formatDateTime } from "../leads/leadVisuals";
import NotesTimeline from "../shared/NotesTimeline";
import { Card, SectionHeader } from "../shared/entityVisuals";
import { useNotes } from "../shared/useNotes";
import CampaignFormModal from "./CampaignFormModal";
import CampaignPlanning from "./CampaignPlanning";
import CampaignResults from "./CampaignResults";
import { CampaignStatusBadge, ChannelLabel, campaignErrorMessage, colorVar, integer, periodLabel } from "./campaignVisuals";

interface CampaignDetailViewProps {
  campaign: CampaignDetail;
  admins: AdminUserOption[];
  products: { id: string; name: string }[];
  basePath: string;
  currentUid: string;
  today: string;
  initialTab: string | null;
}

type Tab = "resultados" | "planejamento" | "leads" | "posts" | "historico";
const TABS: { value: Tab; label: string }[] = [
  { value: "resultados", label: "Resultados" },
  { value: "planejamento", label: "Planejamento" },
  { value: "leads", label: "Leads" },
  { value: "posts", label: "Posts" },
  { value: "historico", label: "Histórico" },
];

type Confirm = { action: "cancel" | "archive" | "delete" } | null;

/** Botão "Copiar" com confirmação visual. */
function CopyButton({ text, label = "Copiar link" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="secondary"
      icon={copied ? FaCheck : FaCopy}
      className="h-9 px-4 text-[13px]"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        } catch {
          window.prompt("Copie o link:", text);
        }
      }}
    >
      {copied ? "Copiado!" : label}
    </Button>
  );
}

/** Link rastreável + variações por criativo (utm_content). */
function TrackingCard({ campaign }: { campaign: CampaignDetail }) {
  const [content, setContent] = useState("");
  const url = trackingUrl(campaign);
  const variant = content.trim() ? trackingUrl(campaign, content) : null;
  return (
    <Card>
      <SectionHeader title="Link rastreável" />
      <p className="mt-1 text-xs font-medium text-admin-text-hint">Use este link nos anúncios, posts, bio, e-mails e QR Codes. Quem preencher o formulário do site em até 30 dias cai nesta campanha.</p>
      <div className="mt-4 flex flex-col gap-3 md:flex-row md:items-center">
        <code className="min-w-0 flex-1 break-all rounded-lg bg-admin-drawer-card px-4 py-3 font-mono text-xs text-admin-text-label">{url}</code>
        <CopyButton text={url} />
      </div>
      <div className="mt-4 flex flex-col gap-2">
        <label htmlFor="utm-content" className="text-xs font-medium text-admin-text-description">
          Variação por criativo (opcional): diferencia anúncios/posts no Google Analytics
        </label>
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <input
            id="utm-content"
            value={content}
            maxLength={60}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Ex.: video-15s-a, story-dia-1"
            className="h-9 min-w-0 flex-1 rounded-lg bg-admin-input px-3.5 text-[13px] font-medium text-admin-text-input outline outline-1 -outline-offset-1 outline-admin-input-border placeholder:text-admin-text-hint focus:outline-2 focus:outline-admin-primary"
          />
          {variant && <CopyButton text={variant} label="Copiar variação" />}
        </div>
      </div>
      {campaign.slug_aliases.length > 0 && <p className="mt-3 text-xs text-admin-text-hint">Códigos antigos que continuam valendo: {campaign.slug_aliases.join(", ")}.</p>}
    </Card>
  );
}

/** Página da campanha: cabeçalho com ações, link rastreável e as abas Resultados / Planejamento / Leads / Histórico. */
export default function CampaignDetailView({ campaign, admins, products, basePath, currentUid, today, initialTab }: CampaignDetailViewProps) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>(TABS.some((t) => t.value === initialTab) ? (initialTab as Tab) : "resultados");
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [serverFields, setServerFields] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [refreshing, startRefresh] = useTransition();
  const notes = useNotes(campaign.notes);
  const status = campaignStatus(campaign, today);
  const m = campaign.metrics;
  const owner = campaign.owner_name;

  const refresh = () => startRefresh(() => router.refresh());

  /** PATCH na campanha; recarrega a página com os dados novos. */
  const patch = async (body: Record<string, unknown>, success: string): Promise<{ ok: boolean; fields?: FieldErrors }> => {
    setBusy(true);
    setNotice(null);
    setServerError(null);
    setServerFields({});
    try {
      const response = await fetch(`${basePath}/api/crm/campaigns/${campaign.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        credentials: "same-origin",
      });
      if (!response.ok) {
        const message = await campaignErrorMessage(response);
        if (editing) {
          setServerError(message.text);
          setServerFields(message.fields ?? {});
        } else setNotice({ tone: "error", text: message.text });
        return { ok: false, fields: message.fields };
      }
      const data = (await response.json()) as { changed?: boolean };
      setNotice({ tone: "success", text: data.changed === false ? "Nada mudou." : success });
      refresh();
      return { ok: true };
    } catch {
      setNotice({ tone: "error", text: "Sem conexão com o servidor. Tente de novo." });
      return { ok: false };
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      const response = await fetch(`${basePath}/api/crm/campaigns/${campaign.id}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: "{}", credentials: "same-origin" });
      if (!response.ok) {
        setNotice({ tone: "error", text: (await campaignErrorMessage(response)).text });
        return;
      }
      router.push(`${basePath}/marketing/campanhas`);
    } catch {
      setNotice({ tone: "error", text: "Sem conexão com o servidor. Tente de novo." });
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const disabled = busy || refreshing;
  const statusAction =
    campaign.archived ? null : status === "planejamento" ? (
      <Button icon={FaRocket} onClick={() => patch({ status: "release" }, campaign.start_date ? "Campanha liberada: segue as datas." : "Campanha liberada. Defina a data de início para ela ficar ativa.")} disabled={disabled}>
        Liberar campanha
      </Button>
    ) : status === "pausada" || status === "cancelada" ? (
      <Button icon={FaPlay} onClick={() => patch({ status: "resume" }, "Campanha retomada.")} disabled={disabled}>
        {status === "cancelada" ? "Reativar" : "Retomar"}
      </Button>
    ) : status === "ativa" || status === "agendada" ? (
      <Button variant="secondary" icon={FaPause} onClick={() => patch({ status: "pause" }, "Campanha pausada.")} disabled={disabled}>
        Pausar
      </Button>
    ) : null;

  return (
    <div className="flex flex-col gap-6">
      <Link href={`${basePath}/marketing/campanhas`} className="inline-flex w-fit items-center gap-2 text-sm font-medium text-admin-text-description hover:text-text-primary">
        <FaArrowLeft aria-hidden className="h-3 w-3" />
        Campanhas
      </Link>

      <header className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 gap-4">
          <span aria-hidden style={colorVar(campaign.color)} className="mt-1 w-1.5 shrink-0 self-stretch rounded-full bg-(--pc)" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="break-words text-[28px] font-semibold leading-[34px] text-text-primary">{campaign.name}</h1>
              <CampaignStatusBadge status={status} archived={campaign.archived} />
            </div>
            <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-medium text-admin-text-description">
              <ChannelLabel channel={campaign.channel} />
              <span aria-hidden>·</span>
              <span>{campaignObjectives.label(campaign.objective)}</span>
              <span aria-hidden>·</span>
              <span>{periodLabel(campaign)}</span>
              {owner && (
                <>
                  <span aria-hidden>·</span>
                  <span>Responsável: {owner}</span>
                </>
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          {statusAction}
          {status === "pausada" && !campaign.archived && (
            <Button variant="secondary" icon={FaRotateLeft} onClick={() => patch({ status: "plan" }, "Campanha voltou para Planejamento.")} disabled={disabled}>
              Voltar ao planejamento
            </Button>
          )}
          <Button
            variant="secondary"
            icon={FaPen}
            onClick={() => {
              setServerError(null);
              setServerFields({});
              setEditing(true);
            }}
            disabled={disabled}
          >
            Editar
          </Button>
          {!campaign.archived && status !== "cancelada" && status !== "encerrada" && (
            <Button variant="ghost" icon={FaBan} onClick={() => setConfirm({ action: "cancel" })} disabled={disabled}>
              Cancelar
            </Button>
          )}
          <Button variant="ghost" icon={FaBoxArchive} onClick={() => (campaign.archived ? patch({ status: "unarchive" }, "Campanha desarquivada.") : setConfirm({ action: "archive" }))} disabled={disabled}>
            {campaign.archived ? "Desarquivar" : "Arquivar"}
          </Button>
          {m.leads === 0 && (
            <Button variant="danger" icon={FaTrash} onClick={() => setConfirm({ action: "delete" })} disabled={disabled}>
              Excluir
            </Button>
          )}
        </div>
      </header>

      {notice && (
        <p
          role={notice.tone === "error" ? "alert" : "status"}
          className={`rounded-lg px-4 py-3 text-sm font-medium ${notice.tone === "error" ? "bg-admin-danger/10 text-admin-danger" : "bg-admin-success/10 text-admin-success"}`}
        >
          {notice.text}
        </p>
      )}
      {status === "planejamento" && !campaign.archived && (
        <p className="rounded-lg bg-admin-tip px-4 py-3 text-sm font-medium text-admin-tip-text">
          Em planejamento. Monte o checklist, o orçamento e os criativos na aba Planejamento; quando estiver pronta, clique em <strong className="text-admin-tip-title">Liberar campanha</strong>. O link já registra leads desde agora.
        </p>
      )}

      <TrackingCard campaign={campaign} />

      <div role="tablist" aria-label="Seções da campanha" className="flex gap-1 overflow-x-auto border-b border-admin-divider">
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
            {t.value === "leads" && <span className="rounded-md bg-admin-badge px-1.5 text-xs text-admin-badge-text">{integer.format(m.leads)}</span>}
            {t.value === "posts" && campaign.posts.length > 0 && <span className="rounded-md bg-admin-badge px-1.5 text-xs text-admin-badge-text">{integer.format(campaign.posts.length)}</span>}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {tab === "resultados" && <CampaignResults campaign={campaign} today={today} />}
        {tab === "planejamento" && (
          <CampaignPlanning campaign={campaign} basePath={basePath} admins={admins} currentUid={currentUid} today={today} patch={patch} refresh={refresh} busy={disabled} />
        )}
        {tab === "leads" && <LeadsTable campaign={campaign} basePath={basePath} />}
        {tab === "posts" && <CampaignPosts campaign={campaign} basePath={basePath} />}
        {tab === "historico" && (
          <Card>
            <SectionHeader title="Histórico e observações" />
            <NotesTimeline
              postUrl={`${basePath}/api/crm/campaigns/${campaign.id}/notes`}
              initial={null}
              notes={notes.notes}
              loadError={false}
              onRetry={refresh}
              onAdded={(note: LeadNoteRow) => notes.prepend(note)}
              subject="campanha"
            />
          </Card>
        )}
      </div>

      {editing && (
        <CampaignFormModal
          mode="edit"
          initial={campaignToForm(campaign)}
          admins={admins}
          products={mergeProducts(products, campaign.product_names)}
          busy={busy}
          serverError={serverError}
          serverFields={serverFields}
          onClose={() => setEditing(false)}
          onSubmit={async (form: CampaignForm) => {
            if ((await patch({ campaign: form }, "Campanha atualizada. As alterações estão no histórico.")).ok) setEditing(false);
          }}
        />
      )}

      {confirm && (
        <ConfirmDialog
          title={confirm.action === "cancel" ? "Cancelar campanha" : confirm.action === "archive" ? "Arquivar campanha" : "Excluir campanha"}
          tone={confirm.action === "archive" ? "primary" : "danger"}
          confirmLabel={confirm.action === "cancel" ? "Cancelar campanha" : confirm.action === "archive" ? "Arquivar" : "Excluir"}
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            if (confirm.action === "delete") return remove();
            await patch({ status: confirm.action }, confirm.action === "cancel" ? "Campanha cancelada." : "Campanha arquivada.");
            setConfirm(null);
          }}
          message={
            confirm.action === "cancel"
              ? "A campanha fica como Cancelada (dá para reativar). Leads que já chegaram continuam ligados a ela, e o link continua registrando quem entrar por ele."
              : confirm.action === "archive"
                ? "Sai da lista do dia a dia e das buscas de campanha nos cadastros. Os números e o histórico continuam guardados; dá para desarquivar quando quiser."
                : "A campanha não tem nenhum lead. Ela e o histórico serão apagados, e o código do link fica livre para outra campanha."
          }
        />
      )}
    </div>
  );
}

/** Produtos ativos + os que a campanha já tem (mesmo se desativados depois). */
function mergeProducts(active: { id: string; name: string }[], current: { id: string; name: string }[]) {
  const ids = new Set(active.map((p) => p.id));
  return [...active, ...current.filter((p) => !ids.has(p.id))];
}

/** Posts do operacional ligados à campanha, com os números principais. */
function CampaignPosts({ campaign, basePath }: { campaign: CampaignDetail; basePath: string }) {
  const posts = campaign.posts;
  if (!posts.length) {
    return (
      <Card>
        <p className="text-sm text-admin-text-description">
          Nenhum post ligado a esta campanha. No{" "}
          <Link href={`${basePath}/marketing/operacional`} className="text-admin-accent hover:underline">
            Operacional
          </Link>
          , escolha a campanha ao cadastrar ou editar um post.
        </p>
      </Card>
    );
  }
  const sum = (k: "views" | "leads" | "mql") => posts.reduce((s, p) => s + (p.metrics[k] ?? 0), 0);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-admin-text-description">
        {integer.format(posts.filter((p) => p.status === "publicado").length)} publicados · {integer.format(sum("views"))} visualizações · {integer.format(sum("leads"))} leads · {integer.format(sum("mql"))} MQL (números registrados nos posts)
      </p>
      <div className="overflow-hidden rounded-xl bg-admin-table outline outline-1 -outline-offset-1 outline-admin-table-border">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse">
            <thead className="bg-admin-table-head">
              <tr className="text-left text-xs font-medium leading-[18px] text-admin-table-head-text">
                <th scope="col" className="px-3 py-[13px] pl-6 font-medium">Post</th>
                <th scope="col" className="px-3 py-[13px] font-medium">Situação</th>
                <th scope="col" className="px-3 py-[13px] font-medium">Publicado em</th>
                <th scope="col" className="px-3 py-[13px] text-right font-medium">Visualizações</th>
                <th scope="col" className="px-3 py-[13px] pr-6 text-right font-medium">Leads / MQL</th>
              </tr>
            </thead>
            <tbody>
              {posts.map((p, i) => (
                <tr key={p.id} className={`h-[58px] border-b border-admin-table-divider last:border-0 ${i % 2 ? "bg-admin-table-alt" : "bg-admin-table"}`}>
                  <td className="max-w-[340px] px-3 pl-6">
                    <Link href={`${basePath}/marketing/operacional/posts/${p.id}`} className="block truncate text-sm font-semibold text-text-primary hover:underline">
                      {p.title}
                    </Link>
                    <p className="mt-[3px] truncate text-xs font-medium text-admin-table-subtext">
                      {p.channel_name} · {postContentTypes.label(p.content_type)}
                    </p>
                  </td>
                  <td className="px-3 text-[13px] font-medium text-admin-text-label">{postStatuses.label(p.status)}</td>
                  <td className="px-3 text-[13px] font-medium text-admin-text-label">{p.published_at ? formatDateTime(p.published_at) : "—"}</td>
                  <td className="px-3 text-right text-[13px] font-semibold text-text-primary">{p.metrics.views === null ? "—" : integer.format(p.metrics.views)}</td>
                  <td className="px-3 pr-6 text-right text-[13px] font-medium text-text-primary">
                    {p.metrics.leads ?? "—"} / {p.metrics.mql ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function LeadsTable({ campaign, basePath }: { campaign: CampaignDetail; basePath: string }) {
  const leads = [...campaign.leads].sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""));
  if (!leads.length) {
    return (
      <Card>
        <p className="text-sm text-admin-text-description">
          Nenhum lead nesta campanha ainda. Eles chegam pelo link rastreável (formulário do site) ou quando você escolhe a campanha ao criar um lead, importar uma planilha ou pedir à IA.
        </p>
      </Card>
    );
  }
  return (
    <div className="overflow-hidden rounded-xl bg-admin-table outline outline-1 -outline-offset-1 outline-admin-table-border">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] border-collapse">
          <thead className="bg-admin-table-head">
            <tr className="text-left text-xs font-medium leading-[18px] text-admin-table-head-text">
              <th scope="col" className="px-3 py-[13px] pl-6 font-medium">Lead</th>
              <th scope="col" className="px-3 py-[13px] font-medium">Etapa</th>
              <th scope="col" className="px-3 py-[13px] font-medium">Qualificação</th>
              <th scope="col" className="px-3 py-[13px] font-medium">Resultado</th>
              <th scope="col" className="px-3 py-[13px] font-medium">Entrada</th>
              <th scope="col" className="px-3 py-[13px] pr-6 font-medium">Chegou em</th>
            </tr>
          </thead>
          <tbody>
            {leads.map((l, i) => (
              <tr key={l.id} className={`h-[60px] border-b border-admin-table-divider last:border-0 ${i % 2 ? "bg-admin-table-alt" : "bg-admin-table"}`}>
                <td className="max-w-[300px] px-3 pl-6">
                  <Link href={`${basePath}/leads?lead=${encodeURIComponent(l.id)}`} className="block truncate text-sm font-semibold text-text-primary hover:underline">
                    {l.title}
                  </Link>
                  <p className="mt-[3px] truncate text-xs font-medium text-admin-table-subtext">{[l.contact_name, l.company_name].filter(Boolean).join(" · ") || "—"}</p>
                </td>
                <td className="px-3 text-[13px] font-medium text-admin-text-label">{leadStages.label(l.stage)}</td>
                <td className="px-3 text-[13px] font-medium text-admin-text-label">{leadQualifications.label(l.qualification)}</td>
                <td className="px-3 text-[13px] font-semibold">
                  {l.sold ? (
                    <span className="text-admin-success">Vendido</span>
                  ) : l.deal_id ? (
                    <Link href={`${basePath}/negociacoes/${l.deal_id}`} className="text-admin-accent hover:underline">
                      {l.deal_status ? dealStatuses.label(l.deal_status) : "Negociação"}
                    </Link>
                  ) : (
                    <span className="font-medium text-admin-text-hint">Lead</span>
                  )}
                </td>
                <td className="px-3 text-[13px] font-medium text-admin-text-label">{l.entry === "website" ? "Site (link)" : "Manual"}</td>
                <td className="px-3 pr-6 text-[13px] font-medium text-admin-text-label">{formatDateTime(l.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
