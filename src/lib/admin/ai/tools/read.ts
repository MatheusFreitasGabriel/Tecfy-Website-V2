import "server-only";
import {
  getCachedAdmins,
  getCachedCompanies,
  getCachedCompanyDetail,
  getCachedContactDetail,
  getCachedContacts,
  getCachedContracts,
  getCachedDeals,
  getCachedLeads,
  getCachedOpenTaskDue,
  getCachedPipelineSetup,
  getCachedProductDetail,
  getCachedProducts,
  getCachedTasks,
  getCachedTemplates,
} from "@/lib/admin/crm/cache";
import { computeAttention, computeFunnel, computeSummary, revenueByMonth, revenueYears } from "@/lib/admin/crm/dashboardMetrics";
import { getDealDetail, listDealHistory } from "@/lib/admin/crm/dealDetail";
import { listLeadEmails } from "@/lib/admin/crm/email";
import { getLeadRows } from "@/lib/admin/crm/leads";
import { listNotes } from "@/lib/admin/crm/notes";
import {
  companySegments,
  dealStatuses,
  leadQualifications,
  leadSources,
  leadStages,
  leadStatuses,
  lostReasons,
  productBillings,
  taskTypes,
} from "@/lib/admin/crm/options";
import { computeProductAnalytics } from "@/lib/admin/crm/productAnalytics";
import { listDealTasks } from "@/lib/admin/crm/tasks";
import type { DealRow, LeadRow, Pipeline, TaskRow } from "@/lib/admin/crm/types";
import {
  DAY_MS,
  ToolInputError,
  brl,
  centsBrl,
  countBy,
  dayKey,
  fmtDate,
  fmtDateTime,
  inRange,
  limitOf,
  matchesText,
  norm,
  optBool,
  optDay,
  optEnum,
  optNumber,
  optString,
  pct,
  plural,
  reqId,
  type ToolContext,
} from "./format";
import type { ToolDefinition, ToolHandler } from "./types";

// ── Esquemas reutilizados ────────────────────────────────────────────────────

const values = (opts: { options: readonly { value: string }[] }) => opts.options.map((o) => o.value);
const s = (description: string) => ({ type: "string", description });
const n = (description: string) => ({ type: "number", description });
const b = (description: string) => ({ type: "boolean", description });
const e = (opts: { options: readonly { value: string }[] }, description: string) => ({ type: "string", enum: values(opts), description });
const limite = { type: "integer", minimum: 1, maximum: 100, description: "Máximo de itens na lista (padrão 30). Os totais e agrupamentos sempre consideram tudo." };
const periodo = {
  criado_de: s("Criado a partir de (AAAA-MM-DD, Brasília)."),
  criado_ate: s("Criado até (AAAA-MM-DD, inclusive)."),
};
const responsavel = s('Responsável: "eu" (quem está conversando), "todos" ou parte do nome de um usuário do painel.');
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object" as const, properties, required, additionalProperties: false });

// ── Auxiliares ───────────────────────────────────────────────────────────────

async function ownerFilter(value: string | null, ctx: ToolContext): Promise<((uid: string | null) => boolean) | null> {
  if (!value) return null;
  if (norm(value) === "todos") return null;
  if (norm(value) === "eu") return (uid) => uid === ctx.uid;
  const admins = await getCachedAdmins();
  const uids = new Set(admins.filter((a) => matchesText(value, a.name) || a.uid === value).map((a) => a.uid));
  if (!uids.size) throw new ToolInputError(`Nenhum usuário do painel corresponde a "${value}". Use a ferramenta referencias para ver os nomes.`);
  return (uid) => uid !== null && uids.has(uid);
}

function stageNames(pipelines: Pipeline[]) {
  const map = new Map<string, { pipeline: string; stage: string; probability: number }>();
  for (const p of pipelines) for (const st of p.stages) map.set(`${p.id}/${st.id}`, { pipeline: p.name, stage: st.name, probability: st.probability });
  return (d: Pick<DealRow, "pipeline_id" | "stage_id">) => map.get(`${d.pipeline_id}/${d.stage_id}`) ?? null;
}

const leadLine = (l: LeadRow) => ({
  id: l.id,
  titulo: l.title,
  contato: l.contact?.name ?? null,
  empresa: l.company?.name ?? null,
  email: l.email ?? l.contact?.email ?? null,
  telefone: l.phone ?? l.contact?.phone ?? null,
  etapa: leadStages.label(l.stage),
  qualificacao: leadQualifications.label(l.qualification),
  status: leadStatuses.label(l.status),
  origem: l.source ? leadSources.label(l.source) : null,
  entrada: l.entry === "website" ? "site" : "manual",
  plano_interesse: l.interest_plan,
  responsavel: l.owner_name,
  valor_estimado: centsBrl(l.estimated_value_cents),
  criado_em: fmtDate(l.created_at),
  ultimo_contato: fmtDate(l.last_contact_at),
  negociacao_id: l.deal_id,
  link: "/leads",
});

