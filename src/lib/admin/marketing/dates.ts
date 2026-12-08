import "server-only";
import { randomUUID } from "node:crypto";
import { FieldValue, type DocumentSnapshot } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebaseAdmin";
import type { Actor } from "../crm/leads";
import { isValidDay } from "../crm/campaignValidation";
import { MKT_DATES_COLLECTION, type SpecialDate } from "./types";

/** Datas especiais do calendário de conteúdo (as comemorativas embutidas ficam no código). */

export class SpecialDateNotFoundError extends Error {}

const KINDS = ["comemorativa", "tema", "lancamento"] as const;

function toSpecialDate(doc: DocumentSnapshot): SpecialDate | null {
  const d = doc.data() ?? {};
  if (typeof d.date !== "string" || !isValidDay(d.date) || typeof d.title !== "string") return null;
  return { id: doc.id, date: d.date, title: d.title, kind: KINDS.includes(d.kind) ? d.kind : "tema", notes: typeof d.notes === "string" && d.notes ? d.notes : null };
}

export async function listSpecialDates(): Promise<SpecialDate[]> {
  const snap = await getAdminDb().collection(MKT_DATES_COLLECTION).get();
  return snap.docs.flatMap((d) => toSpecialDate(d) ?? []).sort((a, b) => a.date.localeCompare(b.date));
}

export async function createSpecialDate(data: Omit<SpecialDate, "id" | "builtin">, actor: Actor): Promise<SpecialDate> {
  const ref = getAdminDb().collection(MKT_DATES_COLLECTION).doc(`d_${randomUUID()}`);
  await ref.create({ ...data, created_by_uid: actor.uid, created_by_name: actor.name, created_at: FieldValue.serverTimestamp() });
  return { id: ref.id, ...data };
}

export async function deleteSpecialDate(id: string): Promise<void> {
  const ref = getAdminDb().collection(MKT_DATES_COLLECTION).doc(id);
  if (!(await ref.get()).exists) throw new SpecialDateNotFoundError();
  await ref.delete();
}
