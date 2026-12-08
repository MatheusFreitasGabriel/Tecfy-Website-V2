import "server-only";
import { randomUUID } from "node:crypto";
import { FieldValue, Timestamp, type DocumentSnapshot, type Firestore, type Transaction } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { brazilDateTime } from "./dealValidation";
import type { Actor } from "./leads";
import { NOTES_SUBCOLLECTION, systemNoteData } from "./notes";
import {
  campaignChannels,
  campaignExpenseCategories,
  campaignLinkKinds,
  campaignManualStatuses,
  campaignObjectives,
  stageColors,
  type CampaignManualStatus,
} from "./options";
import { CAMPAIGN_LIMITS, isValidDay, isValidSlug, slugify } from "./campaignValidation";
import { taskDocument } from "./tasks";
import {
  CAMPAIGN_SLUGS_COLLECTION,
  CAMPAIGNS_COLLECTION,
  LEADS_COLLECTION,
  TASKS_COLLECTION,
  type Campaign,
  type CampaignData,
  type CampaignExpense,
  type CampaignGoals,
  type CampaignLink,
} from "./types";

/**
 * Campanhas (Marketing → Campanhas). Cadastro + gastos + links no próprio documento (uma leitura
 * mostra tudo); linha do tempo em `campaigns/{id}/notes` com o que mudou em cada edição.
 * O código do link (`slug`) é único via `campaign_slugs/{slug}` (leitura direta na transação, sem
 * consulta). Códigos antigos nunca são liberados: links já divulgados continuam funcionando.
 * Nada é apagado depois de ter lead: arquiva. Exclusão só para campanha sem nenhum lead.
 */

export class CampaignNotFoundError extends Error {}
/** O código do link já é de outra campanha. */
export class SlugTakenError extends Error {}
/** Campanha com leads não pode ser excluída (arquive). */
export class CampaignInUseError extends Error {}
/** Lista de gastos/links cheia. */
export class CampaignLimitError extends Error {}
/** O checklist padrão já foi aplicado. */
export class ChecklistAppliedError extends Error {}

const MAX_ATTEMPTS = 10;
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const iso = (v: unknown): string | null => (v && typeof (v as Timestamp).toDate === "function" ? (v as Timestamp).toDate().toISOString() : null);
const day = (v: unknown): string | null => (typeof v === "string" && isValidDay(v) ? v : null);
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const money = (v: number | null) => (v === null ? "—" : brl.format(v));
const dateBr = (d: string | null) => (d ? d.split("-").reverse().join("/") : "—");

function goalsOf(raw: unknown): CampaignGoals {
  const g = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return { leads: num(g.leads), deals: num(g.deals), sales: num(g.sales), revenue: num(g.revenue) };
}

function expensesOf(raw: unknown): CampaignExpense[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((e) => {
    const d = (e ?? {}) as Record<string, unknown>;
    const amount = num(d.amount);
    const date = day(d.date);
    if (!str(d.id) || amount === null || !date) return [];
    return [{
      id: d.id as string,
      date,
      amount,
      category: campaignExpenseCategories.is(d.category) ? d.category : "outro",
      description: str(d.description) ?? "",
      created_by_name: str(d.created_by_name),
    }];
  });
}

function linksOf(raw: unknown): CampaignLink[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((e) => {
    const d = (e ?? {}) as Record<string, unknown>;
    if (!str(d.id) || !str(d.url)) return [];
    return [{ id: d.id as string, kind: campaignLinkKinds.is(d.kind) ? d.kind : "outro", label: str(d.label) ?? "Link", url: d.url as string, created_by_name: str(d.created_by_name) }];
  });
}

