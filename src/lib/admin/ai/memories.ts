import "server-only";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import type { MemoryView } from "./chatTypes";
import { aiUserRef } from "./settings";

/**
 * Memórias do usuário (ai_users/{uid}/memories/{id}): fatos curtos que entram no system prompt das
 * conversas NOVAS (as existentes mantêm o prompt congelado). A IA só SUGERE (cartão); quem salva é o usuário.
 */

export const MEMORY_MAX_LENGTH = 300;
export const MEMORY_MAX_COUNT = 50;

export class MemoryLimitError extends Error {}

const memories = (uid: string) => aiUserRef(uid).collection("memories");
const iso = (v: unknown) => (v instanceof Timestamp ? v.toDate().toISOString() : new Date().toISOString());

/** Texto de memória: uma linha, sem caracteres de controle, 1–300 caracteres. null = inválido. */
export function cleanMemoryText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value
    .replace(/[\u0000-\u001F\u007F]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text && text.length <= MEMORY_MAX_LENGTH ? text : null;
}

export async function listMemories(uid: string): Promise<MemoryView[]> {
  const snap = await memories(uid).orderBy("created_at", "asc").limit(MEMORY_MAX_COUNT).get();
  return snap.docs.map((doc) => ({
    id: doc.id,
    text: String(doc.get("text") ?? ""),
    source: doc.get("source") === "ai" ? "ai" : "manual",
    created_at: iso(doc.get("created_at")),
  }));
}

export async function addMemory(uid: string, text: string, source: "manual" | "ai"): Promise<MemoryView> {
  const existing = await memories(uid).count().get();
  if (existing.data().count >= MEMORY_MAX_COUNT) throw new MemoryLimitError();
  const ref = memories(uid).doc();
  await ref.set({ text, source, created_at: FieldValue.serverTimestamp(), updated_at: FieldValue.serverTimestamp() });
  return { id: ref.id, text, source, created_at: new Date().toISOString() };
}

export async function updateMemory(uid: string, id: string, text: string): Promise<boolean> {
  const ref = memories(uid).doc(id);
  if (!(await ref.get()).exists) return false;
  await ref.update({ text, updated_at: FieldValue.serverTimestamp() });
  return true;
}

export async function deleteMemory(uid: string, id: string): Promise<void> {
  await memories(uid).doc(id).delete();
}
