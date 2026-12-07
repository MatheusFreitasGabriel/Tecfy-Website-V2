import { listConversations } from "@/lib/admin/ai/conversations";
import { crmResponses, guardRead } from "@/lib/admin/crm/routeHelpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Histórico de conversas do usuário logado (as mais recentes primeiro). */
export async function GET(request: Request) {
  const session = await guardRead(request);
  if (session instanceof Response) return session;
  try {
    return Response.json({ conversations: await listConversations(session.uid) });
  } catch (error) {
    console.error("ai conversations list error", error instanceof Error ? error.message : "unknown");
    return crmResponses.internal();
  }
}