export function toCampaign(doc: DocumentSnapshot): Campaign {
  const d = doc.data() ?? {};
  return {
    id: doc.id,
    name: str(d.name) ?? "Campanha",
    slug: str(d.slug) ?? doc.id,
    channel: campaignChannels.is(d.channel) ? d.channel : "outro",
    objective: campaignObjectives.is(d.objective) ? d.objective : "leads",
    description: str(d.description),
    audience: str(d.audience),
    product_ids: Array.isArray(d.product_ids) ? d.product_ids.filter((p: unknown): p is string => typeof p === "string") : [],
    owner_uid: str(d.owner_uid),
    owner_name: str(d.owner_name),
    color: stageColors.is(d.color) ? d.color : "violet",
    start_date: day(d.start_date),
    end_date: day(d.end_date),
    budget: num(d.budget),
    goals: goalsOf(d.goals),
    utm_source: str(d.utm_source) ?? "site",
    utm_medium: str(d.utm_medium) ?? "other",
    landing_path: str(d.landing_path) ?? "/",
    manual_status: (campaignManualStatuses as readonly string[]).includes(d.manual_status) ? (d.manual_status as CampaignManualStatus) : null,
    archived: d.archived === true,
    expenses: expensesOf(d.expenses),
    links: linksOf(d.links),
    slug_aliases: Array.isArray(d.slug_aliases) ? d.slug_aliases.filter((s: unknown): s is string => typeof s === "string") : [],
    created_by_name: str(d.created_by_name),
    created_at: iso(d.created_at),
    updated_at: iso(d.updated_at),
  };
}

// ── Leitura ──────────────────────────────────────────────────────────────────

/** Todas as campanhas (inclusive arquivadas). São poucas: uma leitura só. */
export async function listCampaigns(): Promise<Campaign[]> {
  const snap = await getAdminDb().collection(CAMPAIGNS_COLLECTION).get();
  return snap.docs.map(toCampaign);
}

const slugRef = (db: Firestore, slug: string) => db.collection(CAMPAIGN_SLUGS_COLLECTION).doc(slug);

/**
 * Dentro de uma transação (LEITURA, antes das escritas): campanha do código do link, ou null.
 * Só leituras diretas (índice → campanha). Usado pelo formulário do site e pelo cadastro de lead.
 */
export async function readCampaignBySlug(tx: Transaction, db: Firestore, raw: string): Promise<{ id: string; name: string; channel: Campaign["channel"] } | null> {
  const slug = slugify(raw);
  if (!slug || !isValidSlug(slug)) return null;
  const index = await tx.get(slugRef(db, slug));
  const id = str(index.get("campaign_id"));
  if (!index.exists || !id) return null;
  const campaign = await tx.get(db.collection(CAMPAIGNS_COLLECTION).doc(id));
  if (!campaign.exists) return null;
  return { id, name: str(campaign.get("name")) ?? "Campanha", channel: campaignChannels.is(campaign.get("channel")) ? campaign.get("channel") : "outro" };
}

/** Fora de transação: id da campanha pelo código ou nome (importação de planilha, IA). */
export async function findCampaignIdByText(text: string): Promise<string | null> {
  const slug = slugify(text);
  if (!slug || !isValidSlug(slug)) return null;
  const index = await slugRef(getAdminDb(), slug).get();
  return index.exists ? str(index.get("campaign_id")) : null;
}

// ── Histórico ────────────────────────────────────────────────────────────────

const note = (tx: Transaction, campaignId: string, text: string, actor: Actor) =>
  tx.create(getAdminDb().collection(CAMPAIGNS_COLLECTION).doc(campaignId).collection(NOTES_SUBCOLLECTION).doc(), systemNoteData(text, actor));

/** "Campo: antes → depois" do que mudou na edição. */
export function describeCampaignChanges(before: Campaign, after: CampaignData): string[] {
  const out: string[] = [];
  const push = (label: string, a: string, b: string) => a !== b && out.push(`${label}: ${a} → ${b}`);
  const goal = (v: number | null) => (v === null ? "—" : String(v));
  push("Nome", before.name, after.name);
  push("Código do link", before.slug, after.slug);
  push("Canal", campaignChannels.label(before.channel), campaignChannels.label(after.channel));
  push("Objetivo", campaignObjectives.label(before.objective), campaignObjectives.label(after.objective));
  if ((before.description ?? "") !== (after.description ?? "")) out.push("Descrição alterada");
  if ((before.audience ?? "") !== (after.audience ?? "")) out.push("Público-alvo alterado");
  if (before.product_ids.join() !== after.product_ids.join()) out.push(`Produtos em foco: ${before.product_ids.length} → ${after.product_ids.length}`);
  push("Responsável", before.owner_name ?? "—", after.owner_name ?? "—");
  push("Cor", stageColors.label(before.color), stageColors.label(after.color));
  push("Início", dateBr(before.start_date), dateBr(after.start_date));
  push("Fim", dateBr(before.end_date), dateBr(after.end_date));
  push("Orçamento", money(before.budget), money(after.budget));
  push("Meta de leads", goal(before.goals.leads), goal(after.goals.leads));
  push("Meta de negociações", goal(before.goals.deals), goal(after.goals.deals));
  push("Meta de vendas", goal(before.goals.sales), goal(after.goals.sales));
  push("Meta de valor contratado", money(before.goals.revenue), money(after.goals.revenue));
  push("utm_source", before.utm_source, after.utm_source);
  push("utm_medium", before.utm_medium, after.utm_medium);
  push("Página de destino", before.landing_path, after.landing_path);
  return out;
}

