import { getAiSettings } from "@/lib/admin/ai/settings";
import { getUsage } from "@/lib/admin/ai/usage";
import { crmResponses, guardRead } from "@/lib/admin/crm/routeHelpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Gasto de hoje e do mês (R$) e o limite em vigor. */
export async function GET(request: Request) {
  const session = await guardRead(request);
  if (session instanceof Response) return session;
  try {
    const settings = await getAiSettings(session.uid);
    return Response.json({ usage: await getUsage(session.uid, settings) });
  } catch (error) {
    console.error("ai usage error", error instanceof Error ? error.message : "unknown");
    return crmResponses.internal();
  }
}
