import { CRM_TAGS, getCachedAdmins, getCachedMarketing, invalidateCrm } from "@/lib/admin/crm/cache";
import { guardedWrite, validId } from "@/lib/admin/crm/dealRoutes";
import { postStatuses } from "@/lib/admin/crm/options";
import { crmResponses } from "@/lib/admin/crm/routeHelpers";
import { isValidDay } from "@/lib/admin/crm/campaignValidation";
import { MKT_MAX_BYTES, validateMetricsForm, validatePostForm, validatePublishForm, type MetricsForm, type PostForm, type PublishForm } from "@/lib/admin/marketing/marketingValidation";
import {
  PostCampaignNotFoundError,
  PostChannelNotFoundError,
  PostNotFoundError,
  PostNotPublishedError,
  PostPublishedError,
  deletePost,
  duplicatePost,
  publishPost,
  reschedulePost,
  savePostMetrics,
  setPostStatus,
  updatePost,
} from "@/lib/admin/marketing/posts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function errorResponse(error: unknown, label: string): Response {
  if (error instanceof PostNotFoundError) return crmResponses.notFound();
  if (error instanceof PostChannelNotFoundError) return Response.json({ error: "channel_not_found" }, { status: 404 });
  if (error instanceof PostCampaignNotFoundError) return Response.json({ error: "invalid_input", fields: { campaign_id: "Esta campanha não existe mais." } }, { status: 400 });
  if (error instanceof PostNotPublishedError) return Response.json({ error: "not_published" }, { status: 409 });
  if (error instanceof PostPublishedError) return Response.json({ error: "post_published" }, { status: 409 });
  console.error(`mkt ${label} error`, error instanceof Error ? error.message : "unknown");
  return crmResponses.internal();
}

/**
 * Um destes corpos:
 *  - `{ post: PostForm }`                    → conteúdo (registro do que mudou; ajusta a tarefa de coleta);
 *  - `{ status }`                            → só a situação (quadro de produção);
 *  - `{ metrics: MetricsForm }`              → análises (a primeira vez conclui a tarefa);
 *  - `{ duplicate: { channel_id, request_id } }` → copia como ideia em outro canal → { id };
 *  - `{ planned_date: "AAAA-MM-DD" | null }`  → reagenda (arrastar no calendário);
 *  - `{ publish: { date, time, url } }`      → marcar postado.
 */
export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params;
  if (!validId(id)) return crmResponses.notFound();
  const guard = await guardedWrite(request, MKT_MAX_BYTES);
  if (guard instanceof Response) return guard;
  const { body, actor } = guard;
  try {
    if (typeof body.status === "string") {
      if (!postStatuses.is(body.status)) return crmResponses.invalid();
      const result = await setPostStatus(id, body.status, actor);
      if (result.changed) invalidateCrm(CRM_TAGS.marketing, CRM_TAGS.tasks);
      return Response.json(result);
    }
    if (body.metrics && typeof body.metrics === "object") {
      const { channels, posts } = await getCachedMarketing();
      const row = posts.find((p) => p.id === id);
      const defs = channels.find((c) => c.id === row?.channel_id)?.extra_metrics ?? [];
      const parsed = validateMetricsForm(body.metrics as Partial<MetricsForm>, defs);
      if (!parsed.ok) return Response.json({ error: "invalid_input", fields: parsed.errors }, { status: 400 });
      const result = await savePostMetrics(id, parsed.value, actor);
      if (result.changed) invalidateCrm(CRM_TAGS.marketing, result.task_done ? CRM_TAGS.tasks : null);
      return Response.json(result);
    }
    if ("planned_date" in body) {
      const day = body.planned_date;
      if (day !== null && (typeof day !== "string" || !isValidDay(day))) return crmResponses.invalid();
      const result = await reschedulePost(id, day as string | null, actor);
      if (result.changed) invalidateCrm(CRM_TAGS.marketing);
      return Response.json(result);
    }
    if (body.publish && typeof body.publish === "object") {
      const parsed = validatePublishForm(body.publish as Partial<PublishForm>, new Date().toISOString());
      if (!parsed.ok) return Response.json({ error: "invalid_input", fields: parsed.errors }, { status: 400 });
      const result = await publishPost(id, parsed.value.published_at, parsed.value.url, actor);
      if (result.changed) invalidateCrm(CRM_TAGS.marketing, CRM_TAGS.tasks);
      return Response.json(result);
    }
    if (body.duplicate && typeof body.duplicate === "object") {
      const d = body.duplicate as Record<string, unknown>;
      if (typeof d.channel_id !== "string" || !validId(d.channel_id) || typeof d.request_id !== "string" || !UUID.test(d.request_id)) return crmResponses.invalid();
      const result = await duplicatePost(id, d.channel_id, actor, d.request_id.toLowerCase());
      invalidateCrm(CRM_TAGS.marketing);
      return Response.json({ changed: true, id: result.id });
    }
    const admins = await getCachedAdmins();
    const parsed = validatePostForm((body.post ?? {}) as Partial<PostForm>, admins.map((a) => a.uid));
    if (!parsed.ok) return Response.json({ error: "invalid_input", fields: parsed.errors }, { status: 400 });
    const owner = admins.find((a) => a.uid === parsed.value.owner_uid);
    const result = await updatePost(id, parsed.value, owner ? { uid: owner.uid, name: owner.name } : null, actor);
    if (result.changed) invalidateCrm(CRM_TAGS.marketing, CRM_TAGS.tasks);
    return Response.json(result);
  } catch (error) {
    return errorResponse(error, "update post");
  }
}

/** Exclui um post não publicado (ideia, rascunho, descartado). Publicado: 409 post_published. */
export async function DELETE(request: Request, { params }: Context) {
  const { id } = await params;
  if (!validId(id)) return crmResponses.notFound();
  const guard = await guardedWrite(request, 1024);
  if (guard instanceof Response) return guard;
  try {
    const result = await deletePost(id);
    invalidateCrm(CRM_TAGS.marketing, CRM_TAGS.tasks);
    return Response.json({ deleted: true, channel_id: result.channel_id });
  } catch (error) {
    return errorResponse(error, "delete post");
  }
}