// ── Escrita ──────────────────────────────────────────────────────────────────

/** Cria a campanha (em "Planejamento"). Idempotente pelo `requestId`. */
export async function createCampaign(data: CampaignData, actor: Actor, requestId: string): Promise<{ id: string; created: boolean }> {
  const db = getAdminDb();
  const ref = db.collection(CAMPAIGNS_COLLECTION).doc(`c_${requestId}`);
  return db.runTransaction(async (tx) => {
    const [existing, slug] = await tx.getAll(ref, slugRef(db, data.slug));
    if (existing.exists) return { id: ref.id, created: false };
    if (slug.exists) throw new SlugTakenError();
    const now = FieldValue.serverTimestamp();
    tx.create(ref, {
      ...data,
      manual_status: "planejamento",
      archived: false,
      expenses: [],
      links: [],
      slug_aliases: [],
      created_by_uid: actor.uid,
      created_by_name: actor.name,
      created_at: now,
      updated_by_name: actor.name,
      updated_at: now,
    });
    tx.create(slugRef(db, data.slug), { campaign_id: ref.id, created_at: now });
    note(tx, ref.id, `Campanha criada (${campaignChannels.label(data.channel)} · código ${data.slug}).`, actor);
    return { id: ref.id, created: true };
  }, { maxAttempts: MAX_ATTEMPTS });
}

/** Edita o cadastro. Trocar o código mantém o antigo funcionando (vira apelido). */
export async function updateCampaign(id: string, data: CampaignData, actor: Actor): Promise<{ changed: boolean }> {
  const db = getAdminDb();
  const ref = db.collection(CAMPAIGNS_COLLECTION).doc(id);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new CampaignNotFoundError();
    const before = toCampaign(snap);
    const slugChanged = before.slug !== data.slug;
    const slugSnap = slugChanged ? await tx.get(slugRef(db, data.slug)) : null;
    if (slugSnap?.exists && slugSnap.get("campaign_id") !== id) throw new SlugTakenError();
    const changes = describeCampaignChanges(before, data);
    if (!changes.length) return { changed: false };
    const update: Record<string, unknown> = { ...data, updated_by_name: actor.name, updated_at: FieldValue.serverTimestamp() };
    if (slugChanged) {
      if (!slugSnap?.exists) tx.create(slugRef(db, data.slug), { campaign_id: id, created_at: FieldValue.serverTimestamp() });
      update.slug_aliases = [...new Set([...before.slug_aliases, before.slug])].filter((s) => s !== data.slug);
    }
    tx.update(ref, update);
    note(tx, id, `Campanha alterada: ${changes.join(" · ")}${slugChanged ? `\nO link antigo (${before.slug}) continua registrando leads.` : ""}`, actor);
    return { changed: true };
  }, { maxAttempts: MAX_ATTEMPTS });
}

export type CampaignStatusAction = "release" | "plan" | "pause" | "resume" | "cancel" | "archive" | "unarchive";
export const CAMPAIGN_STATUS_ACTIONS: readonly CampaignStatusAction[] = ["release", "plan", "pause", "resume", "cancel", "archive", "unarchive"];

const STATUS_TEXT: Record<CampaignStatusAction, string> = {
  release: "Campanha liberada: segue as datas (agendada → ativa → encerrada).",
  plan: "Campanha voltou para Planejamento.",
  pause: "Campanha pausada.",
  resume: "Campanha retomada.",
  cancel: "Campanha cancelada.",
  archive: "Campanha arquivada (fora da lista do dia a dia).",
  unarchive: "Campanha desarquivada.",
};

