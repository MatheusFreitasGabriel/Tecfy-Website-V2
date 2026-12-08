"use client";

import {
  FaAlignLeft,
  FaBlog,
  FaCircleDot,
  FaClone,
  FaFileLines,
  FaFilm,
  FaImage,
  FaSquarePollVertical,
  FaTowerBroadcast,
  FaVideo,
  FaRegCircle,
  FaEnvelopeOpenText,
  FaFacebook,
  FaGlobe,
  FaInstagram,
  FaLinkedin,
  FaThreads,
  FaTiktok,
  FaXTwitter,
  FaYoutube,
} from "react-icons/fa6";
import type { IconType } from "react-icons";
import { marketingChannelKinds, marketingNetworks, postStatuses, type MarketingNetwork, type PostContentType, type PostStatus } from "@/lib/admin/crm/options";
import type { AnalysisState } from "@/lib/admin/marketing/marketingValidation";
import type { MarketingChannel } from "@/lib/admin/marketing/types";
import Tooltip from "../form/Tooltip";
import { colorVar } from "../campaigns/campaignVisuals";

export { GoalProgress, Kpi, colorVar, integer, percent, percent1 } from "../campaigns/campaignVisuals";

export const NETWORK_ICON: Record<MarketingNetwork, IconType> = {
  instagram: FaInstagram,
  threads: FaThreads,
  linkedin: FaLinkedin,
  tiktok: FaTiktok,
  youtube: FaYoutube,
  x: FaXTwitter,
  facebook: FaFacebook,
  blog: FaBlog,
  newsletter: FaEnvelopeOpenText,
  outro: FaGlobe,
};

/** Ícone de cada tipo de conteúdo (calendário, metas de formato). */
export const FORMAT_ICON: Record<PostContentType, IconType> = {
  video: FaVideo,
  reels: FaFilm,
  carrossel: FaClone,
  imagem: FaImage,
  texto: FaAlignLeft,
  story: FaCircleDot,
  artigo: FaFileLines,
  live: FaTowerBroadcast,
  enquete: FaSquarePollVertical,
  outro: FaRegCircle,
};

/** Números grandes curtos: 1,2 mil · 3,4 mi. */
export const compact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
export const num = (v: number | null | undefined) => (v === null || v === undefined ? "—" : v.toLocaleString("pt-BR"));
export const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toLocaleString("pt-BR")}`;

const dayFmt = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", timeZone: "UTC" });
const dayYearFmt = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
/** "12 nov" / "12 nov 2026" de um "AAAA-MM-DD". */
export const shortDay = (d: string, withYear = false) => (withYear ? dayYearFmt : dayFmt).format(new Date(`${d}T12:00:00Z`)).replace(/\./g, "");
const dtFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
export const dateTime = (iso: string) => dtFmt.format(new Date(iso)).replace(/\./g, "");

/** Quadrado colorido com o ícone da rede. */
export function ChannelAvatar({ channel, size = "md" }: { channel: Pick<MarketingChannel, "network" | "color">; size?: "sm" | "md" | "lg" }) {
  const Icon = NETWORK_ICON[channel.network];
  const box = size === "lg" ? "h-14 w-14 rounded-xl" : size === "sm" ? "h-8 w-8 rounded-lg" : "h-11 w-11 rounded-lg";
  const icon = size === "lg" ? "h-6 w-6" : size === "sm" ? "h-3.5 w-3.5" : "h-5 w-5";
  return (
    <span aria-hidden style={colorVar(channel.color)} className={`flex shrink-0 items-center justify-center bg-(--pc)/15 text-(--pc) outline outline-1 -outline-offset-1 outline-(--pc)/40 ${box}`}>
      <Icon className={icon} />
    </span>
  );
}

/** "Instagram · Empresa · @tecfy". */
export const channelSubtitle = (c: Pick<MarketingChannel, "network" | "kind" | "handle">) =>
  [marketingNetworks.label(c.network), marketingChannelKinds.label(c.kind), c.handle ? `@${c.handle}` : null].filter(Boolean).join(" · ");

const STATUS_STYLE: Record<PostStatus, string> = {
  ideia: "border-border-card text-white/60",
  roteiro: "border-admin-stage-blue/50 text-admin-stage-blue",
  pronto: "border-admin-stage-orange/50 text-admin-stage-orange",
  agendado: "border-admin-stage-amber/50 text-admin-stage-amber",
  publicado: "border-admin-success/60 text-admin-success",
  descartado: "border-border-card text-white/35",
};

export function PostStatusBadge({ status }: { status: PostStatus }) {
  return (
    <span title={postStatuses.hint(status)} className={`inline-flex h-6 items-center whitespace-nowrap border px-2 text-[10px] font-semibold uppercase tracking-[0.08em] ${STATUS_STYLE[status]}`}>
      {postStatuses.label(status)}
    </span>
  );
}

const ANALYSIS: Partial<Record<AnalysisState, { label: string; hint: string; className: string }>> = {
  aguardando: { label: "Aguardando 14 dias", hint: "As análises são coletadas 14 dias depois da publicação.", className: "text-admin-text-hint" },
  pendente: { label: "Análise pendente", hint: "Já passaram 14 dias: colete os números na rede e registre aqui.", className: "text-admin-stage-amber" },
  atrasada: { label: "Análise atrasada", hint: "Passou mais de uma semana da data de coleta.", className: "text-admin-danger" },
  coletada: { label: "Análise registrada", hint: "Os números deste post já foram registrados.", className: "text-admin-success" },
};

/** Selo da coleta de análises (nada para posts não publicados). */
export function AnalysisBadge({ state }: { state: AnalysisState }) {
  const a = ANALYSIS[state];
  if (!a) return null;
  return (
    <Tooltip label={a.label} description={a.hint}>
      <span tabIndex={0} className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold outline-none focus-visible:ring-2 focus-visible:ring-primary ${a.className}`}>
        <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
        {a.label}
      </span>
    </Tooltip>
  );
}

/** Mensagem amigável para erros da API do operacional. */
export async function mktErrorMessage(response: Response): Promise<{ text: string; fields?: Record<string, string> }> {
  const data = (await response.json().catch(() => ({}))) as { error?: string; fields?: Record<string, string> };
  if (data.error === "channel_in_use") return { text: "Este canal tem posts e não pode ser excluído. Arquive em vez disso." };
  if (data.error === "post_published") return { text: "Post publicado não é excluído (as análises ficam no histórico). Mude a situação se precisar." };
  if (data.error === "not_published") return { text: "Marque o post como publicado antes de registrar as análises." };
  if (data.error === "channel_not_found") return { text: "Esse canal não existe mais." };
  if (response.status === 401) return { text: "Sua sessão expirou. Entre de novo no painel." };
  if (response.status === 404) return { text: "Este registro não existe mais." };
  if (response.status === 400) return { text: "Confira os campos destacados.", fields: data.fields };
  return { text: "Não foi possível salvar. Tente de novo." };
}

/** fetch JSON do painel com mensagem amigável. */
export async function mktRequest<T = Record<string, unknown>>(url: string, method: "POST" | "PATCH" | "DELETE", body: unknown): Promise<{ ok: true; data: T } | { ok: false; text: string; fields?: Record<string, string> }> {
  try {
    const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}), credentials: "same-origin" });
    if (!response.ok) return { ok: false, ...(await mktErrorMessage(response)) };
    return { ok: true, data: (await response.json()) as T };
  } catch {
    return { ok: false, text: "Sem conexão com o servidor. Tente de novo." };
  }
}
