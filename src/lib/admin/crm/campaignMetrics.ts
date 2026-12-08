/**
 * Números das campanhas, calculados sobre o que já está em cache (leads, negociações, contratos).
 * Módulo PURO: nenhuma leitura extra do Firestore.
 *
 * Ligação: lead.campaign_id → campanha; negociação.lead_id → lead; contrato.lead_id (ou o lead da
 * negociação do contrato) → lead. Assim a venda conta para a campanha que trouxe o lead.
 */
import type { DealStatus, LeadQualification } from "./options";
import type { Campaign, CampaignMetrics } from "./types";

export interface MetricLead {
  id: string;
  campaign_id: string | null;
  qualification: LeadQualification;
  deal_id: string | null;
  created_at: string | null;
}

export interface MetricDeal {
  id: string;
  lead_id: string | null;
  status: DealStatus;
  value_cents: number | null;
}

export interface MetricContract {
  lead_id: string | null;
  deal_id: string | null;
  status: "active" | "cancelled";
  billing: "mensal" | "sob_consulta" | "unico";
  monthly_value: number;
  setup_value: number;
  one_time_value: number;
  min_term_months: number;
}

const QUALIFIED = new Set<LeadQualification>(["morno", "quente", "venda_certa"]);
const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
/** "AAAA-MM-DD" em Brasília. */
export const brazilDayKey = (iso: string | number | Date) => dayFmt.format(new Date(iso));

/** Valor contratado de uma venda: implantação + único + mensalidade × fidelidade (mín. 1 mês). */
export const contractedValue = (c: MetricContract) =>
  c.setup_value + c.one_time_value + (c.billing === "unico" ? 0 : c.monthly_value * Math.max(1, c.min_term_months));

const emptyMetrics = (): CampaignMetrics => ({
  leads: 0,
  qualified: 0,
  deals: 0,
  open_deals: 0,
  pipeline_cents: 0,
  lost: 0,
  sales: 0,
  mrr: 0,
  contracted: 0,
  spent: 0,
  cpl: null,
  cac: null,
  roi: null,
  by_day: {},
  last_lead_at: null,
});

export interface CampaignIndex {
  /** Leads de cada campanha. */
  leadsByCampaign: Map<string, MetricLead[]>;
  dealByLead: Map<string, MetricDeal>;
  contractsByLead: Map<string, MetricContract[]>;
  /** Leads sem campanha (indicador da lista). */
  unlinked: MetricLead[];
}

/** Agrupa tudo uma vez (lista com muitas campanhas não refaz o trabalho por campanha). */
export function buildCampaignIndex(leads: MetricLead[], deals: MetricDeal[], contracts: MetricContract[]): CampaignIndex {
  const leadsByCampaign = new Map<string, MetricLead[]>();
  const unlinked: MetricLead[] = [];
  for (const l of leads) {
    if (!l.campaign_id) {
      unlinked.push(l);
      continue;
    }
    const list = leadsByCampaign.get(l.campaign_id);
    if (list) list.push(l);
    else leadsByCampaign.set(l.campaign_id, [l]);
  }
  const dealById = new Map(deals.map((d) => [d.id, d]));
  const dealByLead = new Map<string, MetricDeal>();
  for (const d of deals) if (d.lead_id && !dealByLead.has(d.lead_id)) dealByLead.set(d.lead_id, d);
  const contractsByLead = new Map<string, MetricContract[]>();
  for (const c of contracts) {
    const leadId = c.lead_id || (c.deal_id ? (dealById.get(c.deal_id)?.lead_id ?? null) : null);
    if (!leadId) continue;
    const list = contractsByLead.get(leadId);
    if (list) list.push(c);
    else contractsByLead.set(leadId, [c]);
  }
  return { leadsByCampaign, dealByLead, contractsByLead, unlinked };
}

/** Números de uma campanha. */
export function computeCampaignMetrics(campaign: Pick<Campaign, "id" | "expenses">, index: CampaignIndex): CampaignMetrics {
  const m = emptyMetrics();
  m.spent = Math.round(campaign.expenses.reduce((sum, e) => sum + e.amount, 0) * 100) / 100;
  for (const lead of index.leadsByCampaign.get(campaign.id) ?? []) {
    m.leads += 1;
    if (QUALIFIED.has(lead.qualification)) m.qualified += 1;
    if (lead.created_at) {
      const day = brazilDayKey(lead.created_at);
      m.by_day[day] = (m.by_day[day] ?? 0) + 1;
      if (!m.last_lead_at || lead.created_at > m.last_lead_at) m.last_lead_at = lead.created_at;
    }
    const deal = index.dealByLead.get(lead.id);
    if (deal || lead.deal_id) m.deals += 1;
    if (deal && (deal.status === "em_andamento" || deal.status === "pausada")) {
      m.open_deals += 1;
      m.pipeline_cents += deal.value_cents ?? 0;
    }
    if (deal?.status === "perdida") m.lost += 1;
    for (const c of index.contractsByLead.get(lead.id) ?? []) {
      m.sales += 1;
      m.contracted += contractedValue(c);
      if (c.status === "active" && c.billing !== "unico") m.mrr += c.monthly_value;
    }
  }
  m.contracted = Math.round(m.contracted * 100) / 100;
  m.mrr = Math.round(m.mrr * 100) / 100;
  if (m.spent > 0) {
    m.cpl = m.leads ? m.spent / m.leads : null;
    m.cac = m.sales ? m.spent / m.sales : null;
    m.roi = (m.contracted - m.spent) / m.spent;
  }
  return m;
}

/** Soma de várias campanhas (indicadores do topo da lista). */
export function sumMetrics(list: CampaignMetrics[]): Pick<CampaignMetrics, "leads" | "deals" | "sales" | "spent" | "contracted" | "cpl" | "roi"> {
  const total = list.reduce(
    (acc, m) => ({ leads: acc.leads + m.leads, deals: acc.deals + m.deals, sales: acc.sales + m.sales, spent: acc.spent + m.spent, contracted: acc.contracted + m.contracted }),
    { leads: 0, deals: 0, sales: 0, spent: 0, contracted: 0 },
  );
  return {
    ...total,
    cpl: total.spent > 0 && total.leads ? total.spent / total.leads : null,
    roi: total.spent > 0 ? (total.contracted - total.spent) / total.spent : null,
  };
}