const taskLine = (t: TaskRow, now: number) => ({
  id: t.id,
  titulo: t.title,
  tipo: taskTypes.label(t.type),
  vence: fmtDateTime(t.due_at),
  atrasada: !t.done_at && Date.parse(t.due_at) < now,
  concluida_em: fmtDateTime(t.done_at),
  responsavel: t.assignee_name,
  vinculo: t.parent ? `${t.parent.type}: ${t.parent.label}` : null,
  recorrente: t.recurrence ? t.recurrence.freq : null,
  link: t.parent?.type === "deal" ? `/negociacoes/${t.parent.id}` : "/tarefas",
});

// ── Ferramentas ──────────────────────────────────────────────────────────────

const resumoGeral: ToolHandler = async (_input, ctx) => {
  const [contracts, leads, deals, tasks] = await Promise.all([getCachedContracts(), getCachedLeads(), getCachedDeals(), getCachedTasks()]);
  const summary = computeSummary({ contracts, leads: leads.leads, deals: deals.deals, tasks: tasks.tasks }, ctx.now);
  const funnel = computeFunnel(leads.leads, deals.deals, ctx.now);
  return {
    summary: "Resumo de receita, leads, negociações e tarefas",
    result: {
      receita: {
        faturamento_mensal_recorrente: brl(summary.mrr),
        variacao_vs_mes_passado: pct(summary.mrrDelta),
        receita_anual_recorrente: brl(summary.arr),
        faturado_no_ano: brl(summary.yearRevenue),
        previsao_ate_dezembro: brl(summary.yearForecast),
        mesmo_periodo_ano_passado: brl(summary.lastYearSamePeriod),
        ticket_medio: brl(summary.avgTicket),
      },
      contratos: {
        ativos: summary.activeContracts,
        novos_no_mes: summary.newContractsMonth,
        cancelados_no_mes: summary.cancellationsMonth,
        churn_do_mes: pct(summary.churnMonth),
      },
      leads: {
        no_mes: summary.leadsMonth,
        no_mes_passado: summary.leadsLastMonth,
        conversao_90_dias: pct(summary.conversion90),
        origens_90_dias: summary.leadSources90.map((o) => ({ origem: leadSources.label(o.source), quantidade: o.count })),
      },
      negociacoes: { abertas: summary.openDeals, valor_em_aberto: brl(summary.pipelineValue), taxa_de_ganho_12_meses: pct(summary.winRate) },
      tarefas_atrasadas: summary.overdueTasks,
      produtos_mais_vendidos: summary.topProducts.map((p) => ({ produto: p.name, mensal: brl(p.mrr), contratos: p.contracts })),
      funil_90_dias: funnel.map((f) => ({ etapa: f.label, quantidade: f.value, obs: f.hint })),
      dados_incompletos: leads.truncated || deals.truncated || tasks.truncated,
    },
  };
};

const itensDeAtencao: ToolHandler = async (input, ctx) => {
  const onlyMine = optBool(input, "somente_meus") ?? true;
  const [contracts, leads, deals, tasks, products] = await Promise.all([getCachedContracts(), getCachedLeads(), getCachedDeals(), getCachedTasks(), getCachedProducts()]);
  const sections = computeAttention(
    {
      contracts,
      leads: leads.leads,
      deals: deals.deals,
      tasks: tasks.tasks,
      promos: products.products.flatMap((p) => (p.promo ? [{ productId: p.id, productName: p.name, name: p.promo.name, starts_at: p.promo.starts_at, ends_at: p.promo.ends_at }] : [])),
    },
    onlyMine ? ctx.uid : null,
    ctx.now,
    10,
  );
  const total = sections.reduce((sum, sec) => sum + sec.count, 0);
  return {
    summary: plural(total, "item pede atenção", "itens pedem atenção"),
    result: sections.map((sec) => ({ secao: sec.title, total: sec.count, itens: sec.rows.map((r) => ({ titulo: r.title, detalhe: r.detail, link: r.path, urgente: r.danger === true })), ver_todos: sec.path })),
  };
};

const receitaPorMes: ToolHandler = async (input, ctx) => {
  const contracts = await getCachedContracts();
  const years = revenueYears(contracts, ctx.now);
  const year = optNumber(input, "ano", 2000, 2100) ?? Number(dayKey(ctx.now).slice(0, 4));
  const months = revenueByMonth(contracts, year, ctx.now);
  return {
    summary: `Receita de ${year}`,
    result: {
      ano: year,
      anos_com_dados: years,
      total_do_ano: brl(months.reduce((sum, m) => sum + m.total, 0)),
      meses: months.map((m) => ({
        mes: m.month,
        mensalidades: brl(m.recurring),
        implantacao_e_unicos: brl(m.oneOff),
        total: brl(m.total),
        previsao: m.projected,
        contratos_novos: m.newContracts,
        cancelamentos: m.cancellations,
      })),
    },
  };
};

