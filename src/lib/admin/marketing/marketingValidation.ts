/**
 * Marketing → Operacional: validação de canais, posts, análises e seguidores, e as regras de
 * "análise pendente" (14 dias depois da publicação). Módulo PURO (cliente e servidor).
 */
import { extraMetricFormats, marketingChannelKinds, marketingNetworks, postContentTypes, postStatuses, stageColors, type ExtraMetricFormat, type PostStatus } from "../crm/options";
import { isValidDay } from "../crm/campaignValidation";
import type { FieldErrors, Result } from "../crm/validation";
import { POST_METRICS, type ChannelData, type ChannelSchedule, type ExtraMetricDef, type MarketingChannel, type MarketingPost, type PostMetricKey, type PostMetrics, type PostRow, type SpecialDate } from "./types";

export const MKT_LIMITS = {
  channelName: 60,
  handle: 60,
  url: 500,
  extraMetrics: 8,
  extraLabel: 40,
  title: 120,
  pillar: 60,
  hook: 300,
  script: 10_000,
  caption: 3_000,
  cta: 200,
  hashtags: 500,
  insights: 2_000,
  metric: 1_000_000_000,
  followers: 1_000_000_000,
} as const;
export const MKT_MAX_BYTES = 48 * 1024;

/** Dias depois da publicação para coletar as análises. */
export const ANALYSIS_DAYS = 14;
/** Depois de quantos dias da data de coleta a análise conta como atrasada. */
export const ANALYSIS_LATE_AFTER = 7;

const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const clean = (v: unknown): string =>
  str(v)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[ \t]+/g, " ")
    .trim();
