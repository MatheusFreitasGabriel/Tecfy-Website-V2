import "server-only";
import { createHash } from "node:crypto";
import { FieldValue, Timestamp, type DocumentData } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { CRM_TAGS, invalidateCrm } from "@/lib/admin/crm/cache";
import { createCompany } from "@/lib/admin/crm/companies";
import { createContact } from "@/lib/admin/crm/contacts";
import { logDealActivity, sendDealEmail } from "@/lib/admin/crm/dealDetail";
import { bulkUpdateDeals, createDeal } from "@/lib/admin/crm/deals";
import type { BulkDealAction, DealCoreData, TaskData } from "@/lib/admin/crm/dealValidation";
import { sendLeadEmail } from "@/lib/admin/crm/email";
import { assignOwner, convertLeads, createManualLead, linkLeadRelations, updateLeads, type Actor } from "@/lib/admin/crm/leads";
import { addNote, type NotesParent } from "@/lib/admin/crm/notes";
import { bulkTasks, createTask } from "@/lib/admin/crm/tasks";
import { createTemplate } from "@/lib/admin/crm/templatesStore";
import type { CompanyData, ContactData, LeadData } from "@/lib/admin/crm/types";
import type { ParsedCreateLead, ParsedLinkLead, SendEmailForm, TemplateData } from "@/lib/admin/crm/validation";
import type { ActionKind, ActionStatus, ActionView } from "./chatTypes";
import { addMemory } from "./memories";
import { aiUserRef } from "./settings";

/**
 * Propostas de gravação feitas pela IA (ai_users/{uid}/actions/{id}).
 *
 * A IA NUNCA grava direto: a ferramenta valida os dados com os mesmos validadores das telas e cria uma
 * proposta `pending`. Só a rota `api/ai/actions/[id]`, chamada pelo botão Confirmar do usuário, executa —
 * com o usuário como autor (mesmas notas de sistema/histórico da tela). `pending → executing` é uma
 * transação: clique duplo ou duas abas não executam duas vezes. Leads/negociações usam id determinístico.
 * O resultado volta para a IA no começo da próxima mensagem do usuário (`takeActionReports`).
 * `whatsapp` é só exibição (mensagem pronta + link); nasce `ready` e não executa nada.
 */

export const ACTION_TTL_MS = 30 * 60_000;
export const MAX_ACTION_ITEMS = 25;

export interface LeadActionItem {
  parsed: ParsedCreateLead;
  owner: Actor;
  label: string;
}

export interface TaskActionItem {
  /** `due_at` em ISO (Date não volta do JSON). */
  data: Omit<TaskData, "due_at"> & { due_at: string };
  assignee: Actor;
  label: string;
}

export type ActionPayload =
  | { kind: "leads"; items: LeadActionItem[] }
  | { kind: "tasks"; items: TaskActionItem[] }
  | { kind: "lead_update"; ids: string[]; patch: Partial<Pick<LeadData, "qualification" | "stage" | "status">>; owner: Actor | null; note: string }
  | { kind: "lead_convert"; ids: string[] }
  | { kind: "notes"; items: { parent: NotesParent | "deals"; id: string; text: string; label: string }[] }
  | { kind: "task_update"; op: "complete" | "reopen" | "shift" | "move_to"; ids: string[]; days?: number; date?: string }
  | { kind: "deal_update"; groups: BulkDealAction[]; owner: Actor | null }
  | { kind: "deals"; items: { request_id: string; deal: DealCoreData; contact_id: string | null; company_id: string | null; owner: Actor; label: string }[] }
  | { kind: "contacts"; items: { data: ContactData & { company_choice: string }; label: string }[] }
  | { kind: "companies"; items: { data: CompanyData; label: string }[] }
  | { kind: "link"; lead_id: string; input: ParsedLinkLead }
  | { kind: "template"; data: TemplateData }
  | { kind: "email"; target: "lead" | "deal"; id: string; form: SendEmailForm }
  | { kind: "whatsapp" }
  | { kind: "memory"; text: string };

export type ActionPreview = Pick<ActionView, "title" | "columns" | "rows" | "warnings"> & { message?: ActionView["message"] };

