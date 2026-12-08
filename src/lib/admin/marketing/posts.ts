import "server-only";
import { FieldValue, Timestamp, type DocumentSnapshot, type Firestore, type Transaction } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { brazilDateTime } from "../crm/dealValidation";
import type { Actor } from "../crm/leads";
import { NOTES_SUBCOLLECTION, systemNoteData } from "../crm/notes";
import { postContentTypes, postStatuses, type PostStatus } from "../crm/options";
import { taskDocument } from "../crm/tasks";
import { CAMPAIGNS_COLLECTION, TASKS_COLLECTION } from "../crm/types";
import { isValidDay } from "../crm/campaignValidation";
import { analysisDueDay, brDay, emptyMetrics, formatExtraValue, type MetricsData, type PostData } from "./marketingValidation";
import { toChannel } from "./channels";
import { MKT_CHANNELS_COLLECTION, MKT_POSTS_COLLECTION, POST_METRICS, type MarketingPost, type PostMetrics, type PostRow } from "./types";

/**
 * Posts do operacional. Cada mudança grava uma observação automática com o que mudou
 * (`marketing_posts/{id}/notes`). Post publicado ganha a tarefa "Coletar análises" (id fixo
 * `pa_<post>`, prazo 14 dias depois, 9h) na MESMA transação; salvar as análises a conclui.
 */

export class PostNotFoundError extends Error {}
export class PostChannelNotFoundError extends Error {}
export class PostCampaignNotFoundError extends Error {}
/** Análises só depois de publicado. */
export class PostNotPublishedError extends Error {}
/** Post publicado não é excluído (o histórico de análises fica). */
export class PostPublishedError extends Error {}

const MAX_ATTEMPTS = 10;
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const iso = (v: unknown): string | null => (v && typeof (v as Timestamp).toDate === "function" ? (v as Timestamp).toDate().toISOString() : null);
const intFmt = new Intl.NumberFormat("pt-BR");
const dateBr = (d: string | null) => (d ? d.split("-").reverse().join("/") : "—");
const dateTimeBr = (v: string | null) =>
  v ? new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(v)) : "—";

/** Campos das listas (sem roteiro, legenda etc.: o cache fica leve). */
const ROW_FIELDS = [
  "channel_id",
  "campaign_id",
  "title",
  "status",
  "content_type",
  "pillar",
  "planned_date",
  "published_at",
  "url",
  "owner_uid",
  "owner_name",
  "metrics",
  "extra_metrics",
  "metrics_collected_at",
  "created_at",
  "updated_at",
] as const;

function metricsOf(raw: unknown): PostMetrics {
  const m = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out = emptyMetrics();
  for (const k of POST_METRICS) out[k.key] = num(m[k.key]);
  return out;
}

function extraOf(raw: unknown): Record<string, number | null> {
  if (!raw || typeof raw !== "object") return {};
  return Object.fromEntries(Object.entries(raw as Record<string, unknown>).map(([k, v]) => [k, num(v)]));
}

export function toPostRow(doc: DocumentSnapshot): PostRow {
  const d = doc.data() ?? {};
  return {
    id: doc.id,
    channel_id: str(d.channel_id) ?? "",
    campaign_id: str(d.campaign_id),
    title: str(d.title) ?? "Post",
    status: postStatuses.is(d.status) ? d.status : "ideia",
    content_type: postContentTypes.is(d.content_type) ? d.content_type : "outro",
    pillar: str(d.pillar),
    planned_date: typeof d.planned_date === "string" && isValidDay(d.planned_date) ? d.planned_date : null,
    published_at: iso(d.published_at),
    url: str(d.url),
    owner_uid: str(d.owner_uid),
    owner_name: str(d.owner_name),
    metrics: metricsOf(d.metrics),
    extra_metrics: extraOf(d.extra_metrics),
    metrics_collected_at: iso(d.metrics_collected_at),
    created_at: iso(d.created_at),
    updated_at: iso(d.updated_at),
  };
}

export function toPost(doc: DocumentSnapshot): MarketingPost {
  const d = doc.data() ?? {};
  return {
    ...toPostRow(doc),
    hook: str(d.hook),
    script: str(d.script),
    caption: str(d.caption),
    cta: str(d.cta),
    hashtags: str(d.hashtags),
    insights: str(d.insights),
    source_post_id: str(d.source_post_id),
    created_by_name: str(d.created_by_name),
  };
}

