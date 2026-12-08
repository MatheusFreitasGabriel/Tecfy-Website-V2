"use client";

import {
  FaBullhorn,
  FaCalendarCheck,
  FaCircleInfo,
  FaEnvelope,
  FaGoogle,
  FaHandshakeAngle,
  FaInstagram,
  FaLinkedin,
  FaMeta,
  FaPhone,
  FaWhatsapp,
} from "react-icons/fa6";
import { campaignChannels, campaignStatuses, type CampaignChannel, type CampaignStatus } from "@/lib/admin/crm/options";
import type { Campaign } from "@/lib/admin/crm/types";
import Tooltip from "../form/Tooltip";

export { colorVar, money } from "../products/productVisuals";

export const integer = new Intl.NumberFormat("pt-BR");
export const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 0 });
export const percent1 = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
/** Reais com centavos ("R$ 12,50") — custos por lead/venda. */
export const moneyCents = (v: number) => brl.format(v);

export const CHANNEL_ICON: Record<CampaignChannel, React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>> = {
  google_ads: FaGoogle,
  meta_ads: FaMeta,
  instagram: FaInstagram,
  linkedin: FaLinkedin,
  email: FaEnvelope,
  whatsapp: FaWhatsapp,
  evento: FaCalendarCheck,
  indicacao: FaHandshakeAngle,
  outbound: FaPhone,
  outro: FaBullhorn,
};

const STATUS_STYLE: Record<CampaignStatus, string> = {
  planejamento: "border-border-card text-white/60",
  agendada: "border-admin-stage-blue/50 text-admin-stage-blue",
  ativa: "border-admin-success/60 text-admin-success",
  pausada: "border-admin-stage-amber/50 text-admin-stage-amber",
  encerrada: "border-border-card text-white/45",
  cancelada: "border-admin-danger/50 text-admin-danger",
};

/** Selo da situação (Planejamento, Ativa…). */
export function CampaignStatusBadge({ status, archived = false }: { status: CampaignStatus; archived?: boolean }) {
  return (
    <Tooltip label={archived ? "Arquivada" : campaignStatuses.label(status)} description={archived ? "Fora da lista do dia a dia. Os números continuam guardados." : campaignStatuses.hint(status)}>
      <span
        tabIndex={0}
        className={`inline-flex h-6 items-center gap-1.5 whitespace-nowrap border px-2 text-[10px] font-semibold uppercase tracking-[0.08em] outline-none focus-visible:ring-2 focus-visible:ring-primary ${
          archived ? "border-border-card text-white/40" : STATUS_STYLE[status]
        }`}
      >
        {status === "ativa" && !archived && <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-admin-success" />}
        {archived ? "Arquivada" : campaignStatuses.label(status)}
      </span>
    </Tooltip>
  );
}

/** Ícone + nome do canal. */
export function ChannelLabel({ channel, className = "" }: { channel: CampaignChannel; className?: string }) {
  const Icon = CHANNEL_ICON[channel];
  return (
    <span className={`inline-flex min-w-0 items-center gap-1.5 ${className}`}>
      <Icon aria-hidden className="h-3 w-3 shrink-0" />
      <span className="truncate">{campaignChannels.label(channel)}</span>
    </span>
  );
}

const dayFmt = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", timeZone: "UTC" });
const dayYearFmt = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const fmtDay = (d: string, withYear: boolean) => (withYear ? dayYearFmt : dayFmt).format(new Date(`${d}T12:00:00Z`)).replace(/\./g, "");

/** "12 nov – 30 nov 2026" / "A partir de 12 nov 2026" / "Sem datas". */
export function periodLabel(c: Pick<Campaign, "start_date" | "end_date">): string {
  if (!c.start_date) return "Sem datas";
  if (!c.end_date) return `A partir de ${fmtDay(c.start_date, true)}`;
  const sameYear = c.start_date.slice(0, 4) === c.end_date.slice(0, 4);
  return `${fmtDay(c.start_date, !sameYear)} – ${fmtDay(c.end_date, true)}`;
}

/** Barra de meta: "37 de 50 leads". */
export function GoalProgress({ label, value, goal, format = (v: number) => integer.format(v) }: { label: string; value: number; goal: number | null; format?: (v: number) => string }) {
  if (!goal) return null;
  const ratio = value / goal;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3 text-xs font-medium text-admin-text-description">
        <span>{label}</span>
        <span>
          <span className="font-semibold text-text-primary">{format(value)}</span> de {format(goal)} · {percent.format(ratio)}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-admin-badge" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(1, ratio) * 100)}>
        <div className={`h-full rounded-full ${ratio >= 1 ? "bg-admin-success" : "bg-white"}`} style={{ width: `${Math.min(100, Math.round(ratio * 100))}%` }} />
      </div>
    </div>
  );
}

/** Indicador com rótulo, valor e apoio (topo das telas). */
export function Kpi({ label, value, hint, tip }: { label: string; value: string; hint?: string; tip?: string }) {
  // O card ocupa sempre a coluna inteira; a explicação fica num ícone (o Tooltip envolve o filho num span inline).
  return (
    <div className="flex h-full w-full min-w-0 flex-col gap-1 rounded-xl bg-background-kpi p-5 outline outline-1 -outline-offset-1 outline-admin-table-border">
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-xs font-medium uppercase tracking-[0.06em] text-admin-text-description">{label}</p>
        {tip && (
          <Tooltip label={label} description={tip}>
            <button type="button" aria-label={`Sobre: ${label}`} className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-admin-text-hint hover:text-text-primary focus-visible:outline-2 focus-visible:outline-admin-primary">
              <FaCircleInfo aria-hidden className="h-3 w-3" />
            </button>
          </Tooltip>
        )}
      </div>
      <p className="truncate text-2xl font-semibold leading-8 text-text-primary">{value}</p>
      {hint && <p className="text-xs font-medium text-admin-text-hint">{hint}</p>}
    </div>
  );
}

const keyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
/** "AAAA-MM-DD" de um instante, em Brasília. */
export const brazilDayKey = (ms: number) => keyFmt.format(new Date(ms));

/** Mensagem amigável para erros da API de campanhas. */
export async function campaignErrorMessage(response: Response): Promise<{ text: string; fields?: Record<string, string> }> {
  const data = (await response.json().catch(() => ({}))) as { error?: string; fields?: Record<string, string> };
  if (data.error === "slug_taken") return { text: "Este código de link já é de outra campanha. Escolha outro.", fields: data.fields };
  if (data.error === "campaign_in_use") return { text: "Esta campanha já tem leads e não pode ser excluída. Arquive em vez disso." };
  if (data.error === "limit_reached") return { text: "Limite atingido nesta campanha. Remova itens antigos antes de adicionar." };
  if (data.error === "checklist_applied") return { text: "O checklist padrão já foi aplicado nesta campanha." };
  if (response.status === 401) return { text: "Sua sessão expirou. Entre de novo no painel." };
  if (response.status === 404) return { text: "Esta campanha não existe mais." };
  if (response.status === 400) return { text: "Confira os campos destacados.", fields: data.fields };
  return { text: "Não foi possível salvar. Tente de novo." };
}
