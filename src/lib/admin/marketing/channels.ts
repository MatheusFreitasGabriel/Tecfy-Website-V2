import "server-only";
import { FieldValue, Timestamp, type DocumentSnapshot } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebaseAdmin";
import type { Actor } from "../crm/leads";
import { extraMetricFormats, marketingChannelKinds, marketingNetworks, postContentTypes, stageColors } from "../crm/options";
import { isValidDay } from "../crm/campaignValidation";
import type { FollowerData } from "./marketingValidation";
import {
  MKT_CHANNELS_COLLECTION,
  MKT_FOLLOWERS_COLLECTION,
  MKT_POSTS_COLLECTION,
  type ChannelData,
  type ChannelSchedule,
  type ExtraMetricDef,
  type FollowerEntry,
  type MarketingChannel,
} from "./types";

/**
 * Canais do operacional (cada um é uma "pasta" de posts) e os registros de seguidores.
 * Canal com posts é arquivado, nunca excluído. Seguidores: um documento por canal e dia
 * (`<canal>_<AAAA-MM-DD>`): registrar de novo no mesmo dia substitui.
 */

export class ChannelNotFoundError extends Error {}
export class ChannelInUseError extends Error {}
export class FollowerNotFoundError extends Error {}

const MAX_ATTEMPTS = 10;
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const iso = (v: unknown): string | null => (v && typeof (v as Timestamp).toDate === "function" ? (v as Timestamp).toDate().toISOString() : null);

function extraOf(raw: unknown): ExtraMetricDef[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((m) => {
    const d = (m ?? {}) as Record<string, unknown>;
    if (!str(d.id) || !str(d.label)) return [];
    return [{ id: d.id as string, label: d.label as string, format: extraMetricFormats.is(d.format) ? d.format : "numero" }];
  });
}

function scheduleOf(raw: unknown): ChannelSchedule | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Record<string, unknown>;
  const weekdays = Array.isArray(d.weekdays) && d.weekdays.length === 7 ? d.weekdays.map((n) => (Number.isInteger(n) && (n as number) >= 0 ? Math.min(5, n as number) : 0)) : [0, 0, 0, 0, 0, 0, 0];
  const mix: ChannelSchedule["mix"] = {};
  if (d.mix && typeof d.mix === "object") for (const [k, v] of Object.entries(d.mix as Record<string, unknown>)) if (postContentTypes.is(k) && Number.isInteger(v) && (v as number) > 0) mix[k] = v as number;
  return { weekdays, mix };
}

export function toChannel(doc: DocumentSnapshot): MarketingChannel {
  const d = doc.data() ?? {};
  return {
    id: doc.id,
    name: str(d.name) ?? "Canal",
    network: marketingNetworks.is(d.network) ? d.network : "outro",
    kind: marketingChannelKinds.is(d.kind) ? d.kind : "empresa",
    handle: str(d.handle),
    url: str(d.url),
    color: stageColors.is(d.color) ? d.color : "blue",
    follower_goal: num(d.follower_goal),
    extra_metrics: extraOf(d.extra_metrics),
    schedule: scheduleOf(d.schedule),
    archived: d.archived === true,
    created_at: iso(d.created_at),
    updated_at: iso(d.updated_at),
  };
}

export function toFollowerEntry(doc: DocumentSnapshot): FollowerEntry | null {
  const d = doc.data() ?? {};
  const followers = num(d.followers);
  if (!str(d.channel_id) || followers === null || typeof d.date !== "string" || !isValidDay(d.date)) return null;
  return { id: doc.id, channel_id: d.channel_id, date: d.date, followers, gained: num(d.gained), lost: num(d.lost), created_by_name: str(d.created_by_name) };
}

export async function listChannels(): Promise<MarketingChannel[]> {
  const snap = await getAdminDb().collection(MKT_CHANNELS_COLLECTION).get();
  return snap.docs.map(toChannel).sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""));
}

export async function listFollowerEntries(): Promise<FollowerEntry[]> {
  const snap = await getAdminDb().collection(MKT_FOLLOWERS_COLLECTION).get();
  return snap.docs.flatMap((d) => toFollowerEntry(d) ?? []).sort((a, b) => a.date.localeCompare(b.date));
}

