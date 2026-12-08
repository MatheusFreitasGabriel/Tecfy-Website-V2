import { CRM_TAGS, invalidateCrm } from "@/lib/admin/crm/cache";
import { guardedWrite, validId } from "@/lib/admin/crm/dealRoutes";
import { brazilDayKey } from "@/lib/admin/crm/campaignMetrics";
import { crmResponses } from "@/lib/admin/crm/routeHelpers";
import { ChannelNotFoundError, FollowerNotFoundError, deleteFollowers, saveFollowers } from "@/lib/admin/marketing/channels";
import { validateFollowerForm, type FollowerForm } from "@/lib/admin/marketing/marketingValidation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ENTRY_ID = /^[A-Za-z0-9_-]{1,128}_\d{4}-\d{2}-\d{2}$/;

/** Registra seguidores: `{ channel_id, entry: FollowerForm }` → { entry }. Mesmo dia substitui. */
export async function POST(request: Request) {
  const guard = await guardedWrite(request, 4096);
  if (guard instanceof Response) return guard;
  const { body, actor } = guard;
  if (typeof body.channel_id !== "string" || !validId(body.channel_id)) return crmResponses.invalid();
  const parsed = validateFollowerForm((body.entry ?? {}) as Partial<FollowerForm>, brazilDayKey(Date.now()));
  if (!parsed.ok) return Response.json({ error: "invalid_input", fields: parsed.errors }, { status: 400 });
  try {
    const entry = await saveFollowers(body.channel_id, parsed.value, actor);
    invalidateCrm(CRM_TAGS.marketing);
    return Response.json({ entry });
  } catch (error) {
    if (error instanceof ChannelNotFoundError) return crmResponses.notFound();
    console.error("mkt save followers error", error instanceof Error ? error.message : "unknown");
    return crmResponses.internal();
  }
}

/** Remove um registro: `{ id }`. */
export async function DELETE(request: Request) {
  const guard = await guardedWrite(request, 1024);
  if (guard instanceof Response) return guard;
  const id = guard.body.id;
  if (typeof id !== "string" || !ENTRY_ID.test(id)) return crmResponses.invalid();
  try {
    await deleteFollowers(id);
    invalidateCrm(CRM_TAGS.marketing);
    return Response.json({ deleted: true });
  } catch (error) {
    if (error instanceof FollowerNotFoundError) return crmResponses.notFound();
    console.error("mkt delete followers error", error instanceof Error ? error.message : "unknown");
    return crmResponses.internal();
  }
}