/** Muda a situação manual / arquiva. Sem mudança → não grava. */
export async function setCampaignStatus(id: string, action: CampaignStatusAction, actor: Actor): Promise<{ changed: boolean }> {
  const db = getAdminDb();
  const ref = db.collection(CAMPAIGNS_COLLECTION).doc(id);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new CampaignNotFoundError();
    const c = toCampaign(snap);
    const patch: Record<string, unknown> =
      action === "archive" || action === "unarchive"
        ? { archived: action === "archive" }
        : { manual_status: action === "plan" ? "planejamento" : action === "pause" ? "pausada" : action === "cancel" ? "cancelada" : null };
    const same = "archived" in patch ? patch.archived === c.archived : patch.manual_status === c.manual_status;
    if (same) return { changed: false };
    tx.update(ref, { ...patch, updated_by_name: actor.name, updated_at: FieldValue.serverTimestamp() });
    note(tx, id, STATUS_TEXT[action], actor);
    return { changed: true };
  }, { maxAttempts: MAX_ATTEMPTS });
}

/** Lança um gasto. */
export async function addExpense(id: string, expense: Omit<CampaignExpense, "id" | "created_by_name">, actor: Actor): Promise<CampaignExpense> {
  const db = getAdminDb();
  const ref = db.collection(CAMPAIGNS_COLLECTION).doc(id);
  const row: CampaignExpense = { ...expense, id: randomUUID().slice(0, 12), created_by_name: actor.name };
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new CampaignNotFoundError();
    const list = toCampaign(snap).expenses;
    if (list.length >= CAMPAIGN_LIMITS.expenses) throw new CampaignLimitError();
    tx.update(ref, { expenses: [...list, row], updated_at: FieldValue.serverTimestamp() });
    const label = [campaignExpenseCategories.label(expense.category), expense.description].filter(Boolean).join(" — ");
    note(tx, id, `Gasto lançado: ${brl.format(expense.amount)} em ${dateBr(expense.date)} (${label}).`, actor);
  }, { maxAttempts: MAX_ATTEMPTS });
  return row;
}

export async function removeExpense(id: string, expenseId: string, actor: Actor): Promise<{ changed: boolean }> {
  const db = getAdminDb();
  const ref = db.collection(CAMPAIGNS_COLLECTION).doc(id);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new CampaignNotFoundError();
    const list = toCampaign(snap).expenses;
    const target = list.find((e) => e.id === expenseId);
    if (!target) return { changed: false };
    tx.update(ref, { expenses: list.filter((e) => e.id !== expenseId), updated_at: FieldValue.serverTimestamp() });
    note(tx, id, `Gasto removido: ${brl.format(target.amount)} de ${dateBr(target.date)} (${campaignExpenseCategories.label(target.category)}${target.description ? ` — ${target.description}` : ""}).`, actor);
    return { changed: true };
  }, { maxAttempts: MAX_ATTEMPTS });
}

/** Adiciona um link (criativo, anúncio, briefing, relatório). */
export async function addLink(id: string, link: Omit<CampaignLink, "id" | "created_by_name">, actor: Actor): Promise<CampaignLink> {
  const db = getAdminDb();
  const ref = db.collection(CAMPAIGNS_COLLECTION).doc(id);
  const row: CampaignLink = { ...link, id: randomUUID().slice(0, 12), created_by_name: actor.name };
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new CampaignNotFoundError();
    const list = toCampaign(snap).links;
    if (list.length >= CAMPAIGN_LIMITS.links) throw new CampaignLimitError();
    tx.update(ref, { links: [...list, row], updated_at: FieldValue.serverTimestamp() });
    note(tx, id, `${campaignLinkKinds.label(link.kind)} adicionado: ${link.label}.`, actor);
  }, { maxAttempts: MAX_ATTEMPTS });
  return row;
}