export async function listPostRows(): Promise<PostRow[]> {
  const snap = await getAdminDb().collection(MKT_POSTS_COLLECTION).select(...ROW_FIELDS).get();
  return snap.docs.map(toPostRow);
}

export async function getPost(id: string): Promise<MarketingPost | null> {
  const snap = await getAdminDb().collection(MKT_POSTS_COLLECTION).doc(id).get();
  return snap.exists ? toPost(snap) : null;
}

// ── Histórico ────────────────────────────────────────────────────────────────

const note = (tx: Transaction, postId: string, text: string, actor: Actor) =>
  tx.create(getAdminDb().collection(MKT_POSTS_COLLECTION).doc(postId).collection(NOTES_SUBCOLLECTION).doc(), systemNoteData(text, actor));

function describePostChanges(before: MarketingPost, after: PostData, campaignLabel: (id: string | null) => string): string[] {
  const out: string[] = [];
  const push = (label: string, a: string, b: string) => a !== b && out.push(`${label}: ${a} → ${b}`);
  const changed = (label: string, a: string | null, b: string | null) => (a ?? "") !== (b ?? "") && out.push(`${label} alterado`);
  push("Título", before.title, after.title);
  push("Situação", postStatuses.label(before.status), postStatuses.label(after.status));
  push("Tipo", postContentTypes.label(before.content_type), postContentTypes.label(after.content_type));
  push("Tema", before.pillar ?? "—", after.pillar ?? "—");
  push("Data planejada", dateBr(before.planned_date), dateBr(after.planned_date));
  push("Publicado em", dateTimeBr(before.published_at), dateTimeBr(after.published_at));
  push("Campanha", campaignLabel(before.campaign_id), campaignLabel(after.campaign_id));
  push("Link do post", before.url ?? "—", after.url ?? "—");
  changed("Gancho", before.hook, after.hook);
  changed("Roteiro", before.script, after.script);
  changed("Legenda", before.caption, after.caption);
  changed("CTA", before.cta, after.cta);
  changed("Hashtags", before.hashtags, after.hashtags);
  return out;
}

// ── Tarefa "Coletar análises" ────────────────────────────────────────────────

const analysisTaskId = (postId: string) => `pa_${postId}`;

type PostState = { title: string; status: PostStatus; published_at: string | null; metrics_collected_at: string | null };

/**
 * Mantém a tarefa de coleta em dia com o post (dentro da transação, depois das leituras):
 * publicado sem análises → cria (ou reajusta o prazo); deixou de ser publicado → remove a aberta.
 */
function syncAnalysisTask(tx: Transaction, db: Firestore, postId: string, post: PostState, taskSnap: DocumentSnapshot, assignee: Actor, actor: Actor): string | null {
  const wants = post.status === "publicado" && post.published_at && !post.metrics_collected_at;
  const open = taskSnap.exists && taskSnap.get("done") !== true;
  const title = `Coletar análises: ${post.title}`.slice(0, 120);
  if (wants) {
    const dueDay = analysisDueDay(post.published_at!);
    const due = brazilDateTime(dueDay, "09:00");
    if (!taskSnap.exists) {
      const parent = { type: "post" as const, id: postId, label: post.title };
      tx.create(
        db.collection(TASKS_COLLECTION).doc(analysisTaskId(postId)),
        taskDocument({ deal_id: null, parent, title, type: "outro", due_at: due, assignee_uid: assignee.uid, notes: "Abra o post e preencha as análises (visualizações, alcance, leads, MQL…). Ao salvar, esta tarefa é concluída sozinha.", remind_minutes: 0 }, parent, assignee, actor),
      );
      return `Alerta de análises criado: tarefa “Coletar análises” para ${dateBr(dueDay)} (${assignee.name}).`;
    }
    if (open) {
      const current = (taskSnap.get("due_at") as Timestamp | undefined)?.toMillis();
      const patch: Record<string, unknown> = {};
      if (current !== due.getTime()) patch.due_at = Timestamp.fromDate(due);
      if (taskSnap.get("title") !== title) patch.title = title;
      if (taskSnap.get("parent_label") !== post.title) patch.parent_label = post.title;
      if (Object.keys(patch).length) {
        tx.update(taskSnap.ref, { ...patch, updated_at: FieldValue.serverTimestamp() });
        return patch.due_at ? `Prazo da coleta de análises ajustado para ${dateBr(dueDay)}.` : null;
      }
    }
    return null;
  }
  if (open && post.status !== "publicado") {
    tx.delete(taskSnap.ref);
    return "Tarefa “Coletar análises” removida (o post não está mais publicado).";
  }
  return null;
}