export class ActionNotFoundError extends Error {}

const actions = (uid: string) => aiUserRef(uid).collection("actions");
const millis = (value: unknown) => (value instanceof Timestamp ? value.toMillis() : 0);
const EXPIRED = "Proposta expirada (30 min). Peça de novo à IA.";

function toView(id: string, d: DocumentData, now = Date.now()): ActionView {
  const preview = JSON.parse(String(d.preview)) as ActionPreview;
  let status = d.status as ActionStatus;
  if (status === "pending" && millis(d.expires_at) < now) status = "expired";
  return {
    id,
    kind: d.kind as ActionKind,
    title: preview.title,
    columns: preview.columns,
    rows: preview.rows,
    warnings: preview.warnings,
    message: preview.message ?? null,
    status,
    result: typeof d.result === "string" ? d.result : status === "expired" ? EXPIRED : null,
    links: Array.isArray(d.links) ? (d.links as ActionView["links"]) : [],
  };
}

export async function createAction(uid: string, ctx: { conversationId: string; toolUseId: string }, payload: ActionPayload, preview: ActionPreview): Promise<ActionView> {
  const ref = actions(uid).doc();
  const now = Date.now();
  const displayOnly = payload.kind === "whatsapp";
  const data = {
    conversation_id: ctx.conversationId,
    tool_use_id: ctx.toolUseId,
    kind: payload.kind,
    payload: JSON.stringify(payload),
    preview: JSON.stringify(preview),
    status: displayOnly ? "ready" : "pending",
    result: null,
    links: [],
    reported: displayOnly,
    created_at: FieldValue.serverTimestamp(),
    expires_at: Timestamp.fromMillis(now + ACTION_TTL_MS),
  };
  await ref.set(data);
  return toView(ref.id, { ...data, expires_at: Timestamp.fromMillis(now + ACTION_TTL_MS) }, now);
}

/** Estado atual das propostas (a tela mostra o cartão já confirmado/cancelado ao reabrir a conversa). */
export async function getActionViews(uid: string, ids: string[]): Promise<Map<string, ActionView>> {
  const unique = [...new Set(ids)].filter((id) => /^[A-Za-z0-9_-]{1,128}$/.test(id));
  if (!unique.length) return new Map();
  const snaps = await getAdminDb().getAll(...unique.map((id) => actions(uid).doc(id)));
  return new Map(snaps.filter((s) => s.exists).map((s) => [s.id, toView(s.id, s.data()!)]));
}

