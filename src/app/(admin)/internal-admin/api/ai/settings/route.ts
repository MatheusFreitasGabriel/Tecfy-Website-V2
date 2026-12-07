import { getAiSettings, parseSettingsPatch, updateAiSettings } from "@/lib/admin/ai/settings";
import { serverLimits } from "@/lib/admin/ai/usage";
import { crmResponses, guardRead } from "@/lib/admin/crm/routeHelpers";
import { readGuardedJson } from "@/lib/admin/requestContext";
import { getAdminSession } from "@/lib/admin/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await guardRead(request);
  if (session instanceof Response) return session;
  try {
    return Response.json({ settings: await getAiSettings(session.uid), server_limits: serverLimits() });
  } catch (error) {
    console.error("ai settings get error", error instanceof Error ? error.message : "unknown");
    return crmResponses.internal();
  }
}

/** Atualiza as configurações. Os limites (dia/semana/mês) nunca passam dos tetos do servidor. */
export async function PATCH(request: Request) {
  const body = await readGuardedJson(request, 8 * 1024);
  if (body instanceof Response) return body;
  const patch = parseSettingsPatch(body);
  if (!patch) return crmResponses.invalid();
  const server = serverLimits();
  const over = (
    [
      ["daily_limit_brl", server.day],
      ["weekly_limit_brl", server.week],
      ["monthly_limit_brl", server.month],
    ] as const
  ).find(([key, max]) => typeof patch[key] === "number" && patch[key] > max);
  if (over) return Response.json({ error: "above_server_limit", field: over[0], max: over[1] }, { status: 400 });
  const session = await getAdminSession();
  if (!session) return crmResponses.unauthorized();
  try {
    return Response.json({ settings: await updateAiSettings(session.uid, patch) });
  } catch (error) {
    console.error("ai settings patch error", error instanceof Error ? error.message : "unknown");
    return crmResponses.internal();
  }
}
