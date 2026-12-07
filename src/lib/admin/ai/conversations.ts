import "server-only";
import { FieldValue, Timestamp, type DocumentData } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { getActionViews } from "./actions";
import type { ActionView, ConversationSummary, DisplayBlock, DisplayMessage } from "./chatTypes";
import { DEFAULT_STRENGTH, isStrength, type Strength } from "./models";
import { aiUserRef } from "./settings";
import { toolLabel } from "./tools/labels";

/**
 * Conversas do assistente: ai_users/{uid}/conversations/{id} + messages/{seq}.
 *
 * O histórico é APPEND-ONLY e guarda o conteúdo exato da API (inclusive blocos de raciocínio com
 * assinatura). O system prompt é congelado na criação da conversa. Editar mensagens antigas, mudar o
 * system ou o conjunto de ferramentas invalida o raciocínio guardado e o cache — não faça.
 */

export const NEW_CONVERSATION_TITLE = "Nova conversa";
const LOCK_MS = 5 * 60_000;

const conversations = (uid: string) => aiUserRef(uid).collection("conversations");
const messagesOf = (uid: string, id: string) => conversations(uid).doc(id).collection("messages");
const seqId = (seq: number) => String(seq).padStart(6, "0");
const iso = (value: unknown) => (value instanceof Timestamp ? value.toDate().toISOString() : null);

export class ConversationNotFoundError extends Error {}
export class ConversationBusyError extends Error {}

/** Mensagem como vai para a API (role + blocos de conteúdo, no formato da API). */
export interface ApiMessage {
  role: "user" | "assistant";
  content: unknown[];
}

export type StoredKind = "user" | "assistant" | "tool_results";

export interface NewStoredMessage {
  kind: StoredKind;
  content: unknown[];
  /** Mensagem do usuário: só o texto digitado (o conteúdo da API leva também o contexto de data/hora). */
  user_text?: string;
  /** Resultados de ferramentas: resumo de cada uma para a tela (tool_use_id → resumo). */
  display?: Record<string, { summary: string | null; error: boolean }>;
  strength?: Strength;
  model?: string;
  cost_brl?: number;
  interrupted?: boolean;
}

function toSummary(id: string, d: DocumentData): ConversationSummary {
  return {
    id,
    title: typeof d.title === "string" && d.title ? d.title : NEW_CONVERSATION_TITLE,
    pinned: d.pinned === true,
    strength: isStrength(d.strength) ? d.strength : DEFAULT_STRENGTH,
    updated_at: iso(d.updated_at),
    cost_brl: typeof d.cost_brl === "number" ? d.cost_brl : 0,
  };
}

export async function listConversations(uid: string, limit = 300): Promise<ConversationSummary[]> {
  const snap = await conversations(uid).orderBy("updated_at", "desc").limit(limit).get();
  return snap.docs.map((doc) => toSummary(doc.id, doc.data()));
}

export async function createConversation(uid: string, strength: Strength, system: string): Promise<ConversationSummary> {
  const ref = conversations(uid).doc();
  const data = {
    title: NEW_CONVERSATION_TITLE,
    pinned: false,
    strength,
    system,
    message_count: 0,
    cost_brl: 0,
    last_input_tokens: 0,
    busy_until: 0,
    created_at: FieldValue.serverTimestamp(),
    updated_at: FieldValue.serverTimestamp(),
  };
  await ref.set(data);
  return { id: ref.id, title: NEW_CONVERSATION_TITLE, pinned: false, strength, updated_at: new Date().toISOString(), cost_brl: 0 };
}

export interface LockedConversation {
  summary: ConversationSummary;
  system: string;
  messageCount: number;
  lastInputTokens: number;
}

/** Trava a conversa para uma resposta (duas abas não respondem ao mesmo tempo na mesma conversa). */
export async function lockConversation(uid: string, id: string): Promise<LockedConversation> {
  const ref = conversations(uid).doc(id);
  return getAdminDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new ConversationNotFoundError();
    const d = snap.data()!;
    const now = Date.now();
    if (typeof d.busy_until === "number" && d.busy_until > now) throw new ConversationBusyError();
    tx.update(ref, { busy_until: now + LOCK_MS });
    return {
      summary: toSummary(id, d),
      system: typeof d.system === "string" ? d.system : "",
      messageCount: typeof d.message_count === "number" ? d.message_count : 0,
      lastInputTokens: typeof d.last_input_tokens === "number" ? d.last_input_tokens : 0,
    };
  });
}