/** Texto longo: mantém quebras de linha (máximo 2 seguidas). */
const cleanLong = (v: unknown): string =>
  str(v)
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
const isId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** "AAAA-MM-DD" (Brasília) de um instante. */
export const brDay = (iso: string | number | Date) => dayFmt.format(new Date(iso));
/** "HH:MM" (Brasília) de um instante. */
export const brTime = (iso: string | number | Date) => timeFmt.format(new Date(iso));
export const addDays = (day: string, n: number) => {
  const t = new Date(`${day}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};

/** Link: aceita sem "https://"; só http(s). */
export function normalizeUrl(raw: unknown): string | null | false {
  const value = clean(raw);
  if (!value) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "https:" && url.protocol !== "http:") return false;
    if (!url.hostname.includes(".")) return false;
    const out = url.toString();
    return out.length <= MKT_LIMITS.url ? out : false;
  } catch {
    return false;
  }
}

// ── Números digitados ────────────────────────────────────────────────────────

/** Inteiro digitado em pt-BR: "12.345", "12 345", "1,2 mil", "3,4k", "1,5 mi". */
export function parseCount(raw: unknown): number | null | false {
  const text = clean(raw).toLowerCase().replace(/\s+/g, " ");
  if (!text) return null;
  const m = text.match(/^(\d+(?:[.,]\d+)?)\s*(k|mil|m|mi|milh(?:ão|ao|ões|oes))$/);
  if (m) {
    const base = Number(m[1].replace(",", "."));
    const mult = m[2] === "k" || m[2] === "mil" ? 1_000 : 1_000_000;
    const value = Math.round(base * mult);
    return Number.isFinite(value) && value <= MKT_LIMITS.metric ? value : false;
  }
  const digits = text.replace(/[.\s]/g, "");
  if (!/^\d+$/.test(digits)) return false;
  const value = Number(digits);
  return value <= MKT_LIMITS.metric ? value : false;
}

/** Decimal digitado em pt-BR ("4,5", "12%", "1.234,5"). */
export function parseDecimal(raw: unknown): number | null | false {
  const text = clean(raw).replace(/%$/, "").trim();
  if (!text) return null;
  const normalized = text.includes(",") ? text.replace(/\./g, "").replace(",", ".") : text;
  if (!/^\d+(\.\d+)?$/.test(normalized)) return false;
  const value = Number(normalized);
  return Number.isFinite(value) && value <= MKT_LIMITS.metric ? Math.round(value * 100) / 100 : false;
}

/** Tempo: "83", "1:23" ou "1:02:03" → segundos. */
export function parseDuration(raw: unknown): number | null | false {
  const text = clean(raw);
  if (!text) return null;
  if (/^\d+([.,]\d+)?$/.test(text)) return Math.round(Number(text.replace(",", ".")) * 10) / 10;
  const parts = text.split(":");
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d{1,2}$/.test(p) && !/^\d+$/.test(p))) return false;
  const nums = parts.map(Number);
  if (nums.slice(1).some((n) => n >= 60)) return false;
  return nums.reduce((acc, n) => acc * 60 + n, 0);
}

/** Valor de métrica extra para exibição. */
export function formatExtraValue(value: number | null | undefined, format: ExtraMetricFormat): string {
  if (value === null || value === undefined) return "—";
  if (format === "percentual") return `${value.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
  if (format === "tempo") {
    const total = Math.round(value);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
  }
  return value.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
}

/** Valor salvo → texto do campo (para editar). */
export function extraToInput(value: number | null | undefined, format: ExtraMetricFormat): string {
  if (value === null || value === undefined) return "";
  if (format === "tempo") return formatExtraValue(value, "tempo");
  return value.toLocaleString("pt-BR", { maximumFractionDigits: 2, useGrouping: false });
}

// ── Canal ────────────────────────────────────────────────────────────────────

export interface ChannelForm {
  name: string;
  network: string;
  kind: string;
  handle: string;
  url: string;
  color: string;
  follower_goal: string;
  extra_metrics: { id: string; label: string; format: string }[];
}

export const emptyChannelForm = (): ChannelForm => ({ name: "", network: "instagram", kind: "empresa", handle: "", url: "", color: "blue", follower_goal: "", extra_metrics: [] });

export const channelToForm = (c: MarketingChannel): ChannelForm => ({
  name: c.name,
  network: c.network,
  kind: c.kind,
  handle: c.handle ?? "",
  url: c.url ?? "",
  color: c.color,
  follower_goal: c.follower_goal === null ? "" : String(c.follower_goal),
  extra_metrics: c.extra_metrics.map((m) => ({ ...m })),
});

export function validateChannelForm(input: Partial<ChannelForm>): Result<ChannelData> {
  const errors: FieldErrors = {};
  const name = clean(input.name);
  if (!name) errors.name = "Dê um nome ao canal.";
  else if (name.length > MKT_LIMITS.channelName) errors.name = `Use até ${MKT_LIMITS.channelName} caracteres.`;
  if (!marketingNetworks.is(input.network)) errors.network = "Escolha a rede.";
  if (!marketingChannelKinds.is(input.kind)) errors.kind = "Escolha de quem é o perfil.";
  if (!stageColors.is(input.color)) errors.color = "Cor inválida.";
  const handle = clean(input.handle).replace(/^@+/, "");
  if (handle.length > MKT_LIMITS.handle) errors.handle = `Use até ${MKT_LIMITS.handle} caracteres.`;
  const url = normalizeUrl(input.url);
  if (url === false) errors.url = "Link inválido (use o endereço do perfil, ex.: instagram.com/tecfy).";
  const goal = parseCount(input.follower_goal);
  if (goal === false) errors.follower_goal = "Digite só números (ex.: 10.000).";
  const rawMetrics = Array.isArray(input.extra_metrics) ? input.extra_metrics : [];
  if (rawMetrics.length > MKT_LIMITS.extraMetrics) errors.extra_metrics = `No máximo ${MKT_LIMITS.extraMetrics} métricas extras.`;
  const extra: ExtraMetricDef[] = [];
  const seen = new Set<string>();
  rawMetrics.slice(0, MKT_LIMITS.extraMetrics).forEach((m, i) => {
    const label = clean(m?.label);
    if (!label) return;
    if (label.length > MKT_LIMITS.extraLabel) errors[`extra_${i}`] = `Use até ${MKT_LIMITS.extraLabel} caracteres.`;
    const key = label.toLowerCase();
    if (seen.has(key) || POST_METRICS.some((p) => p.label.toLowerCase() === key)) errors[`extra_${i}`] = "Essa métrica já existe.";
    seen.add(key);
    const id = isId(m?.id) && m.id.length <= 24 ? m.id : `m${i}_${Math.random().toString(36).slice(2, 8)}`;
    extra.push({ id, label, format: extraMetricFormats.is(m?.format) ? m.format : "numero" });
  });
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name,
      network: input.network as ChannelData["network"],
      kind: input.kind as ChannelData["kind"],
      handle: handle || null,
      url: url || null,
      color: input.color as ChannelData["color"],
      follower_goal: goal || null,
      extra_metrics: extra,
    },
  };
}