const LEAD_GROUPS = ["etapa", "qualificacao", "status", "origem", "responsavel", "plano", "mes", "entrada"] as const;
type LeadGroup = (typeof LEAD_GROUPS)[number];
const isLeadGroup = (v: unknown): v is LeadGroup => typeof v === "string" && (LEAD_GROUPS as readonly string[]).includes(v);

const buscarLeads: ToolHandler = async (input, ctx) => {
  const text = optString(input, "texto");
  const stage = optEnum(input, "etapa", leadStages.is);
  const qual = optEnum(input, "qualificacao", leadQualifications.is);
  const status = optEnum(input, "status", leadStatuses.is);
  const source = optEnum(input, "origem", leadSources.is);
  const plan = optString(input, "plano");
  const from = optDay(input, "criado_de");
  const to = optDay(input, "criado_ate", true);
  const noDeal = optBool(input, "sem_negociacao");
  const noContactDays = optNumber(input, "sem_contato_ha_dias", 1, 3650);
  const groupBy = optEnum(input, "agrupar_por", isLeadGroup);
  const owner = await ownerFilter(optString(input, "responsavel"), ctx);
  const limit = limitOf(input);

  const { leads, truncated } = await getCachedLeads();
  const found = leads.filter(
    (l) =>
      matchesText(text, l.title, l.contact?.name, l.company?.name, l.email, l.contact?.email, l.phone, l.contact?.phone, l.campaign, l.tags.join(" ")) &&
      (!stage || l.stage === stage) &&
      (!qual || l.qualification === qual) &&
      (!status || l.status === status) &&
      (!source || l.source === source) &&
      (!plan || matchesText(plan, l.interest_plan)) &&
      inRange(l.created_at, from, to) &&
      (noDeal === null || (noDeal ? !l.deal_id : Boolean(l.deal_id))) &&
      (!owner || owner(l.owner_uid)) &&
      (noContactDays === null || ctx.now - Date.parse(l.last_contact_at ?? l.created_at ?? new Date(ctx.now).toISOString()) >= noContactDays * DAY_MS),
  );
  const keyOf: Record<LeadGroup, (l: LeadRow) => string> = {
    etapa: (l) => leadStages.label(l.stage),
    qualificacao: (l) => leadQualifications.label(l.qualification),
    status: (l) => leadStatuses.label(l.status),
    origem: (l) => (l.source ? leadSources.label(l.source) : "Sem origem"),
    responsavel: (l) => l.owner_name ?? "Sem responsável",
    plano: (l) => l.interest_plan ?? "Sem plano",
    mes: (l) => (l.created_at ? dayKey(l.created_at).slice(0, 7) : "Sem data"),
    entrada: (l) => (l.entry === "website" ? "Site" : "Manual"),
  };
  const sorted = [...found].sort((a, c) => (c.created_at ?? "").localeCompare(a.created_at ?? ""));
  return {
    summary: `${plural(found.length, "lead encontrado", "leads encontrados")}`,
    result: {
      total: found.length,
      agrupado: groupBy ? countBy(found, keyOf[groupBy]) : undefined,
      mostrando: Math.min(limit, sorted.length),
      leads: sorted.slice(0, limit).map(leadLine),
      dados_incompletos: truncated,
    },
  };
};

const detalheLead: ToolHandler = async (input) => {
  const id = reqId(input);
  const [rows, notes, emails] = await Promise.all([getLeadRows([id]), listNotes("leads", id, 20).catch(() => []), listLeadEmails(id, 10).catch(() => [])]);
  const lead = rows[0];
  if (!lead) throw new ToolInputError("Lead não encontrado.");
  return {
    summary: `Lead "${lead.title}"`,
    result: {
      ...leadLine(lead),
      campanha: lead.campaign,
      tags: lead.tags,
      previsao_fechamento: lead.expected_close_date,
      observacoes: lead.notes,
      criado_por: lead.created_by_name,
      notas: notes.map((note) => ({ quando: fmtDateTime(note.created_at), autor: note.author_name, tipo: note.kind === "system" ? "sistema" : "nota", texto: note.text })),
      emails_enviados: emails.map((m) => ({ quando: fmtDateTime(m.created_at), para: m.to, assunto: m.subject, status: m.status === "sent" ? "enviado" : "falhou" })),
    },
  };
};

const DEAL_GROUPS = ["etapa", "status", "responsavel", "funil", "origem", "mes"] as const;
type DealGroup = (typeof DEAL_GROUPS)[number];
const isDealGroup = (v: unknown): v is DealGroup => typeof v === "string" && (DEAL_GROUPS as readonly string[]).includes(v);