export async function unlockConversation(uid: string, id: string): Promise<void> {
  await conversations(uid).doc(id).update({ busy_until: 0 }).catch(() => undefined);
}

/** Histórico no formato da API, na ordem. */
export async function loadApiMessages(uid: string, id: string): Promise<ApiMessage[]> {
  const snap = await messagesOf(uid, id).orderBy("seq").get();
  return snap.docs.map((doc) => {
    const d = doc.data();
    return { role: d.kind === "assistant" ? "assistant" : "user", content: JSON.parse(String(d.content)) as unknown[] };
  });
}

/**
 * Acrescenta mensagens (numeradas a partir de `firstSeq`) e atualiza a conversa num único lote.
 * Quem chama mantém a conversa travada, então a numeração não colide.
 */
export async function appendMessages(
  uid: string,
  id: string,
  firstSeq: number,
  items: NewStoredMessage[],
  patch: { costBrl?: number; lastInputTokens?: number; strength?: Strength } = {},
): Promise<void> {
  if (!items.length && patch.costBrl === undefined) return;
  const batch = getAdminDb().batch();
  items.forEach((item, i) => {
    const seq = firstSeq + i;
    batch.set(messagesOf(uid, id).doc(seqId(seq)), {
      seq,
      kind: item.kind,
      content: JSON.stringify(item.content),
      user_text: item.user_text ?? null,
      display: item.display ?? null,
      strength: item.strength ?? null,
      model: item.model ?? null,
      cost_brl: item.cost_brl ?? null,
      interrupted: item.interrupted === true,
      created_at: FieldValue.serverTimestamp(),
    });
  });
  const update: Record<string, unknown> = { message_count: FieldValue.increment(items.length), updated_at: FieldValue.serverTimestamp() };
  if (patch.costBrl) update.cost_brl = FieldValue.increment(patch.costBrl);
  if (patch.lastInputTokens !== undefined) update.last_input_tokens = patch.lastInputTokens;
  if (patch.strength) update.strength = patch.strength;
  batch.update(conversations(uid).doc(id), update);
  await batch.commit();
}

export async function setConversationTitle(uid: string, id: string, title: string): Promise<void> {
  await conversations(uid).doc(id).update({ title: title.slice(0, 120) });
}

export async function updateConversation(uid: string, id: string, patch: { title?: string; pinned?: boolean }): Promise<boolean> {
  const ref = conversations(uid).doc(id);
  const snap = await ref.get();
  if (!snap.exists) return false;
  const update: Record<string, unknown> = {};
  if (patch.title !== undefined) update.title = patch.title.slice(0, 120);
  if (patch.pinned !== undefined) update.pinned = patch.pinned;
  if (Object.keys(update).length) await ref.update(update);
  return true;
}

/** Exclui a conversa e todas as mensagens (lotes de 400). */
export async function deleteConversation(uid: string, id: string): Promise<boolean> {
  const ref = conversations(uid).doc(id);
  if (!(await ref.get()).exists) return false;
  const db = getAdminDb();
  for (;;) {
    const page = await messagesOf(uid, id).limit(400).get();
    if (page.empty) break;
    const batch = db.batch();
    page.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
  }
  await ref.delete();
  return true;
}

// ── Para a tela ──────────────────────────────────────────────────────────────

interface ContentBlockLike {
  type?: string;
  text?: string;
  thinking?: string;
  id?: string;
  name?: string;
}