/** Cria o canal. Idempotente pelo `requestId`. */
export async function createChannel(data: ChannelData, actor: Actor, requestId: string): Promise<{ id: string; created: boolean }> {
  const db = getAdminDb();
  const ref = db.collection(MKT_CHANNELS_COLLECTION).doc(`ch_${requestId}`);
  return db.runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) return { id: ref.id, created: false };
    const now = FieldValue.serverTimestamp();
    tx.create(ref, { ...data, archived: false, created_by_uid: actor.uid, created_by_name: actor.name, created_at: now, updated_by_name: actor.name, updated_at: now });
    return { id: ref.id, created: true };
  }, { maxAttempts: MAX_ATTEMPTS });
}

export async function updateChannel(id: string, data: ChannelData, actor: Actor): Promise<void> {
  const db = getAdminDb();
  const ref = db.collection(MKT_CHANNELS_COLLECTION).doc(id);
  await db.runTransaction(async (tx) => {
    if (!(await tx.get(ref)).exists) throw new ChannelNotFoundError();
    tx.update(ref, { ...data, updated_by_name: actor.name, updated_at: FieldValue.serverTimestamp() });
  }, { maxAttempts: MAX_ATTEMPTS });
}

export async function setChannelArchived(id: string, archived: boolean, actor: Actor): Promise<void> {
  const db = getAdminDb();
  const ref = db.collection(MKT_CHANNELS_COLLECTION).doc(id);
  await db.runTransaction(async (tx) => {
    if (!(await tx.get(ref)).exists) throw new ChannelNotFoundError();
    tx.update(ref, { archived, updated_by_name: actor.name, updated_at: FieldValue.serverTimestamp() });
  }, { maxAttempts: MAX_ATTEMPTS });
}

/** Meta de frequência (null = sem meta). */
export async function setChannelSchedule(id: string, schedule: ChannelSchedule | null, actor: Actor): Promise<void> {
  const db = getAdminDb();
  const ref = db.collection(MKT_CHANNELS_COLLECTION).doc(id);
  await db.runTransaction(async (tx) => {
    if (!(await tx.get(ref)).exists) throw new ChannelNotFoundError();
    tx.update(ref, { schedule, updated_by_name: actor.name, updated_at: FieldValue.serverTimestamp() });
  }, { maxAttempts: MAX_ATTEMPTS });
}

/** Exclui um canal SEM posts (cadastro errado), junto com os registros de seguidores dele. */
export async function deleteChannel(id: string): Promise<void> {
  const db = getAdminDb();
  const ref = db.collection(MKT_CHANNELS_COLLECTION).doc(id);
  const [snap, used, followers] = await Promise.all([
    ref.get(),
    db.collection(MKT_POSTS_COLLECTION).where("channel_id", "==", id).limit(1).get(),
    db.collection(MKT_FOLLOWERS_COLLECTION).where("channel_id", "==", id).limit(450).get(),
  ]);
  if (!snap.exists) throw new ChannelNotFoundError();
  if (!used.empty) throw new ChannelInUseError();
  const batch = db.batch();
  followers.docs.forEach((d) => batch.delete(d.ref));
  batch.delete(ref);
  await batch.commit();
}

/** Registra (ou substitui, mesmo dia) o número de seguidores do canal. */
export async function saveFollowers(channelId: string, data: FollowerData, actor: Actor): Promise<FollowerEntry> {
  const db = getAdminDb();
  const channelRef = db.collection(MKT_CHANNELS_COLLECTION).doc(channelId);
  const ref = db.collection(MKT_FOLLOWERS_COLLECTION).doc(`${channelId}_${data.date}`);
  await db.runTransaction(async (tx) => {
    if (!(await tx.get(channelRef)).exists) throw new ChannelNotFoundError();
    tx.set(ref, { channel_id: channelId, ...data, created_by_uid: actor.uid, created_by_name: actor.name, updated_at: FieldValue.serverTimestamp() });
  }, { maxAttempts: MAX_ATTEMPTS });
  return { id: ref.id, channel_id: channelId, ...data, created_by_name: actor.name };
}

export async function deleteFollowers(id: string): Promise<void> {
  const ref = getAdminDb().collection(MKT_FOLLOWERS_COLLECTION).doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new FollowerNotFoundError();
  await ref.delete();
}