// ── Escrita ──────────────────────────────────────────────────────────────────

const postsRef = (db: Firestore) => db.collection(MKT_POSTS_COLLECTION);

async function readCampaignName(tx: Transaction, db: Firestore, id: string | null): Promise<string | null> {
  if (!id) return null;
  const snap = await tx.get(db.collection(CAMPAIGNS_COLLECTION).doc(id));
  if (!snap.exists) throw new PostCampaignNotFoundError();
  return str(snap.get("name")) ?? "Campanha";
}

/** Cria o post no canal. Idempotente pelo `requestId`. */
export async function createPost(channelId: string, data: PostData, owner: Actor | null, actor: Actor, requestId: string): Promise<{ id: string; created: boolean }> {
  const db = getAdminDb();
  const ref = postsRef(db).doc(`p_${requestId}`);
  return db.runTransaction(async (tx) => {
    const [existing, channel, task] = await tx.getAll(ref, db.collection(MKT_CHANNELS_COLLECTION).doc(channelId), db.collection(TASKS_COLLECTION).doc(analysisTaskId(ref.id)));
    if (existing.exists) return { id: ref.id, created: false };
    if (!channel.exists) throw new PostChannelNotFoundError();
    const campaignName = await readCampaignName(tx, db, data.campaign_id);
    const now = FieldValue.serverTimestamp();
    tx.create(ref, {
      ...data,
      published_at: data.published_at ? Timestamp.fromDate(new Date(data.published_at)) : null,
      channel_id: channelId,
      owner_uid: owner?.uid ?? null,
      owner_name: owner?.name ?? null,
      metrics: emptyMetrics(),
      extra_metrics: {},
      insights: null,
      metrics_collected_at: null,
      source_post_id: null,
      created_by_uid: actor.uid,
      created_by_name: actor.name,
      created_at: now,
      updated_by_name: actor.name,
      updated_at: now,
    });
    const extra = [postContentTypes.label(data.content_type), postStatuses.label(data.status), campaignName ? `campanha ${campaignName}` : null].filter(Boolean).join(" · ");
    note(tx, ref.id, `Post criado em ${toChannel(channel).name} (${extra}).`, actor);
    const taskText = syncAnalysisTask(tx, db, ref.id, { title: data.title, status: data.status, published_at: data.published_at, metrics_collected_at: null }, task, owner ?? actor, actor);
    if (taskText) note(tx, ref.id, taskText, actor);
    return { id: ref.id, created: true };
  }, { maxAttempts: MAX_ATTEMPTS });
}

/** Edita o conteúdo do post (o canal não muda: use "Duplicar para outro canal"). */
export async function updatePost(id: string, data: PostData, owner: Actor | null, actor: Actor): Promise<{ changed: boolean }> {
  const db = getAdminDb();
  const ref = postsRef(db).doc(id);
  return db.runTransaction(async (tx) => {
    const [snap, task] = await tx.getAll(ref, db.collection(TASKS_COLLECTION).doc(analysisTaskId(id)));
    if (!snap.exists) throw new PostNotFoundError();
    const before = toPost(snap);
    const names = new Map<string | null, string>([[null, "—"]]);
    if (before.campaign_id) names.set(before.campaign_id, (await tx.get(db.collection(CAMPAIGNS_COLLECTION).doc(before.campaign_id))).get("name") ?? "Campanha removida");
    if (data.campaign_id && !names.has(data.campaign_id)) names.set(data.campaign_id, (await readCampaignName(tx, db, data.campaign_id)) ?? "Campanha");
    const changes = describePostChanges(before, data, (cid) => names.get(cid) ?? "—");
    const ownerChanged = (before.owner_uid ?? null) !== (owner?.uid ?? null);
    if (ownerChanged) changes.push(`Responsável: ${before.owner_name ?? "—"} → ${owner?.name ?? "—"}`);
    if (!changes.length) return { changed: false };
    tx.update(ref, {
      ...data,
      published_at: data.published_at ? Timestamp.fromDate(new Date(data.published_at)) : null,
      owner_uid: owner?.uid ?? null,
      owner_name: owner?.name ?? null,
      updated_by_name: actor.name,
      updated_at: FieldValue.serverTimestamp(),
    });
    note(tx, id, `Post alterado: ${changes.join(" · ")}`, actor);
    const taskText = syncAnalysisTask(tx, db, id, { title: data.title, status: data.status, published_at: data.published_at, metrics_collected_at: before.metrics_collected_at }, task, owner ?? actor, actor);
    if (taskText) note(tx, id, taskText, actor);
    return { changed: true };
  }, { maxAttempts: MAX_ATTEMPTS });
}