// ── Post ─────────────────────────────────────────────────────────────────────

export interface PostForm {
  title: string;
  status: string;
  content_type: string;
  pillar: string;
  hook: string;
  script: string;
  caption: string;
  cta: string;
  hashtags: string;
  planned_date: string;
  published_date: string;
  published_time: string;
  url: string;
  campaign_id: string;
  owner_uid: string;
}

export interface PostData {
  title: string;
  status: PostStatus;
  content_type: MarketingPost["content_type"];
  pillar: string | null;
  hook: string | null;
  script: string | null;
  caption: string | null;
  cta: string | null;
  hashtags: string | null;
  planned_date: string | null;
  /** ISO. Obrigatório quando publicado. */
  published_at: string | null;
  url: string | null;
  campaign_id: string | null;
  owner_uid: string | null;
}

export const emptyPostForm = (ownerUid = "", status: PostStatus = "ideia"): PostForm => ({
  title: "",
  status,
  content_type: "reels",
  pillar: "",
  hook: "",
  script: "",
  caption: "",
  cta: "",
  hashtags: "",
  planned_date: "",
  published_date: "",
  published_time: "",
  url: "",
  campaign_id: "",
  owner_uid: ownerUid,
});

export const postToForm = (p: MarketingPost): PostForm => ({
  title: p.title,
  status: p.status,
  content_type: p.content_type,
  pillar: p.pillar ?? "",
  hook: p.hook ?? "",
  script: p.script ?? "",
  caption: p.caption ?? "",
  cta: p.cta ?? "",
  hashtags: p.hashtags ?? "",
  planned_date: p.planned_date ?? "",
  published_date: p.published_at ? brDay(p.published_at) : "",
  published_time: p.published_at ? brTime(p.published_at) : "",
  url: p.url ?? "",
  campaign_id: p.campaign_id ?? "",
  owner_uid: p.owner_uid ?? "",
});

/** Data + hora de Brasília → ISO. */
export const brazilIso = (day: string, time: string) => new Date(`${day}T${time}:00-03:00`).toISOString();

export function validatePostForm(input: Partial<PostForm>, ownerUids: string[]): Result<PostData> {
  const errors: FieldErrors = {};
  const title = clean(input.title);
  if (!title) errors.title = "Dê um título ao post (só para você reconhecer).";
  else if (title.length > MKT_LIMITS.title) errors.title = `Use até ${MKT_LIMITS.title} caracteres.`;
  if (!postStatuses.is(input.status)) errors.status = "Escolha a situação.";
  if (!postContentTypes.is(input.content_type)) errors.content_type = "Escolha o tipo de conteúdo.";
  const text = (key: keyof PostForm, max: number, long = false) => {
    const value = long ? cleanLong(input[key]) : clean(input[key]);
    if (value.length > max) errors[key] = `Use até ${max.toLocaleString("pt-BR")} caracteres.`;
    return value || null;
  };
  const pillar = text("pillar", MKT_LIMITS.pillar);
  const hook = text("hook", MKT_LIMITS.hook, true);
  const script = text("script", MKT_LIMITS.script, true);
  const caption = text("caption", MKT_LIMITS.caption, true);
  const cta = text("cta", MKT_LIMITS.cta);
  const hashtags = text("hashtags", MKT_LIMITS.hashtags, true);
  const planned = str(input.planned_date);
  if (planned && !isValidDay(planned)) errors.planned_date = "Data inválida.";
  const pubDay = str(input.published_date);
  const pubTime = str(input.published_time) || "12:00";
  let publishedAt: string | null = null;
  if (pubDay) {
    if (!isValidDay(pubDay)) errors.published_date = "Data inválida.";
    else if (!TIME.test(pubTime)) errors.published_time = "Hora inválida.";
    else publishedAt = brazilIso(pubDay, pubTime);
  }
  if (input.status === "publicado" && !pubDay) errors.published_date = "Informe quando foi publicado (o alerta de análises conta 14 dias a partir daqui).";
  const url = normalizeUrl(input.url);
  if (url === false) errors.url = "Link inválido.";
  const campaign = str(input.campaign_id);
  if (campaign && !isId(campaign)) errors.campaign_id = "Campanha inválida.";
  const owner = str(input.owner_uid);
  if (owner && !ownerUids.includes(owner)) errors.owner_uid = "Responsável inválido.";
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      title,
      status: input.status as PostStatus,
      content_type: input.content_type as PostData["content_type"],
      pillar,
      hook,
      script,
      caption,
      cta,
      hashtags,
      planned_date: planned || null,
      published_at: publishedAt,
      url: url || null,
      campaign_id: campaign || null,
      owner_uid: owner || null,
    },
  };
}

