import { setMessageFeedback } from "@/lib/admin/ai/conversations";
import { crmResponses, isDocId } from "@/lib/admin/crm/routeHelpers";
import { readGuardedJson } from "@/lib/admin/requestContext";
import { getAdminSession } from "@/lib/admin/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** 👍/👎 numa resposta: `{ message_id, value: "up" | "down" | null }`. */
export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  if (!isDocId(id)) return crmResponses.notFound();
  const body = await readGuardedJson(request);
  if (body instanceof Response) return body;
  const { message_id: messageId, value } = body;
  if (typeof messageId !== "string" || !/^\d{6}$/.test(messageId) || (value !== "up" && value !== "down" && value !== null)) return crmResponses.invalid();
  const session = await getAdminSession();
  if (!session) return crmResponses.unauthorized();
  try {
    return (await setMessageFeedback(session.uid, id, messageId, value)) ? Response.json({ ok: true }) : crmResponses.notFound();
  } catch (error) {
    console.error("ai feedback error", error instanceof Error ? error.message : "unknown");
    return crmResponses.internal();
  }
}