const buscarNegociacoes: ToolHandler = async (input, ctx) => {
  const text = optString(input, "texto");
  const pipelineName = optString(input, "funil");
  const stageName = optString(input, "etapa");
  const status = optEnum(input, "status", dealStatuses.is);
  const idleDays = optNumber(input, "parada_ha_dias", 1, 3650);
  const noTask = optBool(input, "sem_tarefa");
  const minValue = optNumber(input, "valor_minimo", 0, 1e9);
  const from = optDay(input, "criado_de");
  const to = optDay(input, "criado_ate", true);
  const groupBy = optEnum(input, "agrupar_por", isDealGroup);
  const owner = await ownerFilter(optString(input, "responsavel"), ctx);
  const limit = limitOf(input);

  const [{ deals, truncated }, setup] = await Promise.all([getCachedDeals(), getCachedPipelineSetup()]);
  const names = stageNames(setup.pipelines);
  const found = deals.filter((d) => {
    const st = names(d);
    const lastMove = Date.parse(d.last_activity_at ?? d.updated_at ?? d.created_at ?? new Date(ctx.now).toISOString());
    return (
      matchesText(text, d.title, d.contact?.name, d.company?.name, d.context) &&
      (!pipelineName || matchesText(pipelineName, st?.pipeline)) &&
      (!stageName || matchesText(stageName, st?.stage)) &&
      (!status || d.status === status) &&
      (idleDays === null || ctx.now - lastMove >= idleDays * DAY_MS) &&
      (noTask === null || (noTask ? d.task_due.length === 0 : d.task_due.length > 0)) &&
      (minValue === null || (d.value_cents ?? 0) >= minValue * 100) &&
      inRange(d.created_at, from, to) &&
      (!owner || owner(d.owner_uid))
    );
  });
  const keyOf: Record<DealGroup, (d: DealRow) => string> = {
    etapa: (d) => names(d)?.stage ?? "Sem etapa",
    status: (d) => dealStatuses.label(d.status),
    responsavel: (d) => d.owner_name ?? "Sem responsável",
    funil: (d) => names(d)?.pipeline ?? "Sem funil",
    origem: (d) => (d.source ? leadSources.label(d.source) : "Sem origem"),
    mes: (d) => (d.created_at ? dayKey(d.created_at).slice(0, 7) : "Sem data"),
  };
  const sorted = [...found].sort((a, c) => (c.value_cents ?? 0) - (a.value_cents ?? 0));
  const total = found.reduce((sum, d) => sum + (d.value_cents ?? 0), 0);
  return {
    summary: plural(found.length, "negociação encontrada", "negociações encontradas"),
    result: {
      total: found.length,
      valor_total: centsBrl(total),
      agrupado: groupBy ? countBy(found, keyOf[groupBy]) : undefined,
      mostrando: Math.min(limit, sorted.length),
      negociacoes: sorted.slice(0, limit).map((d) => {
        const st = names(d);
        return {
          id: d.id,
          titulo: d.title,
          funil: st?.pipeline ?? null,
          etapa: st?.stage ?? null,
          probabilidade: st ? `${st.probability}%` : null,
          status: dealStatuses.label(d.status),
          valor: centsBrl(d.value_cents),
          estrelas: d.qualification,
          responsavel: d.owner_name,
          contato: d.contact?.name ?? null,
          empresa: d.company?.name ?? null,
          previsao_fechamento: d.expected_close_date,
          ultima_atividade: fmtDate(d.last_activity_at),
          tarefas_abertas: d.task_due.length,
          motivo_perda: d.lost_reason ? lostReasons.label(d.lost_reason) : null,
          link: `/negociacoes/${d.id}`,
        };
      }),
      dados_incompletos: truncated,
    },
  };
};

const detalheNegociacao: ToolHandler = async (input, ctx) => {
  const id = reqId(input);
  const [openDue, setup] = await Promise.all([getCachedOpenTaskDue(), getCachedPipelineSetup()]);
  const [deal, history, tasks] = await Promise.all([
    getDealDetail(id, { openTaskDue: openDue.filter((t) => t.deal_id === id).map((t) => t.due_at) }),
    listDealHistory(id, 30).catch(() => []),
    listDealTasks(id, 50).catch(() => []),
  ]);
  if (!deal) throw new ToolInputError("Negociação não encontrada.");
  const st = stageNames(setup.pipelines)(deal);
  return {
    summary: `Negociação "${deal.title}"`,
    result: {
      id: deal.id,
      titulo: deal.title,
      funil: st?.pipeline ?? null,
      etapa: st?.stage ?? null,
      status: dealStatuses.label(deal.status),
      valor: centsBrl(deal.value_cents),
      estrelas: deal.qualification,
      responsavel: deal.owner_name,
      plano_interesse: deal.interest_plan,
      contexto: deal.context,
      previsao_fechamento: deal.expected_close_date,
      pausada_ate: deal.paused_until,
      motivo_pausa: deal.paused_reason,
      motivo_perda: deal.lost_reason ? lostReasons.label(deal.lost_reason) : null,
      detalhe_perda: deal.lost_detail,
      ganha_em: fmtDate(deal.won_at),
      contato: deal.contact_info,
      empresa: deal.company_info ? { id: deal.company_info.id, nome: deal.company_info.name } : null,
      contrato: deal.contract ? { produto: deal.contract.product_name, mensal: brl(deal.contract.monthly_value), status: deal.contract.status } : null,
      campos_personalizados: deal.custom,
      criada_em: fmtDate(deal.created_at),
      historico: history.map((h) => ({ quando: fmtDateTime(h.created_at), autor: h.author_name, titulo: h.title, descricao: h.description })),
      tarefas: tasks.map((t) => taskLine(t, ctx.now)),
      link: `/negociacoes/${deal.id}`,
    },
  };
};