export async function removeLink(id: string, linkId: string, actor: Actor): Promise<{ changed: boolean }> {
  const db = getAdminDb();
  const ref = db.collection(CAMPAIGNS_COLLECTION).doc(id);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new CampaignNotFoundError();
    const list = toCampaign(snap).links;
    const target = list.find((l) => l.id === linkId);
    if (!target) return { changed: false };
    tx.update(ref, { links: list.filter((l) => l.id !== linkId), updated_at: FieldValue.serverTimestamp() });
    note(tx, id, `${campaignLinkKinds.label(target.kind)} removido: ${target.label}.`, actor);
    return { changed: true };
  }, { maxAttempts: MAX_ATTEMPTS });
}

// ── Checklist padrão ─────────────────────────────────────────────────────────

/** Passos do planejamento, em dias a partir do início (ou do fim, quando `fromEnd`). */
const CHECKLIST: { title: string; type: string; offset: number; fromEnd?: boolean }[] = [
  { title: "Briefing: objetivo, público-alvo e oferta definidos", type: "reuniao", offset: -14 },
  { title: "Criativos produzidos (artes, vídeos e textos)", type: "outro", offset: -7 },
  { title: "Revisão e aprovação dos criativos", type: "reuniao", offset: -4 },
  { title: "Anúncios configurados com o link rastreável da campanha", type: "outro", offset: -2 },
  { title: "Lançamento da campanha", type: "outro", offset: 0 },
  { title: "Acompanhar os números (leads, custo por lead) e ajustar", type: "follow_up", offset: 7 },
  { title: "Relatório final e aprendizados", type: "reuniao", offset: 2, fromEnd: true },
];

const addDaysIso = (base: string, days: number) => {
  const t = new Date(`${base}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
};

/**
 * Cria as tarefas do checklist padrão ligadas à campanha, datadas a partir do início (ou de hoje,
 * sem data). Datas que já passaram viram hoje. Uma vez por campanha (clique duplo não duplica).
 */
export async function applyChecklist(id: string, assignee: Actor, actor: Actor, today: string): Promise<number> {
  const db = getAdminDb();
  const ref = db.collection(CAMPAIGNS_COLLECTION).doc(id);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new CampaignNotFoundError();
    if (snap.get("checklist_applied_at")) throw new ChecklistAppliedError();
    const c = toCampaign(snap);
    const start = c.start_date ?? today;
    const end = c.end_date ?? addDaysIso(start, 30);
    const parent = { type: "campaign" as const, id, label: c.name };
    for (const step of CHECKLIST) {
      const due = addDaysIso(step.fromEnd ? end : start, step.offset);
      tx.create(
        db.collection(TASKS_COLLECTION).doc(),
        taskDocument({ deal_id: null, parent, title: step.title, type: step.type, due_at: brazilDateTime(due < today ? today : due, "09:00"), assignee_uid: assignee.uid, notes: null }, parent, assignee, actor),
      );
    }
    tx.update(ref, { checklist_applied_at: FieldValue.serverTimestamp(), updated_at: FieldValue.serverTimestamp() });
    note(tx, id, `Checklist padrão aplicado: ${CHECKLIST.length} tarefas para ${assignee.name}.`, actor);
    return CHECKLIST.length;
  }, { maxAttempts: MAX_ATTEMPTS });
}

/** Exclui uma campanha SEM leads (cadastro errado) e libera os códigos dela. Com leads → CampaignInUseError. */
export async function deleteCampaign(id: string): Promise<void> {
  const db = getAdminDb();
  const ref = db.collection(CAMPAIGNS_COLLECTION).doc(id);
  const [snap, used] = await Promise.all([ref.get(), db.collection(LEADS_COLLECTION).where("campaign_id", "==", id).limit(1).get()]);
  if (!snap.exists) throw new CampaignNotFoundError();
  if (!used.empty) throw new CampaignInUseError();
  const c = toCampaign(snap);
  await db.runTransaction(async (tx) => {
    const slugs = await tx.getAll(...[c.slug, ...c.slug_aliases].map((s) => slugRef(db, s)));
    if (!(await tx.get(ref)).exists) return;
    for (const s of slugs) if (s.exists && s.get("campaign_id") === id) tx.delete(s.ref);
    tx.delete(ref);
  });
  const notes = await ref.collection(NOTES_SUBCOLLECTION).limit(450).get();
  if (!notes.empty) {
    const batch = db.batch();
    notes.docs.forEach((n) => batch.delete(n.ref));
    await batch.commit();
  }
}
