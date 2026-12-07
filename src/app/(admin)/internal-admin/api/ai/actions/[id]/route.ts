import { ActionNotFoundError, decideAction } from "@/lib/admin/ai/actions";
import { crmResponses, isDocId } from "@/lib/admin/crm/routeHelpers";
import { readGuardedJson } from "@/lib/admin/requestContext";
import { getAdminProfile, getAdminSession } from "@/lib/admin/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

type Context = { params: Promise<{ id: string }> };

/**
 * Cartão de confirmação do assistente: `{ decision: "confirm" | "reject" }`.
 * Só o dono da proposta (o caminho no Firestore é por uid). Só a primeira decisão vale.
 * Resposta: 200 { action } · 400 · 401 · 404 · 500.
 */
export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  if (!isDocId(id)) return crmResponses.notFound();
  const body = await readGuardedJson(request);
  if (body instanceof Response) return body;
  if (body.decision !== "confirm" && body.decision !== "reject") return crmResponses.invalid();
  const session = await getAdminSession();
  if (!session) return crmResponses.unauthorized();
  try {
    const profile = await getAdminProfile(session);
    const actor = { uid: session.uid, name: profile.name ?? profile.email ?? session.uid };
    const action = await decideAction(session.uid, id, body.decision, actor, profile.email ?? null);
    return Response.json({ action });
  } catch (error) {
    if (error instanceof ActionNotFoundError) return crmResponses.notFound();
    console.error("ai action decide error", error instanceof Error ? error.message : "unknown");
    return crmResponses.internal();
  }
}