/** Muda só a situação (quadro de produção). Publicar sem data usa o momento atual. */
export async function setPostStatus(id: string, status: PostStatus, actor: Actor): Promise<{ changed: boolean }> {
  const db = getAdminDb();
  const ref = postsRef(db).doc(id);
  return db.runTransaction(async (tx) => {
    const [snap, task] = await tx.getAll(ref, db.collection(TASKS_COLLECTION).doc(analysisTaskId(id)));
    if (!snap.exists) throw new PostNotFoundError();
    const post = toPost(snap);
    if (post.status === status) return { changed: false };
    const publishedAt = status === "publicado" && !post.published_at ? new Date().toISOString() : post.published_at;
    tx.update(ref, {
      status,
      published_at: publishedAt ? Timestamp.fromDate(new Date(publishedAt)) : null,
      updated_by_name: actor.name,
      updated_at: FieldValue.serverTimestamp(),
    });
    note(tx, id, `Situação: ${postStatuses.label(post.status)} → ${postStatuses.label(status)}${status === "publicado" && !post.published_at ? ` (publicado em ${dateTimeBr(publishedAt)})` : ""}.`, actor);
    const owner = post.owner_uid ? { uid: post.owner_uid, name: post.owner_name ?? "Responsável" } : actor;
    const taskText = syncAnalysisTask(tx, db, id, { title: post.title, status, published_at: publishedAt, metrics_collected_at: post.metrics_collected_at }, task, owner, actor);
    if (taskText) note(tx, id, taskText, actor);
    return { changed: true };
  }, { maxAttempts: MAX_ATTEMPTS });
}

/** Muda a data planejada (arrastar no calendário). Post publicado não é reagendado. */
export async function reschedulePost(id: string, day: string | null, actor: Actor): Promise<{ changed: boolean }> {
  const db = getAdminDb();
  const ref = postsRef(db).doc(id);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new PostNotFoundError();
    const post = toPostRow(snap);
    if (post.status === "publicado") throw new PostPublishedError();
    if (post.planned_date === day) return { changed: false };
    tx.update(ref, { planned_date: day, updated_by_name: actor.name, updated_at: FieldValue.serverTimestamp() });
    note(tx, id, `Data planejada: ${dateBr(post.planned_date)} → ${dateBr(day)}.`, actor);
    return { changed: true };
  }, { maxAttempts: MAX_ATTEMPTS });
}

/** "Marcar postado": publica com data/hora e link (cria a tarefa de coletar análises). */
export async function publishPost(id: string, publishedAt: string, url: string | null, actor: Actor): Promise<{ changed: boolean }> {
  const db = getAdminDb();
  const ref = postsRef(db).doc(id);
  return db.runTransaction(async (tx) => {
    const [snap, task] = await tx.getAll(ref, db.collection(TASKS_COLLECTION).doc(analysisTaskId(id)));
    if (!snap.exists) throw new PostNotFoundError();
    const post = toPost(snap);
    const sameUrl = !url || url === post.url;
    if (post.status === "publicado" && post.published_at === publishedAt && sameUrl) return { changed: false };
    tx.update(ref, {
      status: "publicado",
      published_at: Timestamp.fromDate(new Date(publishedAt)),
      ...(url ? { url } : {}),
      updated_by_name: actor.name,
      updated_at: FieldValue.serverTimestamp(),
    });
    const late = post.planned_date && brDay(publishedAt) > post.planned_date ? ` (planejado para ${dateBr(post.planned_date)})` : "";
    note(tx, id, `Marcado como postado em ${dateTimeBr(publishedAt)}${late}${url && url !== post.url ? ` · link: ${url}` : ""}.`, actor);
    const owner = post.owner_uid ? { uid: post.owner_uid, name: post.owner_name ?? "Responsável" } : actor;
    const taskText = syncAnalysisTask(tx, db, id, { title: post.title, status: "publicado", published_at: publishedAt, metrics_collected_at: post.metrics_collected_at }, task, owner, actor);
    if (taskText) note(tx, id, taskText, actor);
    return { changed: true };
  }, { maxAttempts: MAX_ATTEMPTS });
}

