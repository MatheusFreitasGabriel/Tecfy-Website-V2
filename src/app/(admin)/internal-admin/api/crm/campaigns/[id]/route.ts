import { CRM_TAGS, getCachedAdmins, invalidateCrm } from "@/lib/admin/crm/cache";
import { adminByUid, guardedWrite, validId } from "@/lib/admin/crm/dealRoutes";
import {
  CAMPAIGN_MAX_BYTES,
  validateCampaignForm,
  validateExpense,
  validateLink,
  type CampaignForm,
  type ExpenseForm,
  type LinkForm,
} from "@/lib/admin/crm/campaignValidation";
import {
  CAMPAIGN_STATUS_ACTIONS,
  CampaignInUseError,
  CampaignLimitError,
  CampaignNotFoundError,
  ChecklistAppliedError,
  SlugTakenError,
  addExpense,
  addLink,
  applyChecklist,
  deleteCampaign,
  removeExpense,
  removeLink,
  setCampaignStatus,
  updateCampaign,
  type CampaignStatusAction,
} from "@/lib/admin/crm/campaigns";
import { brazilDayKey } from "@/lib/admin/crm/campaignMetrics";
import { crmResponses } from "@/lib/admin/crm/routeHelpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const isLocalId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v);

function errorResponse(error: unknown, label: string): Response {
  if (error instanceof CampaignNotFoundError) return crmResponses.notFound();
  if (error instanceof SlugTakenError) return Response.json({ error: "slug_taken", fields: { slug: "Este código já é de outra campanha." } }, { status: 409 });
  if (error instanceof CampaignInUseError) return Response.json({ error: "campaign_in_use" }, { status: 409 });
  if (error instanceof CampaignLimitError) return Response.json({ error: "limit_reached" }, { status: 409 });
  if (error instanceof ChecklistAppliedError) return Response.json({ error: "checklist_applied" }, { status: 409 });
  console.error(`crm ${label} error`, error instanceof Error ? error.message : "unknown");
  return crmResponses.internal();
}

/**
 * Altera a campanha. Um destes corpos:
 *  - `{ campaign: CampaignForm }`         → cadastro (registro automático com o que mudou);
 *  - `{ status: release|plan|pause|resume|cancel|archive|unarchive }`;
 *  - `{ expense: ExpenseForm }` / `{ remove_expense: id }` → gastos;
 *  - `{ link: LinkForm }` / `{ remove_link: id }`          → criativos e documentos;
 *  - `{ checklist: { assignee_uid } }`    → cria as tarefas do checklist padrão (uma vez).
 * Resposta: 200 { changed, … } · 400 { fields } · 404 · 409.
 */
export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params;
  if (!validId(id)) return crmResponses.notFound();
  const guard = await guardedWrite(request, CAMPAIGN_MAX_BYTES);
  if (guard instanceof Response) return guard;
  const { body, actor } = guard;
  try {
    if (typeof body.status === "string") {
      if (!CAMPAIGN_STATUS_ACTIONS.includes(body.status as CampaignStatusAction)) return crmResponses.invalid();
      const result = await setCampaignStatus(id, body.status as CampaignStatusAction, actor);
      if (result.changed) invalidateCrm(CRM_TAGS.campaigns);
      return Response.json(result);
    }
    if (body.expense && typeof body.expense === "object") {
      const parsed = validateExpense(body.expense as Partial<ExpenseForm>);
      if (!parsed.ok) return Response.json({ error: "invalid_input", fields: parsed.errors }, { status: 400 });
      const expense = await addExpense(id, parsed.value, actor);
      invalidateCrm(CRM_TAGS.campaigns);
      return Response.json({ changed: true, expense });
    }
    if (body.remove_expense !== undefined) {
      if (!isLocalId(body.remove_expense)) return crmResponses.invalid();
      const result = await removeExpense(id, body.remove_expense, actor);
      if (result.changed) invalidateCrm(CRM_TAGS.campaigns);
      return Response.json(result);
    }
    if (body.link && typeof body.link === "object") {
      const parsed = validateLink(body.link as Partial<LinkForm>);
      if (!parsed.ok) return Response.json({ error: "invalid_input", fields: parsed.errors }, { status: 400 });
      const link = await addLink(id, parsed.value, actor);
      invalidateCrm(CRM_TAGS.campaigns);
      return Response.json({ changed: true, link });
    }
    if (body.remove_link !== undefined) {
      if (!isLocalId(body.remove_link)) return crmResponses.invalid();
      const result = await removeLink(id, body.remove_link, actor);
      if (result.changed) invalidateCrm(CRM_TAGS.campaigns);
      return Response.json(result);
    }
    if (body.checklist && typeof body.checklist === "object") {
      const uid = (body.checklist as Record<string, unknown>).assignee_uid;
      const assignee = typeof uid === "string" ? await adminByUid(uid) : null;
      if (!assignee) return Response.json({ error: "invalid_input", fields: { assignee_uid: "Escolha o responsável." } }, { status: 400 });
      const created = await applyChecklist(id, assignee, actor, brazilDayKey(Date.now()));
      invalidateCrm(CRM_TAGS.campaigns, CRM_TAGS.tasks);
      return Response.json({ changed: true, created });
    }
    const admins = await getCachedAdmins();
    const parsed = validateCampaignForm((body.campaign ?? {}) as Partial<CampaignForm>, admins.map((a) => a.uid));
    if (!parsed.ok) return Response.json({ error: "invalid_input", fields: parsed.errors }, { status: 400 });
    const owner = parsed.value.owner_uid ? admins.find((a) => a.uid === parsed.value.owner_uid) : null;
    const result = await updateCampaign(id, { ...parsed.value, owner_name: owner?.name ?? null }, actor);
    if (result.changed) invalidateCrm(CRM_TAGS.campaigns);
    return Response.json(result);
  } catch (error) {
    return errorResponse(error, "update campaign");
  }
}

/** Exclui uma campanha que nunca teve lead. Com leads: 409 campaign_in_use (arquive). */
export async function DELETE(request: Request, { params }: Context) {
  const { id } = await params;
  if (!validId(id)) return crmResponses.notFound();
  const guard = await guardedWrite(request, 1024);
  if (guard instanceof Response) return guard;
  try {
    await deleteCampaign(id);
    invalidateCrm(CRM_TAGS.campaigns);
    return Response.json({ deleted: true });
  } catch (error) {
    return errorResponse(error, "delete campaign");
  }
}