// ── Análises ─────────────────────────────────────────────────────────────────

export interface MetricsForm {
  metrics: Record<string, string>;
  extra: Record<string, string>;
  insights: string;
}

export interface MetricsData {
  metrics: PostMetrics;
  extra: Record<string, number | null>;
  insights: string | null;
}

export const emptyMetrics = (): PostMetrics => Object.fromEntries(POST_METRICS.map((m) => [m.key, null])) as PostMetrics;

export function metricsToForm(post: Pick<MarketingPost, "metrics" | "extra_metrics" | "insights">, defs: ExtraMetricDef[]): MetricsForm {
  return {
    metrics: Object.fromEntries(POST_METRICS.map((m) => [m.key, post.metrics[m.key] === null ? "" : post.metrics[m.key]!.toLocaleString("pt-BR")])),
    extra: Object.fromEntries(defs.map((d) => [d.id, extraToInput(post.extra_metrics[d.id], d.format)])),
    insights: post.insights ?? "",
  };
}

export function validateMetricsForm(input: Partial<MetricsForm>, defs: ExtraMetricDef[]): Result<MetricsData> {
  const errors: FieldErrors = {};
  const metrics = emptyMetrics();
  const raw = (input.metrics && typeof input.metrics === "object" ? input.metrics : {}) as Record<string, unknown>;
  for (const m of POST_METRICS) {
    const value = parseCount(raw[m.key]);
    if (value === false) errors[`m_${m.key}`] = "Número inválido.";
    else metrics[m.key as PostMetricKey] = value;
  }
  const rawExtra = (input.extra && typeof input.extra === "object" ? input.extra : {}) as Record<string, unknown>;
  const extra: Record<string, number | null> = {};
  for (const d of defs) {
    const value = d.format === "tempo" ? parseDuration(rawExtra[d.id]) : parseDecimal(rawExtra[d.id]);
    if (value === false) errors[`x_${d.id}`] = d.format === "tempo" ? "Use segundos ou m:ss." : "Número inválido.";
    else extra[d.id] = value;
  }
  const insights = cleanLong(input.insights);
  if (insights.length > MKT_LIMITS.insights) errors.insights = `Use até ${MKT_LIMITS.insights.toLocaleString("pt-BR")} caracteres.`;
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { metrics, extra, insights: insights || null } };
}

/** Interações ÷ alcance (ou visualizações, sem alcance). null sem base. */
export function engagementRate(m: PostMetrics): number | null {
  const base = m.reach || m.views;
  if (!base) return null;
  const interactions = (m.likes ?? 0) + (m.comments ?? 0) + (m.shares ?? 0) + (m.saves ?? 0);
  if (m.likes === null && m.comments === null && m.shares === null && m.saves === null) return null;
  return interactions / base;
}

export const hasAnyMetric = (m: PostMetrics) => POST_METRICS.some((x) => m[x.key] !== null);

/** Situação da coleta de análises de um post. */
export type AnalysisState = "nao_publicado" | "aguardando" | "pendente" | "atrasada" | "coletada";

/** Dia (Brasília) em que as análises devem ser coletadas. */
export const analysisDueDay = (publishedAt: string) => addDays(brDay(publishedAt), ANALYSIS_DAYS);

export function analysisState(p: Pick<PostRow, "status" | "published_at" | "metrics_collected_at">, today: string): AnalysisState {
  if (p.status !== "publicado" || !p.published_at) return "nao_publicado";
  if (p.metrics_collected_at) return "coletada";
  const due = analysisDueDay(p.published_at);
  if (today < due) return "aguardando";
  return today >= addDays(due, ANALYSIS_LATE_AFTER) ? "atrasada" : "pendente";
}

// ── Seguidores ───────────────────────────────────────────────────────────────

export interface FollowerForm {
  date: string;
  followers: string;
  gained: string;
  lost: string;
}

export interface FollowerData {
  date: string;
  followers: number;
  gained: number | null;
  lost: number | null;
}

