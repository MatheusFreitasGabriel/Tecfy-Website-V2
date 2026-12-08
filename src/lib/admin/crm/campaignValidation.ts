/**
 * Campanhas (Marketing): validação do cadastro, gastos e links, situação pelas datas e o link
 * rastreável. Módulo PURO (cliente e servidor): o modal mostra os erros e as rotas revalidam.
 */
import {
  CHANNEL_UTM,
  campaignChannels,
  campaignExpenseCategories,
  campaignLinkKinds,
  campaignObjectives,
  stageColors,
  type CampaignChannel,
  type CampaignStatus,
} from "./options";
import type { Campaign, CampaignData, CampaignExpense, CampaignLink } from "./types";
import { parseCurrencyToCents, type FieldErrors, type Result } from "./validation";

/** Endereço público do site (os links das campanhas apontam para cá). */
export const SITE_URL = "https://www.tecfy.dev";

/** Páginas de destino do link (o rastreio funciona em qualquer página do site). */
export const CAMPAIGN_LANDINGS = [
  { value: "/", label: "Página inicial" },
  { value: "/contato", label: "Contato (formulário)" },
] as const;

export const CAMPAIGN_LIMITS = {
  name: 80,
  slug: 60,
  description: 1000,
  audience: 400,
  products: 10,
  utm: 40,
  maxCents: 100_000_000_000,
  goal: 1_000_000,
  expenses: 300,
  expenseText: 120,
  links: 40,
  linkLabel: 80,
  url: 500,
} as const;
export const CAMPAIGN_MAX_BYTES = 16 * 1024;

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const clean = (v: unknown): string =>
  str(v)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[ \t]+/g, " ")
    .trim();
const isId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);

/** "AAAA-MM-DD" que existe no calendário. */
export function isValidDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return y >= 2000 && y <= 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** Texto → código do link: "Black Friday 2026!" → "black-friday-2026". */
export function slugify(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, CAMPAIGN_LIMITS.slug)
    .replace(/-+$/g, "");
}

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;
export const isValidSlug = (v: string) => SLUG.test(v);

/** Valor de UTM (source/medium): minúsculas, números, hífen e sublinhado. */
const UTM_VALUE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const utmValue = (v: unknown) =>
  str(v)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "_");

// ── Situação ─────────────────────────────────────────────────────────────────

/** Situação da campanha hoje (`today` = "AAAA-MM-DD" em Brasília). */
export function campaignStatus(c: Pick<Campaign, "manual_status" | "start_date" | "end_date">, today: string): CampaignStatus {
  if (c.manual_status) return c.manual_status;
  if (c.end_date && today > c.end_date) return "encerrada";
  if (c.start_date && today < c.start_date) return "agendada";
  if (!c.start_date) return "planejamento";
  return "ativa";
}

/** Dias do período (inclusive). null = sem datas. */
export function campaignDays(c: Pick<Campaign, "start_date" | "end_date">): number | null {
  if (!c.start_date || !c.end_date) return null;
  return Math.round((Date.parse(`${c.end_date}T12:00:00Z`) - Date.parse(`${c.start_date}T12:00:00Z`)) / 86_400_000) + 1;
}

// ── Link rastreável ──────────────────────────────────────────────────────────

/** Link da campanha com as UTMs. `content` diferencia criativos/posts (opcional). */
export function trackingUrl(c: Pick<CampaignData, "slug" | "utm_source" | "utm_medium" | "landing_path">, content?: string): string {
  const url = new URL(c.landing_path || "/", SITE_URL);
  url.searchParams.set("utm_source", c.utm_source);
  url.searchParams.set("utm_medium", c.utm_medium);
  url.searchParams.set("utm_campaign", c.slug);
  const tag = content ? slugify(content) : "";
  if (tag) url.searchParams.set("utm_content", tag);
  return url.toString();
}

// ── Formulário ───────────────────────────────────────────────────────────────

export interface CampaignForm {
  name: string;
  slug: string;
  channel: string;
  objective: string;
  description: string;
  audience: string;
  product_ids: string[];
  owner_uid: string;
  color: string;
  start_date: string;
  end_date: string;
  /** "R$ 1.500,00". */
  budget: string;
  goal_leads: string;
  goal_deals: string;
  goal_sales: string;
  goal_revenue: string;
  utm_source: string;
  utm_medium: string;
  landing_path: string;
}

