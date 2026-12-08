import { CRM_TAGS, getCachedMarketing, invalidateCrm } from "@/lib/admin/crm/cache";
import { guardedWrite } from "@/lib/admin/crm/dealRoutes";
import { brazilDayKey } from "@/lib/admin/crm/campaignMetrics";
import { isValidDay } from "@/lib/admin/crm/campaignValidation";
import { crmResponses } from "@/lib/admin/crm/routeHelpers";
import { weekStart } from "@/lib/admin/marketing/marketingMetrics";
import { planWeekDrafts } from "@/lib/admin/marketing/marketingSchedule";
import { planWeek } from "@/lib/admin/marketing/posts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * "Planejar semana": `{ week: "AAAA-MM-DD" (segunda), preview?: true }`.
 * Prévia → { drafts: [{ channel_id, day, content_type }] }; senão cria os rascunhos → { created }.
 */
export async function POST(request: Request) {
  const guard = await guardedWrite(request, 1024);
  if (guard instanceof Response) return guard;
  const { body, actor } = guard;
  const week = body.week;
  if (typeof week !== "string" || !isValidDay(week) || weekStart(week) !== week) return crmResponses.invalid();
  const today = brazilDayKey(Date.now());
  if (week < weekStart(today)) return Response.json({ error: "past_week" }, { status: 409 });
  try {
    const { channels, posts } = await getCachedMarketing();
    const drafts = planWeekDrafts(channels, posts, week, today);
    if (body.preview === true) return Response.json({ drafts: drafts.map(({ channel_id, day, content_type }) => ({ channel_id, day, content_type })) });
    const created = await planWeek(drafts, actor, actor);
    if (created) invalidateCrm(CRM_TAGS.marketing);
    return Response.json({ created });
  } catch (error) {
    console.error("mkt plan week error", error instanceof Error ? error.message : "unknown");
    return crmResponses.internal();
  }
}