const buscarContatos: ToolHandler = async (input) => {
  const text = optString(input, "texto");
  const limit = limitOf(input, 20);
  const { contacts, truncated } = await getCachedContacts();
  const found = contacts.filter((c) => matchesText(text, c.name, c.email, c.phone, c.role, c.company?.name));
  return {
    summary: plural(found.length, "contato encontrado", "contatos encontrados"),
    result: {
      total: found.length,
      contatos: found.slice(0, limit).map((c) => ({ id: c.id, nome: c.name, cargo: c.role, email: c.email, telefone: c.phone, empresa: c.company?.name ?? null, status: c.status, link: `/contatos/${c.id}` })),
      dados_incompletos: truncated,
    },
  };
};

const detalheContato: ToolHandler = async (input) => {
  const id = reqId(input);
  const [contact, notes] = await Promise.all([getCachedContactDetail(id), listNotes("contacts", id, 15).catch(() => [])]);
  if (!contact) throw new ToolInputError("Contato não encontrado.");
  return {
    summary: `Contato "${contact.name}"`,
    result: {
      id: contact.id,
      nome: contact.name,
      cargo: contact.role,
      email: contact.email,
      telefone: contact.phone,
      canal_preferido: contact.preferred_channel,
      consentimento: contact.comm_consent,
      empresa: contact.company,
      status: contact.status,
      observacoes: contact.notes,
      leads: contact.leads.map((l) => ({ id: l.id, titulo: l.title, etapa: leadStages.label(l.stage), status: leadStatuses.label(l.status), criado_em: fmtDate(l.created_at) })),
      notas: notes.map((note) => ({ quando: fmtDateTime(note.created_at), autor: note.author_name, texto: note.text })),
      link: `/contatos/${contact.id}`,
    },
  };
};

const buscarEmpresas: ToolHandler = async (input) => {
  const text = optString(input, "texto");
  const onlyClients = optBool(input, "somente_clientes");
  const segment = optEnum(input, "segmento", companySegments.is);
  const limit = limitOf(input, 20);
  const { companies, truncated } = await getCachedCompanies();
  const found = companies.filter(
    (c) => matchesText(text, c.trade_name, c.legal_name, c.cnpj, c.city, c.email, c.website) && (onlyClients === null || c.is_client === onlyClients) && (!segment || c.segment === segment),
  );
  return {
    summary: plural(found.length, "empresa encontrada", "empresas encontradas"),
    result: {
      total: found.length,
      clientes: found.filter((c) => c.is_client).length,
      empresas: found.slice(0, limit).map((c) => ({
        id: c.id,
        nome: c.trade_name,
        razao_social: c.legal_name,
        cnpj: c.cnpj,
        segmento: c.segment ? companySegments.label(c.segment) : null,
        cidade: c.city,
        uf: c.region,
        cliente: c.is_client,
        status: c.status,
        link: `/empresas/${c.id}`,
      })),
      dados_incompletos: truncated,
    },
  };
};

const detalheEmpresa: ToolHandler = async (input) => {
  const id = reqId(input);
  const [company, notes] = await Promise.all([getCachedCompanyDetail(id), listNotes("companies", id, 15).catch(() => [])]);
  if (!company) throw new ToolInputError("Empresa não encontrada.");
  return {
    summary: `Empresa "${company.trade_name}"`,
    result: {
      id: company.id,
      nome: company.trade_name,
      razao_social: company.legal_name,
      cnpj: company.cnpj,
      segmento: company.segment ? companySegments.label(company.segment) : null,
      porte: company.size,
      site: company.website,
      email: company.email,
      telefone: company.phone,
      cidade: company.city,
      uf: company.region,
      cliente: company.is_client,
      observacoes: company.notes,
      funcionarios: company.employees.map((c) => ({ id: c.id, nome: c.name, cargo: c.role, email: c.email, telefone: c.phone })),
      leads: company.leads.map((l) => ({ id: l.id, titulo: l.title, etapa: leadStages.label(l.stage), status: leadStatuses.label(l.status) })),
      negociacoes: company.deals.map((d) => ({ id: d.id, titulo: d.title, status: dealStatuses.label(d.status), valor: centsBrl(d.estimated_value_cents), link: `/negociacoes/${d.id}` })),
      contratos: company.contracts.map((c) => ({ produto: c.product_name, cobranca: productBillings.label(c.billing), mensal: brl(c.monthly_value), status: c.status === "active" ? "ativo" : "cancelado", assinado_em: fmtDate(c.signed_at) })),
      notas: notes.map((note) => ({ quando: fmtDateTime(note.created_at), autor: note.author_name, texto: note.text })),
      link: `/empresas/${company.id}`,
    },
  };
};