/** UUID estável a partir da proposta + linha: confirmar de novo nunca duplica. */
function stableUuid(seed: string): string {
  const h = createHash("sha256").update(seed).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

interface Execution {
  status: ActionStatus;
  result: string;
  links: ActionView["links"];
  /** Detalhes para a IA (ids criados, erros). */
  report: string;
}

interface ExecContext {
  uid: string;
  actionId: string;
  actor: Actor;
  replyTo: string | null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Roda item a item; falha de um não impede os outros. */
async function eachItem<T>(items: T[], label: (item: T) => string, run: (item: T, i: number) => Promise<string>): Promise<{ done: string[]; failed: string[] }> {
  const done: string[] = [];
  const failed: string[] = [];
  for (const [i, item] of items.entries()) {
    try {
      done.push(await run(item, i));
    } catch (error) {
      console.error("ai action item error", error instanceof Error ? error.message : "unknown");
      failed.push(label(item));
    }
  }
  return { done, failed };
}

function summarize(total: number, done: string[], failed: string[], one: string, many: string, link: ActionView["links"][number] | null, hint = ""): Execution {
  const status: ActionStatus = !failed.length ? "done" : done.length ? "partial" : "failed";
  const result = `${done.length} de ${plural(total, one, many)}${failed.length ? `. Falharam: ${failed.join(", ")}${hint}` : ""}`;
  return {
    status,
    result,
    links: done.length && link ? [link] : [],
    report: `${result}.${done.length ? ` Feito: ${done.join("; ")}.` : ""}`,
  };
}

const PARENT_TAGS = { deal: CRM_TAGS.deals, lead: CRM_TAGS.leads, contact: CRM_TAGS.contacts, company: CRM_TAGS.companies, campaign: CRM_TAGS.campaigns, post: CRM_TAGS.marketing } as const;

async function execute(payload: ActionPayload, ctx: ExecContext): Promise<Execution> {
  const { actor } = ctx;
  switch (payload.kind) {
    case "leads": {
      const { done, failed } = await eachItem(payload.items, (i) => i.label, async (item, i) => {
        const r = await createManualLead(item.parsed, item.owner, actor, stableUuid(`${ctx.actionId}:${i}`));
        return `${item.label} (id ${r.id}${r.contactReused ? ", contato reaproveitado" : ""})`;
      });
      if (done.length) invalidateCrm(CRM_TAGS.leads, CRM_TAGS.contacts, CRM_TAGS.companies);
      return summarize(payload.items.length, done, failed, "lead criado", "leads criados", { label: "Ver na tela Leads", path: "/leads" });
    }
    case "tasks": {
      const tags = new Set<string>([CRM_TAGS.tasks]);
      const { done, failed } = await eachItem(payload.items, (i) => i.label, async (item) => {
        const task = await createTask({ ...item.data, due_at: new Date(item.data.due_at) }, item.assignee, actor);
        if (task.parent) tags.add(PARENT_TAGS[task.parent.type]);
        return `${item.label} (id ${task.id})`;
      });
      if (done.length) invalidateCrm(...tags);
      return summarize(payload.items.length, done, failed, "tarefa criada", "tarefas criadas", { label: "Ver em Tarefas", path: "/tarefas" }, " (o vínculo pode ter sido excluído)");
    }
    case "lead_update": {
      const touched = new Set<string>();
      if (Object.keys(payload.patch).length) (await updateLeads(payload.ids, payload.patch)).forEach((id) => touched.add(id));
      if (payload.owner) (await assignOwner(payload.ids, payload.owner, actor)).forEach((id) => touched.add(id));
      // Registro na timeline de cada lead (a tela de Leads não guarda quem mudou etapa/qualificação).
      if (Object.keys(payload.patch).length) {
        await Promise.all([...touched].map((id) => addNote("leads", id, payload.note, actor).catch(() => null)));
      }
      if (touched.size) invalidateCrm(CRM_TAGS.leads);
      const missing = payload.ids.length - touched.size;
      return {
        status: touched.size ? "done" : "failed",
        result: `${plural(touched.size, "lead atualizado", "leads atualizados")}${missing ? ` (${missing} sem mudança ou não encontrados)` : ""}`,
        links: touched.size ? [{ label: "Ver na tela Leads", path: "/leads" }] : [],
        report: `${touched.size} de ${payload.ids.length} leads atualizados (${payload.note}).`,
      };
    }
    case "lead_convert": {
      const deals = await convertLeads(payload.ids, actor);
      if (deals.length) invalidateCrm(CRM_TAGS.leads, CRM_TAGS.deals);
      return {
        status: deals.length === payload.ids.length ? "done" : deals.length ? "partial" : "failed",
        result: `${deals.length} de ${plural(payload.ids.length, "lead convertido", "leads convertidos")} em negociação`,
        links: deals.length === 1 ? [{ label: "Abrir negociação", path: `/negociacoes/${deals[0].deal_id}` }] : deals.length ? [{ label: "Ver Negociações", path: "/negociacoes" }] : [],
        report: `Convertidos: ${deals.map((d) => `lead ${d.id} → negociação ${d.deal_id}`).join("; ") || "nenhum (já convertidos ou excluídos)"}.`,
      };
    }
    case "notes": {
      const tags = new Set<string>();
      const { done, failed } = await eachItem(payload.items, (i) => i.label, async (item) => {
        if (item.parent === "deals") {
          await logDealActivity(item.id, "note", item.text, actor);
          tags.add(CRM_TAGS.deals);
        } else {
          await addNote(item.parent, item.id, item.text, actor);
          tags.add({ leads: CRM_TAGS.leads, contacts: CRM_TAGS.contacts, companies: CRM_TAGS.companies, campaigns: CRM_TAGS.campaigns, marketing_posts: CRM_TAGS.marketing }[item.parent]);
        }
        return item.label;
      });
      if (done.length) invalidateCrm(...tags);
      return summarize(payload.items.length, done, failed, "anotação registrada", "anotações registradas", null);
    }
    case "task_update": {
      const ids = await bulkTasks(
        payload.op === "shift"
          ? { action: "shift", ids: payload.ids, days: payload.days ?? 1 }
          : payload.op === "move_to"
            ? { action: "move_to", ids: payload.ids, date: payload.date ?? "" }
            : { action: payload.op, ids: payload.ids },
        actor,
      );
      if (ids.length) invalidateCrm(CRM_TAGS.tasks, CRM_TAGS.deals, CRM_TAGS.leads, CRM_TAGS.contacts, CRM_TAGS.companies);
      return {
        status: ids.length ? "done" : "failed",
        result: `${ids.length} de ${plural(payload.ids.length, "tarefa atualizada", "tarefas atualizadas")}`,
        links: ids.length ? [{ label: "Ver em Tarefas", path: "/tarefas" }] : [],
        report: `${ids.length} de ${payload.ids.length} tarefas atualizadas (${payload.op}).`,
      };
    }
    case "deal_update": {
      const touched = new Set<string>();
      for (const group of payload.groups) (await bulkUpdateDeals(group, group.action === "set_owner" ? payload.owner : null, actor)).forEach((id) => touched.add(id));
      if (touched.size) invalidateCrm(CRM_TAGS.deals);
      const total = new Set(payload.groups.flatMap((g) => g.ids)).size;
      return {
        status: touched.size ? "done" : "failed",
        result: `${touched.size} de ${plural(total, "negociação atualizada", "negociações atualizadas")}`,
        links: touched.size === 1 ? [{ label: "Abrir negociação", path: `/negociacoes/${[...touched][0]}` }] : touched.size ? [{ label: "Ver Negociações", path: "/negociacoes" }] : [],
        report: `${touched.size} de ${total} negociações atualizadas.`,
      };
    }
    case "deals": {
      const ids: string[] = [];
      const { done, failed } = await eachItem(payload.items, (i) => i.label, async (item) => {
        const r = await createDeal({ request_id: item.request_id, deal: item.deal, custom: {}, contact_id: item.contact_id, company_id: item.company_id }, item.owner, actor);
        ids.push(r.id);
        return `${item.label} (id ${r.id})`;
      });
      if (done.length) invalidateCrm(CRM_TAGS.deals);
      return summarize(payload.items.length, done, failed, "negociação criada", "negociações criadas", ids.length === 1 ? { label: "Abrir negociação", path: `/negociacoes/${ids[0]}` } : { label: "Ver Negociações", path: "/negociacoes" });
    }
    case "contacts": {
      const { done, failed } = await eachItem(payload.items, (i) => i.label, async (item) => `${item.label} (id ${(await createContact(item.data, actor)).id})`);
      if (done.length) invalidateCrm(CRM_TAGS.contacts, CRM_TAGS.companies);
      return summarize(payload.items.length, done, failed, "contato criado", "contatos criados", { label: "Ver Contatos", path: "/contatos" }, " (e-mail já cadastrado?)");
    }
    case "companies": {
      const { done, failed } = await eachItem(payload.items, (i) => i.label, async (item) => `${item.label} (id ${(await createCompany(item.data, actor)).id})`);
      if (done.length) invalidateCrm(CRM_TAGS.companies);
      return summarize(payload.items.length, done, failed, "empresa criada", "empresas criadas", { label: "Ver Empresas", path: "/empresas" }, " (CNPJ já cadastrado?)");
    }
    case "link": {
      await linkLeadRelations(payload.lead_id, payload.input, actor);
      invalidateCrm(CRM_TAGS.leads, CRM_TAGS.contacts, CRM_TAGS.companies);
      return { status: "done", result: "Vínculo feito", links: [{ label: "Ver na tela Leads", path: "/leads" }], report: `Lead ${payload.lead_id} vinculado.` };
    }
    case "template": {
      const id = await createTemplate(payload.data, actor);
      invalidateCrm(CRM_TAGS.templates);
      return { status: "done", result: `Modelo "${payload.data.name}" salvo`, links: [], report: `Modelo salvo (id ${id}).` };
    }
    case "email": {
      if (payload.target === "lead") await sendLeadEmail(payload.id, payload.form, actor, ctx.replyTo);
      else await sendDealEmail(payload.id, payload.form, actor, ctx.replyTo);
      invalidateCrm(payload.target === "lead" ? CRM_TAGS.leads : CRM_TAGS.deals);
      return {
        status: "done",
        result: `E-mail enviado para ${payload.form.to} (fica no histórico)`,
        links: payload.target === "deal" ? [{ label: "Abrir negociação", path: `/negociacoes/${payload.id}` }] : [],
        report: `E-mail "${payload.form.subject}" enviado para ${payload.form.to}.`,
      };
    }
    case "memory":
      await addMemory(ctx.uid, payload.text, "ai");
      return { status: "done", result: "Memória salva. Vale para as próximas conversas.", links: [{ label: "Ver memórias", path: "/assistente/configuracoes" }], report: `Memória salva: "${payload.text}".` };
    case "whatsapp":
      throw new Error("whatsapp card is display-only");
  }
}

/**
 * Confirma ou cancela uma proposta. Só a primeira decisão vale: chamadas seguintes devolvem o estado atual.
 */
export async function decideAction(uid: string, id: string, decision: "confirm" | "reject", actor: Actor, replyTo: string | null): Promise<ActionView> {
  const ref = actions(uid).doc(id);
  const db = getAdminDb();
  const claimed = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new ActionNotFoundError();
    const d = snap.data()!;
    if (d.status !== "pending") return { run: false as const, data: d };
    if (millis(d.expires_at) < Date.now()) {
      tx.update(ref, { status: "expired", result: EXPIRED, reported: true });
      return { run: false as const, data: { ...d, status: "expired", result: EXPIRED } };
    }
    if (decision === "reject") {
      const update = { status: "rejected", result: "Cancelado. Nada foi gravado.", report: "O usuário CANCELOU a proposta; nada foi gravado.", reported: false, decided_at: FieldValue.serverTimestamp() };
      tx.update(ref, update);
      return { run: false as const, data: { ...d, ...update } };
    }
    tx.update(ref, { status: "executing", decided_at: FieldValue.serverTimestamp(), decided_by: actor.uid });
    return { run: true as const, data: d };
  });

  if (!claimed.run) return toView(id, claimed.data);

  const payload = JSON.parse(String(claimed.data.payload)) as ActionPayload;
  let execution: Execution;
  try {
    execution = await execute(payload, { uid, actionId: id, actor, replyTo });
  } catch (error) {
    console.error("ai action execute error", payload.kind, error instanceof Error ? error.message : "unknown");
    execution = { status: "failed", result: "Falha ao gravar. Confira a tela antes de tentar de novo.", links: [], report: "A gravação FALHOU (o registro pode ter sido alterado ou excluído)." };
  }
  const update = {
    status: execution.status,
    result: execution.result,
    links: execution.links,
    report: `O usuário CONFIRMOU. ${execution.report}`,
    reported: false,
  };
  await ref.update(update);
  return toView(id, { ...claimed.data, ...update });
}

/**
 * Resultados ainda não contados à IA nesta conversa (confirmações/cancelamentos desde a última mensagem).
 * Marca como contados. Só filtros de igualdade (sem índice composto).
 */
export async function takeActionReports(uid: string, conversationId: string): Promise<string[]> {
  const snap = await actions(uid).where("conversation_id", "==", conversationId).where("reported", "==", false).get();
  const done = snap.docs.filter((doc) => typeof doc.get("report") === "string");
  if (!done.length) return [];
  const batch = getAdminDb().batch();
  done.forEach((doc) => batch.update(doc.ref, { reported: true }));
  await batch.commit();
  return done.map((doc) => `Proposta ${doc.get("tool_use_id")}: ${doc.get("report")}`);
}
