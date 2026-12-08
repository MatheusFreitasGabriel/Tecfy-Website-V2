import { hasValidAdminGate } from "@/lib/admin/gate";
import { getAdminSession } from "@/lib/admin/session";
import { getCachedCampaigns, getCachedCompanyOptions, getCachedContactOptions, getCachedDeals, getCachedLeads, getCachedMarketing } from "@/lib/admin/crm/cache";
import { campaignStatus } from "@/lib/admin/crm/campaignValidation";
import { brazilDayKey } from "@/lib/admin/crm/campaignMetrics";
import { campaignChannels, campaignStatuses, postStatuses } from "@/lib/admin/crm/options";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Cadastros para as buscas "contato/empresa existente": `GET ?type=contacts|companies` → `{ options }`.
 * Chamado só quando um modal que precisa abre (antes vinha em todo carregamento da tela).
 * Cacheado no servidor; invalidado quando um contato/empresa é criado.
 */
export async function GET(request: Request) {
  if (!(await hasValidAdminGate(request.headers))) return new Response(null, { status: 404 });
  const session = await getAdminSession();
  if (!session) return Response.json({ error: "unauthorized" }, { status: 401 });

  const type = new URL(request.url).searchParams.get("type");
  try {
    if (type === "contacts") return Response.json({ options: await getCachedContactOptions() });
    if (type === "companies") return Response.json({ options: await getCachedCompanyOptions() });
    if (type === "deals") {
      const { deals } = await getCachedDeals();
      return Response.json({
        options: deals
          .filter((d) => d.status === "em_andamento" || d.status === "pausada")
          .map((d) => ({ id: d.id, label: d.title, hint: [d.company?.name, d.contact?.name].filter(Boolean).join(" · ") || null })),
      });
    }
    if (type === "campaigns") {
      // Não arquivadas; ativas primeiro, depois as mais recentes.
      const today = brazilDayKey(Date.now());
      const rank: Record<string, number> = { ativa: 0, agendada: 1, pausada: 2, planejamento: 3, encerrada: 4, cancelada: 5 };
      const list = (await getCachedCampaigns())
        .filter((c) => !c.archived)
        .map((c) => ({ c, status: campaignStatus(c, today) }))
        .sort((a, b) => rank[a.status] - rank[b.status] || (b.c.start_date ?? b.c.created_at ?? "").localeCompare(a.c.start_date ?? a.c.created_at ?? ""));
      return Response.json({
        options: list.map(({ c, status }) => ({ id: c.id, label: c.name, hint: `${campaignChannels.label(c.channel)} · ${campaignStatuses.label(status)}` })),
      });
    }
    if (type === "posts") {
      // Posts não descartados de canais ativos; os mais recentes primeiro.
      const { channels, posts } = await getCachedMarketing();
      const names = new Map(channels.filter((c) => !c.archived).map((c) => [c.id, c.name]));
      return Response.json({
        options: posts
          .filter((p) => p.status !== "descartado" && names.has(p.channel_id))
          .sort((a, b) => (b.published_at ?? b.created_at ?? "").localeCompare(a.published_at ?? a.created_at ?? ""))
          .map((p) => ({ id: p.id, label: p.title, hint: `${names.get(p.channel_id)} · ${postStatuses.label(p.status)}` })),
      });
    }
    if (type === "leads") {
      const { leads } = await getCachedLeads();
      return Response.json({ options: leads.map((l) => ({ id: l.id, label: l.title, hint: [l.company?.name, l.contact?.name].filter(Boolean).join(" · ") || null })) });
    }
    return Response.json({ error: "invalid_input" }, { status: 400 });
  } catch (error) {
    console.error("crm options error", error instanceof Error ? error.message : "unknown");
    return Response.json({ error: "internal_error" }, { status: 500 });
  }
}