const TASK_FILTERS = ["abertas", "atrasadas", "hoje", "semana", "concluidas_recentes"] as const;
type TaskFilter = (typeof TASK_FILTERS)[number];
const isTaskFilter = (v: unknown): v is TaskFilter => typeof v === "string" && (TASK_FILTERS as readonly string[]).includes(v);

const listarTarefas: ToolHandler = async (input, ctx) => {
  const filter = optEnum(input, "filtro", isTaskFilter) ?? "abertas";
  const type = optEnum(input, "tipo", taskTypes.is);
  const text = optString(input, "texto");
  const owner = await ownerFilter(optString(input, "responsavel") ?? "eu", ctx);
  const limit = limitOf(input);
  const { tasks, truncated } = await getCachedTasks();
  const today = dayKey(ctx.now);
  const weekEnd = ctx.now + 7 * DAY_MS;
  const found = tasks.filter((t) => {
    const due = Date.parse(t.due_at);
    const open = !t.done_at;
    const byFilter =
      filter === "abertas"
        ? open
        : filter === "atrasadas"
          ? open && due < ctx.now
          : filter === "hoje"
            ? open && dayKey(due) === today
            : filter === "semana"
              ? open && due <= weekEnd
              : !open;
    return byFilter && (!type || t.type === type) && matchesText(text, t.title, t.notes, t.parent?.label) && (!owner || owner(t.assignee_uid));
  });
  const sorted = [...found].sort((a, c) => (filter === "concluidas_recentes" ? (c.done_at ?? "").localeCompare(a.done_at ?? "") : a.due_at.localeCompare(c.due_at)));
  return {
    summary: plural(found.length, "tarefa", "tarefas"),
    result: {
      filtro: filter,
      total: found.length,
      atrasadas: found.filter((t) => !t.done_at && Date.parse(t.due_at) < ctx.now).length,
      mostrando: Math.min(limit, sorted.length),
      tarefas: sorted.slice(0, limit).map((t) => taskLine(t, ctx.now)),
      dados_incompletos: truncated,
    },
  };
};

const produtos: ToolHandler = async () => {
  const { products, totals } = await getCachedProducts();
  return {
    summary: plural(products.length, "produto", "produtos"),
    result: {
      totais: { contratos_ativos: totals.active_contracts, mensal: brl(totals.mrr), receita_do_ano: brl(totals.year_revenue), cancelados: totals.cancelled },
      produtos: products.map((p) => ({
        id: p.id,
        nome: p.name,
        cobranca: productBillings.label(p.billing),
        preco_mensal: brl(p.monthly_price),
        preco_unico: brl(p.one_time_price),
        implantacao: brl(p.setup_fee),
        fidelidade_meses: p.min_term_months,
        ativo: p.active,
        no_site: p.site_visible,
        promocao: p.promo ? { nome: p.promo.name, inicio: fmtDate(p.promo.starts_at), fim: fmtDate(p.promo.ends_at) } : null,
        contratos_ativos: p.stats.active_contracts,
        mensal: brl(p.stats.mrr),
        receita_do_ano: brl(p.stats.year_revenue),
        cancelados: p.stats.cancelled,
        link: `/produtos/${p.id}`,
      })),
    },
  };
};

const detalheProduto: ToolHandler = async (input, ctx) => {
  const id = reqId(input);
  const product = await getCachedProductDetail(id);
  if (!product) throw new ToolInputError("Produto não encontrado.");
  const a = computeProductAnalytics(product.contracts, product.leads, product.promotions, ctx.now);
  return {
    summary: `Desempenho de "${product.name}"`,
    result: {
      produto: product.name,
      churn: pct(a.churnRate),
      tempo_medio_cliente_meses: Math.round(a.avgLifetimeMonths * 10) / 10,
      ticket_medio: brl(a.avgTicket),
      ltv: brl(a.ltv),
      receita_total_gerada: brl(a.lifetimeRevenue),
      motivos_cancelamento: a.cancelReasons.map((r) => ({ motivo: r.reason, quantidade: r.count })),
      leads_do_site: { total: a.leads.total, viraram_negociacao: a.leads.converted, conversao: pct(a.leads.conversion), viraram_contrato: a.leads.toContract },
      promocoes: a.promotions.map((p) => ({ nome: p.name, vendas: p.sales, mensal: brl(p.mrr), unico: brl(p.oneTime) })),
      ultimos_12_meses: a.months.map((m) => ({ mes: m.month, mensal: brl(m.mrr), receita: brl(m.revenue), vendas: m.newSales, cancelamentos: m.cancellations, leads: m.leads })),
      link: `/produtos/${product.id}`,
    },
  };
};