/** Converte o histórico guardado em mensagens da tela (cada resposta junta as várias chamadas à API). */
export function storedToDisplay(docs: { id: string; data: DocumentData }[], actions?: Map<string, ActionView>): DisplayMessage[] {
  const out: DisplayMessage[] = [];
  let current: DisplayMessage | null = null;
  const tools = new Map<string, Extract<DisplayBlock, { type: "tool" }>>();

  for (const { id, data: d } of docs) {
    const content = JSON.parse(String(d.content)) as ContentBlockLike[];
    if (d.kind === "user") {
      current = null;
      out.push({
        id,
        role: "user",
        blocks: [{ type: "text", text: typeof d.user_text === "string" ? d.user_text : "" }],
        strength: null,
        cost_brl: null,
        created_at: iso(d.created_at),
        interrupted: false,
      });
      continue;
    }
    if (d.kind === "tool_results") {
      const display = (d.display ?? {}) as Record<string, { summary: string | null; error: boolean; action_id?: string }>;
      for (const [toolId, info] of Object.entries(display)) {
        const block = tools.get(toolId);
        if (block) {
          block.summary = info.summary;
          block.error = info.error;
          if (info.action_id) block.action = actions?.get(info.action_id) ?? null;
        }
      }
      continue;
    }
    // assistant
    if (!current) {
      current = { id, role: "assistant", blocks: [], strength: null, cost_brl: 0, created_at: iso(d.created_at), interrupted: false };
      out.push(current);
    }
    if (isStrength(d.strength)) current.strength = d.strength;
    current.cost_brl = (current.cost_brl ?? 0) + (typeof d.cost_brl === "number" ? d.cost_brl : 0);
    if (d.interrupted === true) current.interrupted = true;
    if (d.feedback === "up" || d.feedback === "down") current.feedback = d.feedback;
    for (const block of content) {
      if (block.type === "text" && block.text) current.blocks.push({ type: "text", text: block.text });
      else if (block.type === "thinking" && block.thinking) current.blocks.push({ type: "thinking", text: block.thinking });
      else if (block.type === "tool_use" && block.id && block.name) {
        const tool = { type: "tool" as const, id: block.id, name: block.name, label: toolLabel(block.name), summary: null, error: false };
        tools.set(block.id, tool);
        current.blocks.push(tool);
      }
    }
  }
  return out;
}

export async function getConversationView(uid: string, id: string): Promise<{ conversation: ConversationSummary; messages: DisplayMessage[] } | null> {
  const ref = conversations(uid).doc(id);
  const [snap, msgs] = await Promise.all([ref.get(), messagesOf(uid, id).orderBy("seq").get()]);
  if (!snap.exists) return null;
  // Cartões de confirmação: estado atual de cada proposta (pendente, confirmada, cancelada…).
  const actionIds = msgs.docs.flatMap((doc) =>
    doc.get("kind") === "tool_results" ? Object.values((doc.get("display") ?? {}) as Record<string, { action_id?: string }>).flatMap((v) => (v.action_id ? [v.action_id] : [])) : [],
  );
  const actions = await getActionViews(uid, actionIds);
  return {
    conversation: toSummary(id, snap.data()!),
    messages: storedToDisplay(
      msgs.docs.map((doc) => ({ id: doc.id, data: doc.data() })),
      actions,
    ),
  };
}

export class InvalidReplaceError extends Error {}

/**
 * Editar / regenerar: apaga a mensagem do usuário `fromSeq` e tudo depois dela (só a CAUDA — o começo da
 * conversa fica idêntico, então o cache e o raciocínio guardado continuam valendo). A conversa precisa
 * estar travada por quem chama. Retorna o novo total de mensagens.
 */
export async function truncateConversation(uid: string, id: string, fromSeq: number, messageCount: number): Promise<number> {
  const first = await messagesOf(uid, id).doc(String(fromSeq).padStart(6, "0")).get();
  if (!first.exists || first.get("kind") !== "user" || fromSeq >= messageCount) throw new InvalidReplaceError();
  const db = getAdminDb();
  for (let start = fromSeq; start < messageCount; start += 400) {
    const batch = db.batch();
    for (let seq = start; seq < Math.min(messageCount, start + 400); seq++) batch.delete(messagesOf(uid, id).doc(String(seq).padStart(6, "0")));
    await batch.commit();
  }
  await conversations(uid).doc(id).update({ message_count: fromSeq, updated_at: FieldValue.serverTimestamp() });
  return fromSeq;
}

/** 👍/👎 de uma resposta (para o usuário revisar depois). `value` null = remove. */
export async function setMessageFeedback(uid: string, id: string, messageId: string, value: "up" | "down" | null): Promise<boolean> {
  const ref = messagesOf(uid, id).doc(messageId);
  const snap = await ref.get();
  if (!snap.exists || snap.get("kind") !== "assistant") return false;
  await ref.update({ feedback: value ?? FieldValue.delete() });
  return true;
}
