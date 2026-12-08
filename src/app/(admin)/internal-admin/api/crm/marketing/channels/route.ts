import { CRM_TAGS, invalidateCrm } from "@/lib/admin/crm/cache";
import { guardedWrite } from "@/lib/admin/crm/dealRoutes";
import { crmResponses } from "@/lib/admin/crm/routeHelpers";
import { createChannel } from "@/lib/admin/marketing/channels";
import { MKT_MAX_BYTES, validateChannelForm, type ChannelForm } from "@/lib/admin/marketing/marketingValidation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Cria um canal: `{ request_id, channel: ChannelForm }` → 201 { id } · 400 { fields }. */
export async function POST(request: Request) {
  const guard = await guardedWrite(request, MKT_MAX_BYTES);
  if (guard instanceof Response) return guard;
  const { body, actor } = guard;
  if (typeof body.request_id !== "string" || !UUID.test(body.request_id)) return crmResponses.invalid();
  const parsed = validateChannelForm((body.channel ?? {}) as Partial<ChannelForm>);
  if (!parsed.ok) return Response.json({ error: "invalid_input", fields: parsed.errors }, { status: 400 });
  try {
    const result = await createChannel(parsed.value, actor, body.request_id.toLowerCase());
    if (result.created) invalidateCrm(CRM_TAGS.marketing);
    return Response.json({ id: result.id }, { status: 201 });
  } catch (error) {
    console.error("mkt create channel error", error instanceof Error ? error.message : "unknown");
    return crmResponses.internal();
  }
}
