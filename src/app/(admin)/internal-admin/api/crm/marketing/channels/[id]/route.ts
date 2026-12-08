import { CRM_TAGS, invalidateCrm } from "@/lib/admin/crm/cache";
import { guardedWrite, validId } from "@/lib/admin/crm/dealRoutes";
import { crmResponses } from "@/lib/admin/crm/routeHelpers";
import { ChannelInUseError, ChannelNotFoundError, deleteChannel, setChannelArchived, setChannelSchedule, updateChannel } from "@/lib/admin/marketing/channels";
import { MKT_MAX_BYTES, validateChannelForm, validateSchedule, type ChannelForm } from "@/lib/admin/marketing/marketingValidation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

function errorResponse(error: unknown, label: string): Response {
  if (error instanceof ChannelNotFoundError) return crmResponses.notFound();
  if (error instanceof ChannelInUseError) return Response.json({ error: "channel_in_use" }, { status: 409 });
  console.error(`mkt ${label} error`, error instanceof Error ? error.message : "unknown");
  return crmResponses.internal();
}

/** `{ channel: ChannelForm }` (cadastro), `{ archived: boolean }` ou `{ schedule }` (meta de frequência; null = sem meta). */
export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params;
  if (!validId(id)) return crmResponses.notFound();
  const guard = await guardedWrite(request, MKT_MAX_BYTES);
  if (guard instanceof Response) return guard;
  const { body, actor } = guard;
  try {
    if (typeof body.archived === "boolean") {
      await setChannelArchived(id, body.archived, actor);
    } else if ("schedule" in body) {
      const parsed = body.schedule === null ? ({ ok: true, value: null } as const) : validateSchedule(body.schedule);
      if (!parsed.ok) return Response.json({ error: "invalid_input", fields: parsed.errors }, { status: 400 });
      await setChannelSchedule(id, parsed.value, actor);
    } else {
      const parsed = validateChannelForm((body.channel ?? {}) as Partial<ChannelForm>);
      if (!parsed.ok) return Response.json({ error: "invalid_input", fields: parsed.errors }, { status: 400 });
      await updateChannel(id, parsed.value, actor);
    }
    invalidateCrm(CRM_TAGS.marketing);
    return Response.json({ changed: true });
  } catch (error) {
    return errorResponse(error, "update channel");
  }
}

/** Exclui um canal sem posts. Com posts: 409 channel_in_use (arquive). */
export async function DELETE(request: Request, { params }: Context) {
  const { id } = await params;
  if (!validId(id)) return crmResponses.notFound();
  const guard = await guardedWrite(request, 1024);
  if (guard instanceof Response) return guard;
  try {
    await deleteChannel(id);
    invalidateCrm(CRM_TAGS.marketing);
    return Response.json({ deleted: true });
  } catch (error) {
    return errorResponse(error, "delete channel");
  }
}