export const emptyCampaignForm = (owner_uid = ""): CampaignForm => ({
  name: "",
  slug: "",
  channel: "meta_ads",
  objective: "leads",
  description: "",
  audience: "",
  product_ids: [],
  owner_uid,
  color: "blue",
  start_date: "",
  end_date: "",
  budget: "",
  goal_leads: "",
  goal_deals: "",
  goal_sales: "",
  goal_revenue: "",
  utm_source: CHANNEL_UTM.meta_ads.source,
  utm_medium: CHANNEL_UTM.meta_ads.medium,
  landing_path: "/",
});

const centsToInput = (reais: number | null) =>
  reais === null ? "" : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(reais);

/** Campanha salva → formulário de edição. */
export function campaignToForm(c: Campaign): CampaignForm {
  const n = (v: number | null) => (v === null ? "" : String(v));
  return {
    name: c.name,
    slug: c.slug,
    channel: c.channel,
    objective: c.objective,
    description: c.description ?? "",
    audience: c.audience ?? "",
    product_ids: c.product_ids,
    owner_uid: c.owner_uid ?? "",
    color: c.color,
    start_date: c.start_date ?? "",
    end_date: c.end_date ?? "",
    budget: centsToInput(c.budget),
    goal_leads: n(c.goals.leads),
    goal_deals: n(c.goals.deals),
    goal_sales: n(c.goals.sales),
    goal_revenue: centsToInput(c.goals.revenue),
    utm_source: c.utm_source,
    utm_medium: c.utm_medium,
    landing_path: c.landing_path,
  };
}

/** UTM sugerida quando o canal muda (só troca se o usuário não tinha mudado a anterior). */
export function utmForChannel(channel: string): { source: string; medium: string } {
  return campaignChannels.is(channel) ? CHANNEL_UTM[channel as CampaignChannel] : CHANNEL_UTM.outro;
}

/** Valida o cadastro. `owner_name` é resolvido pela rota (usuário do painel). */
export function validateCampaignForm(input: Partial<CampaignForm>, ownerUids: string[]): Result<Omit<CampaignData, "owner_name">> {
  const errors: FieldErrors = {};

  const name = clean(input.name);
  if (!name) errors.name = "Dê um nome à campanha.";
  else if (name.length > CAMPAIGN_LIMITS.name) errors.name = `Use até ${CAMPAIGN_LIMITS.name} caracteres.`;

  const slug = str(input.slug).trim() ? slugify(str(input.slug)) : slugify(name);
  if (!slug || !isValidSlug(slug)) errors.slug = "Use letras, números e hífen (ex.: black-friday-2026).";

  if (!campaignChannels.is(input.channel)) errors.channel = "Escolha o canal.";
  if (!campaignObjectives.is(input.objective)) errors.objective = "Escolha o objetivo.";

  const description = str(input.description).trim();
  if (description.length > CAMPAIGN_LIMITS.description) errors.description = `Use até ${CAMPAIGN_LIMITS.description} caracteres.`;
  const audience = str(input.audience).trim();
  if (audience.length > CAMPAIGN_LIMITS.audience) errors.audience = `Use até ${CAMPAIGN_LIMITS.audience} caracteres.`;

  const products = [...new Set(Array.isArray(input.product_ids) ? input.product_ids : [])];
  if (!products.every(isId)) errors.product_ids = "Produto inválido.";
  else if (products.length > CAMPAIGN_LIMITS.products) errors.product_ids = `Escolha até ${CAMPAIGN_LIMITS.products} produtos.`;

  const owner = str(input.owner_uid);
  if (owner && !ownerUids.includes(owner)) errors.owner_uid = "Responsável inválido.";

  if (!stageColors.is(input.color)) errors.color = "Cor inválida.";

  const start = str(input.start_date);
  const end = str(input.end_date);
  if (start && !isValidDay(start)) errors.start_date = "Data inválida.";
  if (end && !isValidDay(end)) errors.end_date = "Data inválida.";
  else if (end && !start) errors.end_date = "Informe o início antes do fim.";
  else if (end && start && end < start) errors.end_date = "O fim precisa ser depois do início.";

  const money = (field: "budget" | "goal_revenue"): number | null => {
    const cents = parseCurrencyToCents(str(input[field]));
    if (!cents) return null;
    if (cents > CAMPAIGN_LIMITS.maxCents) errors[field] = "Valor alto demais.";
    return cents / 100;
  };
  const count = (field: "goal_leads" | "goal_deals" | "goal_sales"): number | null => {
    const raw = str(input[field]).replace(/\D/g, "");
    if (!raw) return null;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > CAMPAIGN_LIMITS.goal) errors[field] = "Número inválido.";
    return n;
  };
  const budget = money("budget");
  const goals = { leads: count("goal_leads"), deals: count("goal_deals"), sales: count("goal_sales"), revenue: money("goal_revenue") };

  const source = utmValue(input.utm_source);
  const medium = utmValue(input.utm_medium);
  if (!UTM_VALUE.test(source)) errors.utm_source = "Use letras, números, hífen ou _.";
  if (!UTM_VALUE.test(medium)) errors.utm_medium = "Use letras, números, hífen ou _.";

  const landing = CAMPAIGN_LANDINGS.some((l) => l.value === input.landing_path) ? (input.landing_path as string) : "/";

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name,
      slug,
      channel: input.channel as CampaignData["channel"],
      objective: input.objective as CampaignData["objective"],
      description: description || null,
      audience: audience || null,
      product_ids: products,
      owner_uid: owner || null,
      color: input.color as CampaignData["color"],
      start_date: start || null,
      end_date: end || null,
      budget,
      goals,
      utm_source: source,
      utm_medium: medium,
      landing_path: landing,
    },
  };
}

