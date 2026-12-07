import { deleteConversation, getConversationView, updateConversation } from "@/lib/admin/ai/conversations";
import { crmResponses, guardRead, isDocId } from "@/lib/admin/crm/routeHelpers";
import { guardAdminRequest, readGuardedJson } from "@/lib/admin/requestContext";
import { getAdminSession } from "@/lib/admin/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** Uma conversa (só do próprio usuário: o caminho no Firestore já é por uid). */
export async function GET(request: Request, { params }: Context) {
  const { id } = await params;
  if (!isDocId(id)) return crmResponses.notFound();
  const session = await guardRead(request);
  if (session instanceof Response) return session;
  try {
    const view = await getConversationView(session.uid, id);
    return view ? Response.json(view) : crmResponses.notFound();
  } catch (error) {
    console.error("ai conversation get error", error instanceof Error ? error.message : "unknown");
    return crmResponses.internal();
  }
}

/** Renomear (`{ title }`) e/ou fixar (`{ pinned }`). */
export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params;
  if (!isDocId(id)) return crmResponses.notFound();
  const body = await readGuardedJson(request);
  if (body instanceof Response) return body;
  const patch: { title?: string; pinned?: boolean } = {};
  if (body.title !== undefined) {
    if (typeof body.title !== "string" || !body.title.trim() || body.title.length > 120) return crmResponses.invalid();
    patch.title = body.title.trim();
  }
  if (body.pinned !== undefined) {
    if (typeof body.pinned !== "boolean") return crmResponses.invalid();
    patch.pinned = body.pinned;
  }
  const session = await getAdminSession();
  if (!session) return crmResponses.unauthorized();
  try {
    return (await updateConversation(session.uid, id, patch)) ? Response.json({ ok: true }) : crmResponses.notFound();
  } catch (error) {
    console.error("ai conversation patch error", error instanceof Error ? error.message : "unknown");
    return crmResponses.internal();
  }
}

/** Exclui a conversa e as mensagens. */
export async function DELETE(request: Request, { params }: Context) {
  const { id } = await params;
  if (!isDocId(id)) return crmResponses.notFound();
  const blocked = await guardAdminRequest(request);
  if (blocked) return blocked;
  const session = await getAdminSession();
  if (!session) return crmResponses.unauthorized();
  try {
    return (await deleteConversation(session.uid, id)) ? Response.json({ ok: true }) : crmResponses.notFound();
  } catch (error) {
    console.error("ai conversation delete error", error instanceof Error ? error.message : "unknown");
    return crmResponses.internal();
  }
}
