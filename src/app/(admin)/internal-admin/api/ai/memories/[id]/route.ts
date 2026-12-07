import { cleanMemoryText, deleteMemory, updateMemory } from "@/lib/admin/ai/memories";
import { crmResponses, isDocId } from "@/lib/admin/crm/routeHelpers";
import { guardAdminRequest, readGuardedJson } from "@/lib/admin/requestContext";
import { getAdminSession } from "@/lib/admin/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** `{ text }` → edita a memória. */
export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params;
  if (!isDocId(id)) return crmResponses.notFound();
  const body = await readGuardedJson(request);
  if (body instanceof Response) return body;
  const text = cleanMemoryText(body.text);
  if (!text) return crmResponses.invalid();
  const session = await getAdminSession();
  if (!session) return crmResponses.unauthorized();
  try {
    return (await updateMemory(session.uid, id, text)) ? Response.json({ ok: true }) : crmResponses.notFound();
  } catch (error) {
    console.error("ai memory update error", error instanceof Error ? error.message : "unknown");
    return crmResponses.internal();
  }
}

export async function DELETE(request: Request, { params }: Context) {
  const { id } = await params;
  if (!isDocId(id)) return crmResponses.notFound();
  const blocked = await guardAdminRequest(request);
  if (blocked) return blocked;
  const session = await getAdminSession();
  if (!session) return crmResponses.unauthorized();
  try {
    await deleteMemory(session.uid, id);
    return Response.json({ ok: true });
  } catch (error) {
    console.error("ai memory delete error", error instanceof Error ? error.message : "unknown");
    return crmResponses.internal();
  }
}
