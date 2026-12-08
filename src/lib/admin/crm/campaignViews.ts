import "server-only";
import { getCachedCampaigns, getCachedContracts, getCachedDeals, getCachedLeads, getCachedMarketing, getCachedProducts, getCachedTasks } from "./cache";
import { buildCampaignIndex, computeCampaignMetrics, type CampaignIndex } from "./campaignMetrics";
import { listNotes } from "./notes";
import { CAMPAIGNS_COLLECTION, type CampaignDetail, type CampaignLeadRow, type CampaignRow, type LeadRow } from "./types";

/**
 * Dados das telas de Campanhas, montados sobre os caches que o painel já tem (leads, negociações,
 * contratos, tarefas): abrir a tela não faz leitura nova no Firestore quando nada mudou.
 */

async function loadIndex(): Promise<{ index: CampaignIndex; leads: LeadRow[]; truncated: boolean; dealStatus: Map<string, CampaignLeadRow["deal_status"]> }> {
  const [{ leads, truncated }, { deals }, contracts] = await Promise.all([getCachedLeads(), getCachedDeals(), getCachedContracts()]);
  const index = buildCampaignIndex(
    leads.map((l) => ({ id: l.id, campaign_id: l.campaign_id, qualification: l.qualification, deal_id: l.deal_id, created_at: l.created_at })),
    deals.map((d) => ({ id: d.id, lead_id: d.lead_id, status: d.status, value_cents: d.value_cents })),
    contracts.map((c) => ({
      lead_id: c.lead_id ?? null,
      deal_id: c.deal_id ?? null,
      status: c.status,
      billing: c.billing,
      monthly_value: c.monthly_value,
      setup_value: c.setup_value,
      one_time_value: c.one_time_value,
      min_term_months: c.min_term_months,
    })),
  );
  const dealStatus = new Map(deals.filter((d) => d.lead_id).map((d) => [d.lead_id as string, d.status]));
  return { index, leads, truncated, dealStatus };
}

export interface CampaignsList {
  campaigns: CampaignRow[];
  /** Leads sem campanha (total e nos últimos 30 dias). */
  unlinked: { total: number; last30: number };
  /** A lista de leads carregada está cortada (há leads mais antigos fora dos números). */
  truncated: boolean;
}

export async function loadCampaignsList(now = Date.now()): Promise<CampaignsList> {
  const [campaigns, { index, truncated }] = await Promise.all([getCachedCampaigns(), loadIndex()]);
  const since = new Date(now - 30 * 86_400_000).toISOString();
  return {
    campaigns: campaigns.map((c) => ({ ...c, metrics: computeCampaignMetrics(c, index) })),
    unlinked: { total: index.unlinked.length, last30: index.unlinked.filter((l) => (l.created_at ?? "") >= since).length },
    truncated,
  };
}

/** Página da campanha: números, leads, tarefas do planejamento, linha do tempo e produtos em foco. */
export async function loadCampaignDetail(id: string): Promise<CampaignDetail | null> {
  const [campaigns, data, tasks, products, notes, marketing] = await Promise.all([
    getCachedCampaigns(),
    loadIndex(),
    getCachedTasks(),
    getCachedProducts().catch(() => null),
    listNotes(CAMPAIGNS_COLLECTION, id),
    getCachedMarketing().catch(() => null),
  ]);
  const campaign = campaigns.find((c) => c.id === id);
  if (!campaign) return null;
  const { index, leads, dealStatus } = data;
  const sold = new Set(index.contractsByLead.keys());
  const productNames = new Map((products?.products ?? []).map((p) => [p.id, p.name]));
  return {
    ...campaign,
    metrics: computeCampaignMetrics(campaign, index),
    leads: leads
      .filter((l) => l.campaign_id === id)
      .map((l) => ({
        id: l.id,
        title: l.title,
        contact_name: l.contact?.name ?? null,
        company_name: l.company?.name ?? null,
        stage: l.stage,
        qualification: l.qualification,
        status: l.status,
        entry: l.entry,
        deal_id: l.deal_id,
        deal_status: dealStatus.get(l.id) ?? null,
        sold: sold.has(l.id),
        created_at: l.created_at,
      })),
    tasks: tasks.tasks.filter((t) => t.parent?.type === "campaign" && t.parent.id === id).sort((a, b) => a.due_at.localeCompare(b.due_at)),
    notes,
    product_names: campaign.product_ids.map((pid) => ({ id: pid, name: productNames.get(pid) ?? "Produto removido" })),
    posts: (marketing?.posts ?? [])
      .filter((p) => p.campaign_id === id)
      .map((p) => ({ ...p, channel_name: marketing?.channels.find((c) => c.id === p.channel_id)?.name ?? "Canal" }))
      .sort((a, b) => (b.published_at ?? b.created_at ?? "").localeCompare(a.published_at ?? a.created_at ?? "")),
  };
}
