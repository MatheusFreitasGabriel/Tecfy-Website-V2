import { CRM_TAGS, getCachedAdmins, invalidateCrm } from "@/lib/admin/crm/cache";
import { guardedWrite } from "@/lib/admin/crm/dealRoutes";
import { CAMPAIGN_MAX_BYTES, validateCampaignForm, type CampaignForm } from "@/lib/admin/crm/campaignValidation";
import { SlugTakenError, createCampaign } from "@/lib/admin/crm/campaigns";
import { crmResponses } from "@/lib/admin/crm/routeHelpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Cria uma campanha: `{ request_id (UUID), campaign: CampaignForm }`. Idempotente pelo request_id.
 * Resposta: 201 { id } · 400 { fields } · 401 · 409 slug_taken.
 */
export async function POST(request: Request) {
  const guard = await guardedWrite(request, CAMPAIGN_MAX_BYTES);
  if (guard instanceof Response) return guard;
  const { body, actor } = guard;
  if (typeof body.request_id !== "string" || !UUID.test(body.request_id)) return crmResponses.invalid();
  const admins = await getCachedAdmins();
  const parsed = validateCampaignForm((body.campaign ?? {}) as Partial<CampaignForm>, admins.map((a) => a.uid));
  if (!parsed.ok) return Response.json({ error: "invalid_input", fields: parsed.errors }, { status: 400 });
  const owner = parsed.value.owner_uid ? admins.find((a) => a.uid === parsed.value.owner_uid) : null;
  try {
    const result = await createCampaign({ ...parsed.value, owner_name: owner?.name ?? null }, actor, body.request_id.toLowerCase());
    if (result.created) invalidateCrm(CRM_TAGS.campaigns);
    return Response.json({ id: result.id }, { status: 201 });
  } catch (error) {
    if (error instanceof SlugTakenError) return Response.json({ error: "slug_taken", fields: { slug: "Este código já é de outra campanha." } }, { status: 409 });
    console.error("crm create campaign error", error instanceof Error ? error.message : "unknown");
    return crmResponses.internal();
  }
}
