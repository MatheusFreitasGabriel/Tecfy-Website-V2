import { CRM_TAGS, getCachedAdmins, invalidateCrm } from "@/lib/admin/crm/cache";
import { guardedWrite, validId } from "@/lib/admin/crm/dealRoutes";
import { crmResponses } from "@/lib/admin/crm/routeHelpers";
import { MKT_MAX_BYTES, validatePostForm, type PostForm } from "@/lib/admin/marketing/marketingValidation";
import { PostCampaignNotFoundError, PostChannelNotFoundError, createPost } from "@/lib/admin/marketing/posts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Cria um post no canal: `{ request_id, channel_id, post: PostForm }` → 201 { id }.
 * Publicado já cria a tarefa "Coletar análises" (14 dias depois).
 */
export async function POST(request: Request) {
  const guard = await guardedWrite(request, MKT_MAX_BYTES);
  if (guard instanceof Response) return guard;
  const { body, actor } = guard;
  if (typeof body.request_id !== "string" || !UUID.test(body.request_id)) return crmResponses.invalid();
  if (typeof body.channel_id !== "string" || !validId(body.channel_id)) return crmResponses.invalid();
  const admins = await getCachedAdmins();
  const parsed = validatePostForm((body.post ?? {}) as Partial<PostForm>, admins.map((a) => a.uid));
  if (!parsed.ok) return Response.json({ error: "invalid_input", fields: parsed.errors }, { status: 400 });
  const owner = admins.find((a) => a.uid === parsed.value.owner_uid);
  try {
    const result = await createPost(body.channel_id, parsed.value, owner ? { uid: owner.uid, name: owner.name } : null, actor, body.request_id.toLowerCase());
    if (result.created) invalidateCrm(CRM_TAGS.marketing, CRM_TAGS.tasks);
    return Response.json({ id: result.id }, { status: 201 });
  } catch (error) {
    if (error instanceof PostChannelNotFoundError) return crmResponses.notFound();
    if (error instanceof PostCampaignNotFoundError) return Response.json({ error: "invalid_input", fields: { campaign_id: "Esta campanha não existe mais." } }, { status: 400 });
    console.error("mkt create post error", error instanceof Error ? error.message : "unknown");
    return crmResponses.internal();
  }
}