const contratos: ToolHandler = async (input, ctx) => {
  const status = optString(input, "status");
  const product = optString(input, "produto");
  const company = optString(input, "empresa");
  const limit = limitOf(input);
  if (status && status !== "ativo" && status !== "cancelado") throw new ToolInputError('"status" deve ser "ativo" ou "cancelado".');
  const all = await getCachedContracts();
  const found = all.filter(
    (c) =>
      (!status || (status === "ativo" ? c.status === "active" : c.status === "cancelled")) &&
      matchesText(product, c.product_name) &&
      matchesText(company, c.company_name) &&
      Date.parse(c.signed_at) <= ctx.now,
  );
  const active = found.filter((c) => c.status === "active" && c.billing !== "unico");
  return {
    summary: plural(found.length, "contrato", "contratos"),
    result: {
      total: found.length,
      mensal_dos_ativos: brl(active.reduce((sum, c) => sum + c.monthly_value, 0)),
      contratos: [...found]
        .sort((a, c) => c.signed_at.localeCompare(a.signed_at))
        .slice(0, limit)
        .map((c) => ({
          empresa: c.company_name,
          produto: c.product_name,
          cobranca: productBillings.label(c.billing),
          mensal: brl(c.monthly_value),
          implantacao: brl(c.setup_value),
          unico: brl(c.one_time_value),
          status: c.status === "active" ? "ativo" : "cancelado",
          assinado_em: fmtDate(c.signed_at),
          cancelado_em: fmtDate(c.cancelled_at),
          fidelidade_meses: c.min_term_months,
        })),
    },
  };
};

const referencias: ToolHandler = async () => {
  const [admins, setup, templates] = await Promise.all([getCachedAdmins(), getCachedPipelineSetup(), getCachedTemplates()]);
  const opts = (o: { options: readonly { value: string; label: string }[] }) => o.options.map((x) => `${x.value} (${x.label})`);
  return {
    summary: "Responsáveis, funis e opções",
    result: {
      usuarios_do_painel: admins.map((a) => ({ uid: a.uid, nome: a.name })),
      funis: setup.pipelines
        .filter((p) => !p.archived)
        .map((p) => ({ id: p.id, nome: p.name, etapas: p.stages.map((st) => ({ id: st.id, nome: st.name, probabilidade: `${st.probability}%` })) })),
      modelos_de_mensagem: templates.map((t) => ({ id: t.id, nome: t.name, canal: t.channel })),
      opcoes: {
        etapas_do_lead: opts(leadStages),
        qualificacoes_do_lead: opts(leadQualifications),
        status_do_lead: opts(leadStatuses),
        origens: opts(leadSources),
        status_da_negociacao: opts(dealStatuses),
        tipos_de_tarefa: opts(taskTypes),
      },
    },
  };
};

// ── Definições (ordem fixa: muda o cache se mudar) ───────────────────────────