export function validateFollowerForm(input: Partial<FollowerForm>, today: string): Result<FollowerData> {
  const errors: FieldErrors = {};
  const date = str(input.date);
  if (!isValidDay(date)) errors.date = "Escolha a data.";
  else if (date > today) errors.date = "A data não pode ser no futuro.";
  const followers = parseCount(input.followers);
  if (followers === null) errors.followers = "Informe o total de seguidores.";
  else if (followers === false) errors.followers = "Digite só números (ex.: 12.345).";
  const gained = parseCount(input.gained);
  if (gained === false) errors.gained = "Número inválido.";
  const lost = parseCount(input.lost);
  if (lost === false) errors.lost = "Número inválido.";
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { date, followers: followers as number, gained: gained as number | null, lost: lost as number | null } };
}

// ── Meta de frequência, datas especiais, marcar postado ──────────────────────

/** Meta de frequência: posts por dia da semana (seg→dom, 0–5) + mix semanal por formato (0–21). */
export function validateSchedule(input: unknown): Result<ChannelSchedule | null> {
  const raw = (input && typeof input === "object" ? input : {}) as { weekdays?: unknown; mix?: unknown };
  const errors: FieldErrors = {};
  const weekdays = Array.isArray(raw.weekdays) ? raw.weekdays.map((n) => Number(n)) : [];
  if (weekdays.length !== 7 || weekdays.some((n) => !Number.isInteger(n) || n < 0 || n > 5)) errors.weekdays = "Use de 0 a 5 posts por dia.";
  const mix: ChannelSchedule["mix"] = {};
  const rawMix = (raw.mix && typeof raw.mix === "object" ? raw.mix : {}) as Record<string, unknown>;
  for (const [type, value] of Object.entries(rawMix)) {
    const n = Number(value);
    if (!postContentTypes.is(type) || !Number.isInteger(n) || n < 0 || n > 21) {
      errors.mix = "Meta de formato inválida (0 a 21 por semana).";
      continue;
    }
    if (n > 0) mix[type] = n;
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  const empty = weekdays.every((n) => n === 0) && !Object.keys(mix).length;
  return { ok: true, value: empty ? null : { weekdays, mix } };
}

export const SPECIAL_DATE_KINDS = [
  { value: "comemorativa", label: "Data comemorativa" },
  { value: "tema", label: "Tema / campanha do período" },
  { value: "lancamento", label: "Lançamento" },
] as const;

export interface SpecialDateForm {
  date: string;
  title: string;
  kind: string;
  notes: string;
}

export function validateSpecialDate(input: Partial<SpecialDateForm>): Result<Omit<SpecialDate, "id" | "builtin">> {
  const errors: FieldErrors = {};
  const date = str(input.date);
  if (!isValidDay(date)) errors.date = "Escolha a data.";
  const title = clean(input.title);
  if (!title) errors.title = "Dê um nome à data.";
  else if (title.length > 80) errors.title = "Use até 80 caracteres.";
  const kind = SPECIAL_DATE_KINDS.find((k) => k.value === input.kind)?.value;
  if (!kind) errors.kind = "Escolha o tipo.";
  const notes = cleanLong(input.notes);
  if (notes.length > 300) errors.notes = "Use até 300 caracteres.";
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { date, title, kind: kind!, notes: notes || null } };
}

export interface PublishForm {
  date: string;
  time: string;
  url: string;
}

/** "Marcar postado": data/hora (Brasília, não no futuro) + link opcional. */
export function validatePublishForm(input: Partial<PublishForm>, nowIso: string): Result<{ published_at: string; url: string | null }> {
  const errors: FieldErrors = {};
  const date = str(input.date);
  const time = str(input.time) || "12:00";
  if (!isValidDay(date)) errors.date = "Escolha a data.";
  else if (!TIME.test(time)) errors.time = "Hora inválida.";
  const url = normalizeUrl(input.url);
  if (url === false) errors.url = "Link inválido.";
  if (Object.keys(errors).length) return { ok: false, errors };
  const iso = brazilIso(date, time);
  if (iso > new Date(Date.parse(nowIso) + 5 * 60_000).toISOString()) return { ok: false, errors: { date: "Não dá para marcar como postado no futuro. Use a data planejada." } };
  return { ok: true, value: { published_at: iso, url: url || null } };
}
