import { CRM_TAGS, invalidateCrm } from "@/lib/admin/crm/cache";
import { guardedWrite } from "@/lib/admin/crm/dealRoutes";
import { crmResponses } from "@/lib/admin/crm/routeHelpers";
import { SpecialDateNotFoundError, createSpecialDate, deleteSpecialDate } from "@/lib/admin/marketing/dates";
import { validateSpecialDate, type SpecialDateForm } from "@/lib/admin/marketing/marketingValidation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Nova data especial: `{ date: SpecialDateForm }` → { date }. */
export async function POST(request: Request) {
  const guard = await guardedWrite(request, 4096);
  if (guard instanceof Response) return guard;
  const parsed = validateSpecialDate((guard.body.date ?? {}) as Partial<SpecialDateForm>);
  if (!parsed.ok) return Response.json({ error: "invalid_input", fields: parsed.errors }, { status: 400 });
  try {
    const date = await createSpecialDate(parsed.value, guard.actor);
    invalidateCrm(CRM_TAGS.marketing);
    return Response.json({ date }, { status: 201 });
  } catch (error) {
    console.error("mkt create date error", error instanceof Error ? error.message : "unknown");
    return crmResponses.internal();
  }
}

/** Remove uma data especial: `{ id }`. */
export async function DELETE(request: Request) {
  const guard = await guardedWrite(request, 1024);
  if (guard instanceof Response) return guard;
  const id = guard.body.id;
  if (typeof id !== "string" || !/^d_[A-Za-z0-9-]{1,64}$/.test(id)) return crmResponses.invalid();
  try {
    await deleteSpecialDate(id);
    invalidateCrm(CRM_TAGS.marketing);
    return Response.json({ deleted: true });
  } catch (error) {
    if (error instanceof SpecialDateNotFoundError) return crmResponses.notFound();
    console.error("mkt delete date error", error instanceof Error ? error.message : "unknown");
    return crmResponses.internal();
  }
}