export const READ_TOOLS: { def: ToolDefinition; run: ToolHandler }[] = [
  {
    def: {
      name: "resumo_geral",
      description:
        "Números gerais do CRM, os mesmos do Dashboard: faturamento mensal recorrente, receita do ano e previsão, contratos ativos, churn, leads do mês, conversão, negociações abertas, taxa de ganho, tarefas atrasadas, funil de 90 dias. Use para 'como estamos', 'resumo do mês', 'quanto faturamos'.",
      input_schema: obj({}),
    },
    run: resumoGeral,
  },
  {
    def: {
      name: "itens_de_atencao",
      description: "O que pede ação agora: tarefas atrasadas e de hoje, negociações paradas, leads sem contato, renovações e promoções acabando. Use para 'o que preciso fazer hoje', 'o que está pendente'.",
      input_schema: obj({ somente_meus: b("Só o que é do usuário atual (padrão true). false = da equipe toda.") }),
    },
    run: itensDeAtencao,
  },
  {
    def: {
      name: "receita_por_mes",
      description: "Faturamento mês a mês de um ano (mensalidades, implantação/únicos, contratos novos e cancelamentos). Meses futuros são previsão. Use para evolução de receita e comparação entre anos.",
      input_schema: obj({ ano: { type: "integer", description: "Ano (padrão: o atual)." } }),
    },
    run: receitaPorMes,
  },
  {
    def: {
      name: "buscar_leads",
      description:
        "Busca e conta leads com filtros (texto, etapa, qualificação, status, origem, plano de interesse, período de criação, responsável, sem negociação, sem contato há N dias) e agrupa (ex.: quantos por origem). Use para qualquer pergunta sobre leads; para um lead específico depois use detalhe_lead com o id.",
      input_schema: obj({
        texto: s("Nome, empresa, e-mail, telefone, campanha ou tag."),
        etapa: e(leadStages, "Etapa do lead."),
        qualificacao: e(leadQualifications, "Qualificação."),
        status: e(leadStatuses, "Status."),
        origem: e(leadSources, "Origem."),
        plano: s("Plano/produto de interesse (leads do site)."),
        ...periodo,
        responsavel,
        sem_negociacao: b("true = só leads que ainda não viraram negociação; false = só os que viraram."),
        sem_contato_ha_dias: n("Só leads sem contato há pelo menos N dias."),
        agrupar_por: { type: "string", enum: [...LEAD_GROUPS], description: "Devolve também a contagem por este campo." },
        limite,
      }),
    },
    run: buscarLeads,
  },
  {
    def: {
      name: "detalhe_lead",
      description: "Tudo sobre um lead: dados, contato, empresa, observações, linha do tempo de notas e e-mails enviados. Use antes de escrever um follow-up personalizado.",
      input_schema: obj({ id: s("Id do lead (vem de buscar_leads).") }, ["id"]),
    },
    run: detalheLead,
  },
  {
    def: {
      name: "buscar_negociacoes",
      description:
        "Busca negociações (oportunidades no funil) por texto, funil, etapa, status, responsável, valor mínimo, período, paradas há N dias ou sem tarefa, e agrupa. Valores em R$. Use para pipeline, previsão de vendas, negociações paradas.",
      input_schema: obj({
        texto: s("Título, contato, empresa ou contexto."),
        funil: s("Nome do funil."),
        etapa: s("Nome da etapa."),
        status: e(dealStatuses, "Status."),
        responsavel,
        valor_minimo: n("Valor mínimo em reais."),
        parada_ha_dias: n("Sem atividade há pelo menos N dias."),
        sem_tarefa: b("true = só sem tarefa aberta; false = só com tarefa."),
        ...periodo,
        agrupar_por: { type: "string", enum: [...DEAL_GROUPS], description: "Devolve também a contagem por este campo." },
        limite,
      }),
    },
    run: buscarNegociacoes,
  },
  {
    def: {
      name: "detalhe_negociacao",
      description: "Tudo sobre uma negociação: etapa, valor, contato, empresa, contexto, histórico de atividades, tarefas e contrato.",
      input_schema: obj({ id: s("Id da negociação (vem de buscar_negociacoes).") }, ["id"]),
    },
    run: detalheNegociacao,
  },
  {
    def: {
      name: "buscar_contatos",
      description: "Procura pessoas de contato por nome, e-mail, telefone, cargo ou empresa.",
      input_schema: obj({ texto: s("O que procurar."), limite }),
    },
    run: buscarContatos,
  },
  {
    def: {
      name: "detalhe_contato",
      description: "Dados de um contato, os leads ligados a ele e as notas.",
      input_schema: obj({ id: s("Id do contato.") }, ["id"]),
    },
    run: detalheContato,
  },
  {
    def: {
      name: "buscar_empresas",
      description: "Procura empresas (clientes e prospects) por nome, CNPJ, cidade, site ou segmento. Cliente = tem contrato ativo.",
      input_schema: obj({ texto: s("O que procurar."), somente_clientes: b("true = só clientes; false = só prospects."), segmento: e(companySegments, "Segmento."), limite }),
    },
    run: buscarEmpresas,
  },
  {
    def: {
      name: "detalhe_empresa",
      description: "Dados de uma empresa, funcionários (contatos), leads, negociações, contratos e notas.",
      input_schema: obj({ id: s("Id da empresa.") }, ["id"]),
    },
    run: detalheEmpresa,
  },
  {
    def: {
      name: "listar_tarefas",
      description: "Tarefas e follow-ups: abertas, atrasadas, de hoje, dos próximos 7 dias ou concluídas recentemente; por responsável (padrão: o usuário atual) e tipo.",
      input_schema: obj({
        filtro: { type: "string", enum: [...TASK_FILTERS], description: "Padrão: abertas." },
        responsavel: s('"eu" (padrão), "todos" (equipe toda) ou parte do nome de um usuário.'),
        tipo: e(taskTypes, "Tipo de tarefa."),
        texto: s("Título, notas ou vínculo."),
        limite,
      }),
    },
    run: listarTarefas,
  },
  {
    def: {
      name: "produtos",
      description: "Catálogo de produtos com preço, cobrança, promoção e números de cada um (contratos ativos, mensal, receita do ano, cancelados).",
      input_schema: obj({}),
    },
    run: produtos,
  },
  {
    def: {
      name: "detalhe_produto",
      description: "Desempenho de um produto: churn, tempo médio de cliente, ticket médio, LTV, motivos de cancelamento, leads do site e evolução dos últimos 12 meses.",
      input_schema: obj({ id: s("Id do produto (vem de produtos).") }, ["id"]),
    },
    run: detalheProduto,
  },
  {
    def: {
      name: "contratos",
      description: "Contratos assinados, filtrando por status (ativo/cancelado), produto e empresa.",
      input_schema: obj({ status: { type: "string", enum: ["ativo", "cancelado"], description: "Status." }, produto: s("Nome do produto."), empresa: s("Nome da empresa."), limite }),
    },
    run: contratos,
  },
  {
    def: {
      name: "referencias",
      description: "Lista os usuários do painel (responsáveis), os funis com etapas, os modelos de mensagem e os valores aceitos nos filtros. Use quando precisar resolver um nome ou não souber um valor.",
      input_schema: obj({}),
    },
    run: referencias,
  },
];