// ── Gastos e links ───────────────────────────────────────────────────────────

export interface ExpenseForm {
  date: string;
  /** "R$ 350,00". */
  amount: string;
  category: string;
  description: string;
}

export function validateExpense(input: Partial<ExpenseForm>): Result<Omit<CampaignExpense, "id" | "created_by_name">> {
  const errors: FieldErrors = {};
  const date = str(input.date);
  if (!isValidDay(date)) errors.date = "Informe a data.";
  const cents = parseCurrencyToCents(str(input.amount));
  if (!cents) errors.amount = "Informe o valor.";
  else if (cents > CAMPAIGN_LIMITS.maxCents) errors.amount = "Valor alto demais.";
  if (!campaignExpenseCategories.is(input.category)) errors.category = "Escolha a categoria.";
  const description = clean(input.description);
  if (description.length > CAMPAIGN_LIMITS.expenseText) errors.description = `Use até ${CAMPAIGN_LIMITS.expenseText} caracteres.`;
  if (Object.keys(errors).length || !cents) return { ok: false, errors };
  return { ok: true, value: { date, amount: cents / 100, category: input.category as CampaignExpense["category"], description } };
}

export interface LinkForm {
  kind: string;
  label: string;
  url: string;
}

export function validateLink(input: Partial<LinkForm>): Result<Omit<CampaignLink, "id" | "created_by_name">> {
  const errors: FieldErrors = {};
  if (!campaignLinkKinds.is(input.kind)) errors.kind = "Escolha o tipo.";
  const label = clean(input.label);
  if (!label) errors.label = "Dê um nome (ex.: Vídeo 15s – versão A).";
  else if (label.length > CAMPAIGN_LIMITS.linkLabel) errors.label = `Use até ${CAMPAIGN_LIMITS.linkLabel} caracteres.`;
  let url = clean(input.url);
  if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
  try {
    const parsed = new URL(url);
    if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || !parsed.hostname.includes(".") || url.length > CAMPAIGN_LIMITS.url) throw new Error();
  } catch {
    errors.url = "Link inválido.";
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { kind: input.kind as CampaignLink["kind"], label, url } };
}

// ── UTM recebida pelo site ───────────────────────────────────────────────────

export interface UtmData {
  source: string | null;
  medium: string | null;
  campaign: string | null;
  content: string | null;
  term: string | null;
}

/** UTMs enviadas pelo formulário do site (dados do visitante: tudo opcional, limpo e curto). */
export function parseUtm(raw: unknown): UtmData | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const field = (v: unknown) => {
    const s = clean(v).slice(0, 100);
    return s ? s : null;
  };
  const utm: UtmData = { source: field(r.source), medium: field(r.medium), campaign: field(r.campaign), content: field(r.content), term: field(r.term) };
  return Object.values(utm).some(Boolean) ? utm : null;
}