/** "Planejar semana": cria os rascunhos (ideia com data) que ainda não existem. Ids fixos → idempotente. */
export async function planWeek(drafts: { id: string; channel_id: string; day: string; content_type: MarketingPost["content_type"]; title: string }[], owner: Actor, actor: Actor): Promise<number> {
  if (!drafts.length) return 0;
  const db = getAdminDb();
  return db.runTransaction(async (tx) => {
    const channelIds = [...new Set(drafts.map((d) => d.channel_id))];
    const snaps = await tx.getAll(...drafts.map((d) => postsRef(db).doc(d.id)), ...channelIds.map((c) => db.collection(MKT_CHANNELS_COLLECTION).doc(c)));
    const existing = new Set(snaps.slice(0, drafts.length).filter((s) => s.exists).map((s) => s.id));
    const channelsOk = new Set(snaps.slice(drafts.length).filter((s) => s.exists).map((s) => s.id));
    let created = 0;
    const now = FieldValue.serverTimestamp();
    for (const d of drafts) {
      if (existing.has(d.id) || !channelsOk.has(d.channel_id)) continue;
      tx.create(postsRef(db).doc(d.id), {
        channel_id: d.channel_id,
        campaign_id: null,
        title: d.title,
        status: "ideia",
        content_type: d.content_type,
        pillar: null,
        hook: null,
        script: null,
        caption: null,
        cta: null,
        hashtags: null,
        planned_date: d.day,
        published_at: null,
        url: null,
        owner_uid: owner.uid,
        owner_name: owner.name,
        metrics: emptyMetrics(),
        extra_metrics: {},
        insights: null,
        metrics_collected_at: null,
        source_post_id: null,
        auto_planned: true,
        created_by_uid: actor.uid,
        created_by_name: actor.name,
        created_at: now,
        updated_by_name: actor.name,
        updated_at: now,
      });
      note(tx, d.id, `Rascunho criado pelo “Planejar semana” para ${dateBr(d.day)} (${postContentTypes.label(d.content_type)}).`, actor);
      created++;
    }
    return created;
  }, { maxAttempts: MAX_ATTEMPTS });
}

/** Salva as análises (uma coleta, editável). A primeira vez conclui a tarefa de coleta. */
export async function savePostMetrics(id: string, data: MetricsData, actor: Actor): Promise<{ changed: boolean; task_done: boolean }> {
  const db = getAdminDb();
  const ref = postsRef(db).doc(id);
  return db.runTransaction(async (tx) => {
    const [snap, task] = await tx.getAll(ref, db.collection(TASKS_COLLECTION).doc(analysisTaskId(id)));
    if (!snap.exists) throw new PostNotFoundError();
    const post = toPost(snap);
    if (post.status !== "publicado") throw new PostNotPublishedError();
    const channel = post.channel_id ? await tx.get(db.collection(MKT_CHANNELS_COLLECTION).doc(post.channel_id)) : null;
    const defs = channel?.exists ? toChannel(channel).extra_metrics : [];
    const first = !post.metrics_collected_at;
    const lines: string[] = [];
    const show = (v: number | null) => (v === null ? "—" : intFmt.format(v));
    for (const m of POST_METRICS) {
      const a = post.metrics[m.key];
      const b = data.metrics[m.key];
      if (a === b) continue;
      lines.push(first ? `${m.label}: ${show(b)}` : `${m.label}: ${show(a)} → ${show(b)}`);
    }
    for (const d of defs) {
      const a = post.extra_metrics[d.id] ?? null;
      const b = data.extra[d.id] ?? null;
      if (a === b) continue;
      lines.push(first ? `${d.label}: ${formatExtraValue(b, d.format)}` : `${d.label}: ${formatExtraValue(a, d.format)} → ${formatExtraValue(b, d.format)}`);
    }
    if ((post.insights ?? "") !== (data.insights ?? "")) lines.push(first ? "Aprendizados anotados" : "Aprendizados alterados");
    if (!lines.length && !first) return { changed: false, task_done: false };
    const now = FieldValue.serverTimestamp();
    tx.update(ref, {
      metrics: data.metrics,
      // Mantém valores de métricas extras removidas do canal (não aparecem, mas não se perdem).
      extra_metrics: { ...post.extra_metrics, ...data.extra },
      insights: data.insights,
      ...(first ? { metrics_collected_at: now } : {}),
      metrics_updated_at: now,
      updated_by_name: actor.name,
      updated_at: now,
    });
    const taskOpen = task.exists && task.get("done") !== true;
    if (taskOpen) tx.update(task.ref, { done: true, done_at: now, updated_at: now });
    note(tx, id, `${first ? "Análises registradas" : "Análises alteradas"}: ${lines.join(" · ") || "sem números"}${taskOpen ? "\nTarefa “Coletar análises” concluída." : ""}`, actor);
    return { changed: true, task_done: taskOpen };
  }, { maxAttempts: MAX_ATTEMPTS });
}

