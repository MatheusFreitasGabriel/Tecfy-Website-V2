import { MemoryLimitError, addMemory, cleanMemoryText, listMemories } from "@/lib/admin/ai/memories";
import { crmResponses, guardRead } from "@/lib/admin/crm/routeHelpers";
import { readGuardedJson } from "@/lib/admin/requestContext";
import { getAdminSession } from "@/lib/admin/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Memórias do próprio usuário. */
export async function GET(request: Request) {
  const session = await guardRead(request);
  if (session instanceof Response) return session;
  try {
    return Response.json({ memories: await listMemories(session.uid) });
  } catch (error) {
    console.error("ai memories list error", error instanceof Error ? error.message : "unknown");
    return crmResponses.internal();
  }
}

/** `{ text }` → cria uma memória manual. 409 `limit` acima de 50. */
export async function POST(request: Request) {
  const body = await readGuardedJson(request);
  if (body instanceof Response) return body;
  const text = cleanMemoryText(body.text);
  if (!text) return crmResponses.invalid();
  const session = await getAdminSession();
  if (!session) return crmResponses.unauthorized();
  try {
    return Response.json({ memory: await addMemory(session.uid, text, "manual") }, { status: 201 });
  } catch (error) {
    if (error instanceof MemoryLimitError) return Response.json({ error: "limit" }, { status: 409 });
    console.error("ai memories add error", error instanceof Error ? error.message : "unknown");
    return crmResponses.internal();
  }
}