/** Copia o conteúdo do post como IDEIA em outro canal (sem data, link nem análises). */
export async function duplicatePost(id: string, targetChannelId: string, actor: Actor, requestId: string): Promise<{ id: string }> {
  const db = getAdminDb();
  const ref = postsRef(db).doc(`p_${requestId}`);
  const sourceRef = postsRef(db).doc(id);
  return db.runTransaction(async (tx) => {
    const [existing, source, target] = await tx.getAll(ref, sourceRef, db.collection(MKT_CHANNELS_COLLECTION).doc(targetChannelId));
    if (existing.exists) return { id: ref.id };
    if (!source.exists) throw new PostNotFoundError();
    if (!target.exists) throw new PostChannelNotFoundError();
    const p = toPost(source);
    const sourceChannel = p.channel_id ? await tx.get(db.collection(MKT_CHANNELS_COLLECTION).doc(p.channel_id)) : null;
    const now = FieldValue.serverTimestamp();
    tx.create(ref, {
      channel_id: targetChannelId,
      campaign_id: p.campaign_id,
      title: p.title,
      status: "ideia",
      content_type: p.content_type,
      pillar: p.pillar,
      hook: p.hook,
      script: p.script,
      caption: p.caption,
      cta: p.cta,
      hashtags: p.hashtags,
      planned_date: null,
      published_at: null,
      url: null,
      owner_uid: p.owner_uid,
      owner_name: p.owner_name,
      metrics: emptyMetrics(),
      extra_metrics: {},
      insights: null,
      metrics_collected_at: null,
      source_post_id: id,
      created_by_uid: actor.uid,
      created_by_name: actor.name,
      created_at: now,
      updated_by_name: actor.name,
      updated_at: now,
    });
    const from = sourceChannel?.exists ? toChannel(sourceChannel).name : "outro canal";
    note(tx, ref.id, `Post criado como ideia a partir de “${p.title}” (${from}).`, actor);
    note(tx, id, `Duplicado como ideia em ${toChannel(target).name}.`, actor);
    return { id: ref.id };
  }, { maxAttempts: MAX_ATTEMPTS });
}

/** Exclui um post que NÃO foi publicado (ideia, rascunho, descartado), com o histórico dele. */
export async function deletePost(id: string): Promise<{ channel_id: string }> {
  const db = getAdminDb();
  const ref = postsRef(db).doc(id);
  const channelId = await db.runTransaction(async (tx) => {
    const [snap, task] = await tx.getAll(ref, db.collection(TASKS_COLLECTION).doc(analysisTaskId(id)));
    if (!snap.exists) throw new PostNotFoundError();
    const post = toPostRow(snap);
    if (post.status === "publicado") throw new PostPublishedError();
    if (task.exists && task.get("done") !== true) tx.delete(task.ref);
    tx.delete(ref);
    return post.channel_id;
  }, { maxAttempts: MAX_ATTEMPTS });
  const notes = await ref.collection(NOTES_SUBCOLLECTION).limit(450).get();
  if (!notes.empty) {
    const batch = db.batch();
    notes.docs.forEach((n) => batch.delete(n.ref));
    await batch.commit();
  }
  return { channel_id: channelId };
}
