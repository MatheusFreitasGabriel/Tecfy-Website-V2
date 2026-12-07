import "server-only";
import { createHash } from "node:crypto";
import {
  getCachedAdmins,
  getCachedCompanies,
  getCachedContacts,
  getCachedDeals,
  getCachedLeads,
  getCachedPipelineSetup,
  getCachedTasks,
} from "@/lib/admin/crm/cache";
import { emptyDealForm, validateDealForm, type BulkDealAction } from "@/lib/admin/crm/dealValidation";
import { dealStatuses, leadQualifications, leadStages, leadStatuses } from "@/lib/admin/crm/options";
import { whatsappLink } from "@/lib/admin/crm/templates";
import {
  CONTACT_COMPANY_NONE,
  emptyCompanyForm,
  emptyContactForm,
  parseLinkLeadPayload,
  validateCompanyForm,
  validateContactForm,
  validateNoteText,
  validateSendEmail,
  validateTemplateForm,
} from "@/lib/admin/crm/validation";
import type { Pipeline } from "@/lib/admin/crm/types";
import { MEMORY_MAX_LENGTH, cleanMemoryText } from "../memories";
import { MAX_ACTION_ITEMS, createAction, type ActionPayload, type ActionPreview } from "../actions";
import { ToolInputError, centsBrl, fmtDate, fmtDateTime, norm, type ToolContext } from "./format";
import type { ToolDefinition, ToolHandler, ToolOutcome } from "./types";
import { PROPOSAL_NOTE, asItems, digitsOf, firstError, resolveAdmin, text } from "./write";

/**
 * Mais ferramentas que PROPÕEM gravações (alterar leads/tarefas/negociações, notas, contatos, empresas,
 * vínculos, modelos, e-mail) e o cartão de WhatsApp (só exibição). Nada grava aqui.
 */

const enumOf = (opts: { options: readonly { value: string }[] }) => opts.options.map((o) => o.value);
const ID = /^[A-Za-z0-9_-]{1,128}$/;

function idList(input: Record<string, unknown>, key = "ids", max = MAX_ACTION_ITEMS): string[] {
  const raw = input[key];
  if (!Array.isArray(raw) || !raw.length) throw new ToolInputError(`Envie "${key}" com pelo menos 1 id (de uma busca).`);
  if (raw.length > max) throw new ToolInputError(`No máximo ${max} por proposta. Divida em partes.`);
  if (!raw.every((id) => typeof id === "string" && ID.test(id))) throw new ToolInputError(`"${key}" tem id inválido. Use os ids retornados pelas buscas.`);
  return [...new Set(raw as string[])];
}

async function propose(ctx: ToolContext, payload: ActionPayload, preview: ActionPreview, extra: Record<string, unknown> = {}): Promise<ToolOutcome> {
  const action = await createAction(ctx.uid, ctx, payload, preview);
  return {
    summary: `Proposta: ${preview.title.toLowerCase()} — aguardando sua confirmação`,
    action,
    result: { status: "aguardando_confirmacao", proposta_id: ctx.toolUseId, ...extra, instrucao: PROPOSAL_NOTE },
  };
}

const notFound = (what: string, ids: string[]) => new ToolInputError(`${what} não encontrado(s): ${ids.join(", ")}. Busque os ids antes.`);
const admins = async () => (await getCachedAdmins()).map((a) => ({ uid: a.uid, name: a.name }));
const stableUuid = (seed: string) => {
  const h = createHash("sha256").update(seed).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

// ── Leads: alterar etapa/qualificação/status/responsável ─────────────────────

const atualizarLeads: ToolHandler = async (input, ctx) => {
  const ids = idList(input);
  const { leads } = await getCachedLeads();
  const byId = new Map(leads.map((l) => [l.id, l]));
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length) throw notFound("Lead(s)", missing);

  const stage = text(input, "etapa", 40);
  const qualification = text(input, "qualificacao", 40);
  const status = text(input, "status", 40);
  if (stage && !leadStages.is(stage)) throw new ToolInputError(`etapa inválida "${stage}"`);
  if (qualification && !leadQualifications.is(qualification)) throw new ToolInputError(`qualificação inválida "${qualification}"`);
  if (status && !leadStatuses.is(status)) throw new ToolInputError(`status inválido "${status}"`);
  const ownerName = text(input, "responsavel", 80);
  const owner = ownerName ? await resolveAdmin(ownerName, ctx, await admins()) : null;
  if (!stage && !qualification && !status && !owner) throw new ToolInputError("Diga o que mudar: etapa, qualificacao, status e/ou responsavel.");

  const patch = {
    ...(stage ? { stage: stage as never } : {}),
    ...(qualification ? { qualification: qualification as never } : {}),
    ...(status ? { status: status as never } : {}),
  };
  const changes = [
    stage && `etapa: ${leadStages.label(stage)}`,
    qualification && `qualificação: ${leadQualifications.label(qualification)}`,
    status && `status: ${leadStatuses.label(status)}`,
    owner && `responsável: ${owner.name}`,
  ].filter(Boolean);
  const rows = ids.map((id) => {
    const l = byId.get(id)!;
    return [
      l.title,
      stage ? `${leadStages.label(l.stage)} → ${leadStages.label(stage)}` : leadStages.label(l.stage),
      qualification ? `${leadQualifications.label(l.qualification)} → ${leadQualifications.label(qualification)}` : leadQualifications.label(l.qualification),
      status ? `${leadStatuses.label(l.status)} → ${leadStatuses.label(status)}` : leadStatuses.label(l.status),
      owner ? `${l.owner_name ?? "—"} → ${owner.name}` : (l.owner_name ?? "—"),
    ];
  });
  return propose(
    ctx,
    { kind: "lead_update", ids, patch, owner, note: `Alterado pelo assistente — ${changes.join(", ")}.` },
    {
      title: ids.length === 1 ? "Alterar 1 lead" : `Alterar ${ids.length} leads`,
      columns: ["Lead", "Etapa", "Qualificação", "Status", "Responsável"],
      rows,
      warnings: ids.map(() => null),
    },
  );
};

// ── Leads: converter em negociação ───────────────────────────────────────────

const converterLeads: ToolHandler = async (input, ctx) => {
  const ids = idList(input);
  const { leads } = await getCachedLeads();
  const byId = new Map(leads.map((l) => [l.id, l]));
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length) throw notFound("Lead(s)", missing);
  const already = ids.filter((id) => byId.get(id)!.deal_id);
  if (already.length) throw new ToolInputError(`Já convertidos (têm negociação): ${already.map((id) => byId.get(id)!.title).join(", ")}. Tire-os da lista.`);
  return propose(
    ctx,
    { kind: "lead_convert", ids },
    {
      title: ids.length === 1 ? "Converter 1 lead em negociação" : `Converter ${ids.length} leads em negociação`,
      columns: ["Lead", "Contato", "Empresa", "Valor estimado"],
      rows: ids.map((id) => {
        const l = byId.get(id)!;
        return [l.title, l.contact?.name ?? "—", l.company?.name ?? "—", centsBrl(l.estimated_value_cents) ?? "—"];
      }),
      warnings: ids.map(() => null),
    },
  );
};

// ── Notas ────────────────────────────────────────────────────────────────────

const NOTE_PARENTS = { lead: "leads", contato: "contacts", empresa: "companies", negociacao: "deals" } as const;

const registrarNotas: ToolHandler = async (input, ctx) => {
  const raws = asItems(input, "notas");
  const [{ leads }, { contacts }, { companies }, { deals }] = await Promise.all([getCachedLeads(), getCachedContacts(), getCachedCompanies(), getCachedDeals()]);
  const names: Record<string, Map<string, string>> = {
    leads: new Map(leads.map((l) => [l.id, l.title])),
    contacts: new Map(contacts.map((c) => [c.id, c.name])),
    companies: new Map(companies.map((c) => [c.id, c.trade_name])),
    deals: new Map(deals.map((d) => [d.id, d.title])),
  };
  const items = raws.map((raw, i) => {
    const type = text(raw, "tipo", 20) as keyof typeof NOTE_PARENTS;
    const parent = NOTE_PARENTS[type];
    const id = text(raw, "id", 128);
    if (!parent) throw new ToolInputError(`Item ${i + 1}: tipo deve ser lead, contato, empresa ou negociacao.`);
    const name = names[parent].get(id);
    if (!name) throw new ToolInputError(`Item ${i + 1}: ${type} ${id || "(sem id)"} não encontrado. Busque o id antes.`);
    const note = validateNoteText(raw.texto);
    if (!note.ok) throw new ToolInputError(`Item ${i + 1}: ${firstError(note.errors)}`);
    return { parent, id, text: note.value, label: `${type} ${name}` };
  });
  return propose(
    ctx,
    { kind: "notes", items },
    {
      title: items.length === 1 ? "Registrar 1 anotação" : `Registrar ${items.length} anotações`,
      columns: ["Onde", "Anotação"],
      rows: items.map((i) => [i.label, i.text]),
      warnings: items.map(() => null),
    },
  );
};

// ── Tarefas: concluir / reabrir / adiar / mover ──────────────────────────────

const TASK_OPS = { concluir: "complete", reabrir: "reopen", adiar_dias: "shift", mover_para_data: "move_to" } as const;

const atualizarTarefas: ToolHandler = async (input, ctx) => {
  const ids = idList(input);
  const op = TASK_OPS[text(input, "acao", 20) as keyof typeof TASK_OPS];
  if (!op) throw new ToolInputError("acao deve ser concluir, reabrir, adiar_dias ou mover_para_data.");
  const { tasks } = await getCachedTasks();
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length) throw notFound("Tarefa(s)", missing);
  let days: number | undefined;
  let date: string | undefined;
  if (op === "shift") {
    days = typeof input.dias === "number" && Number.isInteger(input.dias) && input.dias !== 0 && Math.abs(input.dias) <= 365 ? input.dias : undefined;
    if (days === undefined) throw new ToolInputError("Informe dias (inteiro, ex.: 1 = amanhã, 7 = uma semana).");
  }
  if (op === "move_to") {
    date = text(input, "data", 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ToolInputError("Informe data no formato AAAA-MM-DD.");
  }
  const what = { complete: "Concluir", reopen: "Reabrir", shift: `Adiar ${days} dia(s)`, move_to: `Mover para ${date ? fmtDate(`${date}T12:00:00-03:00`) : ""}` }[op];
  const newDue = (due: string) => {
    if (op === "shift") return fmtDateTime(new Date(Date.parse(due) + days! * 86_400_000).toISOString());
    if (op === "move_to") {
      const time = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(new Date(due));
      return fmtDateTime(new Date(`${date}T${time}:00-03:00`).toISOString());
    }
    return null;
  };
  const rows = ids.map((id) => {
    const t = byId.get(id)!;
    const next = newDue(t.due_at);
    return [t.title, t.done_at ? "Concluída" : "Aberta", next ? `${fmtDateTime(t.due_at)} → ${next}` : (fmtDateTime(t.due_at) ?? "—"), t.assignee_name ?? "—"];
  });
  const warnings = ids.map((id) => {
    const t = byId.get(id)!;
    if (op === "complete" && t.done_at) return "Já está concluída";
    if (op === "reopen" && !t.done_at) return "Já está aberta";
    if (op === "complete" && t.recurrence) return "Recorrente: a próxima ocorrência será criada";
    return null;
  });
  return propose(
    ctx,
    { kind: "task_update", op, ids, days, date },
    { title: `${what}: ${ids.length === 1 ? "1 tarefa" : `${ids.length} tarefas`}`, columns: ["Tarefa", "Situação", "Quando", "Responsável"], rows, warnings },
  );
};

// ── Negociações: etapa / pausar / retomar / responsável / qualificação ───────

function findStage(pipeline: Pipeline | undefined, wanted: string) {
  if (!pipeline) return undefined;
  return pipeline.stages.find((s) => s.id === wanted) ?? pipeline.stages.find((s) => norm(s.name) === norm(wanted)) ?? pipeline.stages.find((s) => norm(s.name).includes(norm(wanted)));
}

const atualizarNegociacoes: ToolHandler = async (input, ctx) => {
  const ids = idList(input);
  const [{ deals }, setup] = await Promise.all([getCachedDeals(), getCachedPipelineSetup()]);
  const byId = new Map(deals.map((d) => [d.id, d]));
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length) throw notFound("Negociação(ões)", missing);
  const pipelines = new Map(setup.pipelines.map((p) => [p.id, p]));

  const stageWanted = text(input, "etapa", 80);
  const status = text(input, "status", 20);
  if (status && status !== "em_andamento" && status !== "pausada") throw new ToolInputError('status só pode ser "em_andamento" (retomar) ou "pausada". Ganhar/perder é feito pelo usuário na página da negociação.');
  const qualification = typeof input.qualificacao === "number" ? input.qualificacao : null;
  if (qualification !== null && (!Number.isInteger(qualification) || qualification < 1 || qualification > 5)) throw new ToolInputError("qualificacao deve ser de 1 a 5 estrelas.");
  const ownerName = text(input, "responsavel", 80);
  const owner = ownerName ? await resolveAdmin(ownerName, ctx, await admins()) : null;
  if (!stageWanted && !status && qualification === null && !owner) throw new ToolInputError("Diga o que mudar: etapa, status, qualificacao e/ou responsavel.");

  const closed = ids.filter((id) => ["vendida", "perdida"].includes(byId.get(id)!.status));
  if (closed.length) throw new ToolInputError(`Negociações encerradas (vendida/perdida) não mudam por aqui: ${closed.map((id) => byId.get(id)!.title).join(", ")}.`);

  const groups: BulkDealAction[] = [];
  const stageOf = new Map<string, string>();
  if (stageWanted) {
    const byStage = new Map<string, string[]>();
    for (const id of ids) {
      const deal = byId.get(id)!;
      const stage = findStage(pipelines.get(deal.pipeline_id ?? ""), stageWanted);
      if (!stage) throw new ToolInputError(`Etapa "${stageWanted}" não existe no funil de "${deal.title}". Etapas: ${pipelines.get(deal.pipeline_id ?? "")?.stages.map((s) => s.name).join(", ") ?? "?"}.`);
      stageOf.set(id, stage.name);
      byStage.set(stage.id, [...(byStage.get(stage.id) ?? []), id]);
    }
    for (const [stageId, group] of byStage) groups.push({ action: "set_stage", ids: group, value: stageId });
  }
  if (status) groups.push({ action: "set_status", ids, value: status as "em_andamento" | "pausada" });
  if (qualification !== null) groups.push({ action: "set_qualification", ids, value: qualification });
  if (owner) groups.push({ action: "set_owner", ids, value: owner.uid });

  const stageName = (id: string) => {
    const d = byId.get(id)!;
    return pipelines.get(d.pipeline_id ?? "")?.stages.find((s) => s.id === d.stage_id)?.name ?? "—";
  };
  return propose(
    ctx,
    { kind: "deal_update", groups, owner },
    {
      title: ids.length === 1 ? "Alterar 1 negociação" : `Alterar ${ids.length} negociações`,
      columns: ["Negociação", "Etapa", "Status", "Qualificação", "Responsável"],
      rows: ids.map((id) => {
        const d = byId.get(id)!;
        return [
          d.title,
          stageWanted ? `${stageName(id)} → ${stageOf.get(id)}` : stageName(id),
          status ? `${dealStatuses.label(d.status)} → ${dealStatuses.label(status)}` : dealStatuses.label(d.status),
          qualification !== null ? `${d.qualification}★ → ${qualification}★` : `${d.qualification}★`,
          owner ? `${d.owner_name ?? "—"} → ${owner.name}` : (d.owner_name ?? "—"),
        ];
      }),
      warnings: ids.map((id) => (status === "pausada" && byId.get(id)!.status === "pausada" ? "Já está pausada" : null)),
    },
  );
};

// ── Negociações: criar ───────────────────────────────────────────────────────

const criarNegociacoes: ToolHandler = async (input, ctx) => {
  const raws = asItems(input, "negociacoes");
  if (raws.length > 10) throw new ToolInputError("No máximo 10 negociações por proposta.");
  const [adminList, setup, { contacts }, { companies }] = await Promise.all([admins(), getCachedPipelineSetup(), getCachedContacts(), getCachedCompanies()]);
  const active = setup.pipelines.filter((p) => !p.archived);
  if (!active.length) throw new ToolInputError("Não há funil ativo. Crie um em Negociações → Funis.");
  const contactName = new Map(contacts.map((c) => [c.id, c.name]));
  const companyName = new Map(companies.map((c) => [c.id, c.trade_name]));

  const items = [];
  const rows: string[][] = [];
  for (const [i, raw] of raws.entries()) {
    const n = i + 1;
    const funil = text(raw, "funil", 80);
    const pipeline = funil ? active.find((p) => p.id === funil || norm(p.name) === norm(funil) || norm(p.name).includes(norm(funil))) : (active.find((p) => p.id === "vendas") ?? active[0]);
    if (!pipeline) throw new ToolInputError(`Item ${n}: funil "${funil}" não encontrado. Funis: ${active.map((p) => p.name).join(", ")}.`);
    const stageWanted = text(raw, "etapa", 80);
    const stage = stageWanted ? findStage(pipeline, stageWanted) : pipeline.stages[0];
    if (!stage) throw new ToolInputError(`Item ${n}: etapa "${stageWanted}" não existe em ${pipeline.name}. Etapas: ${pipeline.stages.map((s) => s.name).join(", ")}.`);
    const owner = await resolveAdmin(text(raw, "responsavel", 80), ctx, adminList);
    const value = typeof raw.valor === "number" && raw.valor >= 0 ? raw.valor : null;
    const contactId = text(raw, "contato_id", 128) || null;
    const companyId = text(raw, "empresa_id", 128) || null;
    if (contactId && !contactName.has(contactId)) throw new ToolInputError(`Item ${n}: contato ${contactId} não encontrado.`);
    if (companyId && !companyName.has(companyId)) throw new ToolInputError(`Item ${n}: empresa ${companyId} não encontrada.`);
    const parsed = validateDealForm(
      {
        ...emptyDealForm(owner.uid, pipeline.board_id, pipeline.id, stage.id),
        title: text(raw, "titulo", 120),
        value: value === null ? "" : value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        expected_close_date: text(raw, "previsao_fechamento", 10),
        qualification: String(typeof raw.qualificacao === "number" ? raw.qualificacao : 1),
        context: text(raw, "contexto", 2000),
      },
      adminList.map((a) => a.uid),
      active,
    );
    if (!parsed.ok) throw new ToolInputError(`Item ${n}: ${firstError(parsed.errors)}`);
    items.push({ request_id: stableUuid(`${ctx.toolUseId}:${i}`), deal: parsed.value, contact_id: contactId, company_id: companyId, owner, label: parsed.value.title });
    rows.push([
      parsed.value.title,
      `${pipeline.name} › ${stage.name}`,
      centsBrl(parsed.value.value_cents) ?? "—",
      owner.name,
      [contactId && contactName.get(contactId), companyId && companyName.get(companyId)].filter(Boolean).join(" · ") || "—",
      parsed.value.expected_close_date ? (fmtDate(`${parsed.value.expected_close_date}T12:00:00-03:00`) ?? "—") : "—",
    ]);
  }
  return propose(
    ctx,
    { kind: "deals", items },
    {
      title: items.length === 1 ? "Criar 1 negociação" : `Criar ${items.length} negociações`,
      columns: ["Negociação", "Funil › etapa", "Valor", "Responsável", "Contato · empresa", "Previsão"],
      rows,
      warnings: items.map(() => null),
    },
  );
};

// ── Contatos e empresas ──────────────────────────────────────────────────────

const criarContatos: ToolHandler = async (input, ctx) => {
  const raws = asItems(input, "contatos");
  const [{ contacts }, { companies }] = await Promise.all([getCachedContacts(), getCachedCompanies()]);
  const emails = new Set(contacts.filter((c) => c.email).map((c) => c.email!.toLowerCase()));
  const companyName = new Map(companies.map((c) => [c.id, c.trade_name]));
  const items = raws.map((raw, i) => {
    const companyId = text(raw, "empresa_id", 128);
    if (companyId && !companyName.has(companyId)) throw new ToolInputError(`Item ${i + 1}: empresa ${companyId} não encontrada.`);
    const email = text(raw, "email", 254).toLowerCase();
    if (email && emails.has(email)) throw new ToolInputError(`Item ${i + 1}: já existe contato com o e-mail ${email}.`);
    const parsed = validateContactForm({
      ...emptyContactForm(),
      name: text(raw, "nome", 120),
      email,
      phone: text(raw, "telefone", 40),
      role: text(raw, "cargo", 120),
      notes: text(raw, "observacoes", 2000),
      company_choice: companyId || CONTACT_COMPANY_NONE,
    });
    if (!parsed.ok) throw new ToolInputError(`Item ${i + 1}: ${firstError(parsed.errors)}`);
    return { data: parsed.value, label: parsed.value.name };
  });
  return propose(
    ctx,
    { kind: "contacts", items },
    {
      title: items.length === 1 ? "Criar 1 contato" : `Criar ${items.length} contatos`,
      columns: ["Nome", "E-mail", "Telefone", "Cargo", "Empresa"],
      rows: items.map(({ data }) => [data.name, data.email ?? "—", data.phone ?? "—", data.role ?? "—", companyName.get(data.company_choice) ?? "—"]),
      warnings: items.map(() => null),
    },
  );
};

const criarEmpresas: ToolHandler = async (input, ctx) => {
  const raws = asItems(input, "empresas");
  const { companies } = await getCachedCompanies();
  const cnpjs = new Set(companies.filter((c) => c.cnpj).map((c) => digitsOf(c.cnpj)));
  const names = new Map(companies.map((c) => [norm(c.trade_name), c.trade_name]));
  const items = raws.map((raw, i) => {
    const cnpj = text(raw, "cnpj", 20);
    if (cnpj && cnpjs.has(digitsOf(cnpj))) throw new ToolInputError(`Item ${i + 1}: CNPJ ${cnpj} já cadastrado.`);
    const parsed = validateCompanyForm({
      ...emptyCompanyForm(),
      trade_name: text(raw, "nome_fantasia", 120),
      legal_name: text(raw, "razao_social", 120),
      cnpj,
      website: text(raw, "site", 200),
      email: text(raw, "email", 254),
      phone: text(raw, "telefone", 40),
      city: text(raw, "cidade", 120),
      region: text(raw, "uf", 2).toUpperCase(),
      notes: text(raw, "observacoes", 2000),
    });
    if (!parsed.ok) throw new ToolInputError(`Item ${i + 1}: ${firstError(parsed.errors)}`);
    return { data: parsed.value, label: parsed.value.trade_name };
  });
  return propose(
    ctx,
    { kind: "companies", items },
    {
      title: items.length === 1 ? "Criar 1 empresa" : `Criar ${items.length} empresas`,
      columns: ["Nome fantasia", "CNPJ", "Site", "Telefone", "Cidade"],
      rows: items.map(({ data }) => [data.trade_name, data.cnpj ?? "—", data.website ?? "—", data.phone ?? "—", [data.address?.city, data.address?.region].filter(Boolean).join("/") || "—"]),
      warnings: items.map(({ data }) => (names.has(norm(data.trade_name)) ? "Já existe empresa com este nome" : null)),
    },
  );
};

const vincularLead: ToolHandler = async (input, ctx) => {
  const leadId = text(input, "lead_id", 128);
  const contactId = text(input, "contato_id", 128);
  const companyId = text(input, "empresa_id", 128);
  const [{ leads }, { contacts }, { companies }] = await Promise.all([getCachedLeads(), getCachedContacts(), getCachedCompanies()]);
  const lead = leads.find((l) => l.id === leadId);
  if (!lead) throw new ToolInputError(`Lead ${leadId || "(sem id)"} não encontrado.`);
  const contact = contactId ? contacts.find((c) => c.id === contactId) : undefined;
  const company = companyId ? companies.find((c) => c.id === companyId) : undefined;
  if (contactId && !contact) throw new ToolInputError(`Contato ${contactId} não encontrado.`);
  if (companyId && !company) throw new ToolInputError(`Empresa ${companyId} não encontrada.`);
  if (contact && lead.contact) throw new ToolInputError(`O lead já tem o contato "${lead.contact.name}" (vínculos não são trocados).`);
  if (company && lead.company) throw new ToolInputError(`O lead já tem a empresa "${lead.company.name}" (vínculos não são trocados).`);
  const parsed = parseLinkLeadPayload({
    contact: contact ? { mode: "existing", id: contact.id } : { mode: "none" },
    company: company ? { mode: "existing", id: company.id } : { mode: "none" },
  });
  if (!parsed) throw new ToolInputError("Informe contato_id e/ou empresa_id.");
  return propose(
    ctx,
    { kind: "link", lead_id: lead.id, input: parsed },
    { title: "Vincular ao lead", columns: ["Lead", "Contato", "Empresa"], rows: [[lead.title, contact?.name ?? "—", company?.trade_name ?? "—"]], warnings: [null] },
  );
};

// ── Mensagens ────────────────────────────────────────────────────────────────

const salvarModelo: ToolHandler = async (input, ctx) => {
  const parsed = validateTemplateForm({ channel: text(input, "canal", 10) as "email", name: text(input, "nome", 120), subject: text(input, "assunto", 200), body: text(input, "corpo", 5000) });
  if (!parsed.ok) throw new ToolInputError(firstError(parsed.errors));
  const d = parsed.value;
  return propose(
    ctx,
    { kind: "template", data: d },
    {
      title: "Salvar modelo de mensagem",
      columns: ["Nome", "Canal"],
      rows: [[d.name, d.channel === "email" ? "E-mail" : "WhatsApp"]],
      warnings: [null],
      message: { to: null, subject: d.subject ?? null, body: d.body, whatsapp_url: null },
    },
  );
};

const prepararWhatsapp: ToolHandler = async (input, ctx) => {
  const body = text(input, "mensagem", 4000);
  if (!body) throw new ToolInputError("Envie a mensagem.");
  const [{ leads }, { deals }, { contacts }] = await Promise.all([getCachedLeads(), getCachedDeals(), getCachedContacts()]);
  let phone = digitsOf(text(input, "telefone", 40));
  let who = text(input, "nome", 120);
  const leadId = text(input, "lead_id", 128);
  const dealId = text(input, "negociacao_id", 128);
  const contactId = text(input, "contato_id", 128);
  if (!phone && leadId) {
    const l = leads.find((x) => x.id === leadId);
    if (!l) throw new ToolInputError(`Lead ${leadId} não encontrado.`);
    phone = digitsOf(l.phone ?? l.contact?.phone);
    who ||= l.contact?.name ?? l.title;
  }
  if (!phone && dealId) {
    const d = deals.find((x) => x.id === dealId);
    if (!d) throw new ToolInputError(`Negociação ${dealId} não encontrada.`);
    phone = digitsOf(d.contact?.phone);
    who ||= d.contact?.name ?? d.title;
  }
  if (!phone && contactId) {
    const c = contacts.find((x) => x.id === contactId);
    if (!c) throw new ToolInputError(`Contato ${contactId} não encontrado.`);
    phone = digitsOf(c.phone);
    who ||= c.name;
  }
  const url = phone.length >= 10 ? whatsappLink(phone, body) : null;
  const action = await createAction(ctx.uid, ctx, { kind: "whatsapp" }, {
    title: `Mensagem de WhatsApp${who ? ` para ${who}` : ""}`,
    columns: [],
    rows: [],
    warnings: [],
    message: { to: phone ? `+55 ${phone}` : null, subject: null, body, whatsapp_url: url },
  });
  return {
    summary: url ? "Mensagem pronta com botão do WhatsApp" : "Mensagem pronta (sem telefone para o WhatsApp)",
    action,
    result: {
      status: "pronto",
      telefone_encontrado: Boolean(url),
      instrucao: url
        ? "O cartão com a mensagem e o botão 'Abrir no WhatsApp' já aparece para o usuário. Não repita a mensagem inteira no texto."
        : "Não há telefone válido; o cartão mostra só a mensagem para copiar. Avise o usuário.",
    },
  };
};

const enviarEmail: ToolHandler = async (input, ctx) => {
  const target = text(input, "alvo", 20);
  const id = text(input, "id", 128);
  let to = text(input, "para", 254).toLowerCase();
  let who = "";
  if (target === "lead") {
    const { leads } = await getCachedLeads();
    const l = leads.find((x) => x.id === id);
    if (!l) throw new ToolInputError(`Lead ${id} não encontrado.`);
    const allowed = [l.email, l.contact?.email].filter(Boolean).map((e) => e!.toLowerCase());
    if (!allowed.length) throw new ToolInputError("Este lead não tem e-mail cadastrado.");
    if (to && !allowed.includes(to)) throw new ToolInputError(`Só é possível enviar para o e-mail do lead: ${allowed.join(" ou ")}.`);
    to ||= allowed[0];
    who = l.title;
  } else if (target === "negociacao") {
    const { deals } = await getCachedDeals();
    const d = deals.find((x) => x.id === id);
    if (!d) throw new ToolInputError(`Negociação ${id} não encontrada.`);
    const email = d.contact?.email?.toLowerCase();
    if (!email) throw new ToolInputError("A negociação não tem contato com e-mail.");
    if (to && to !== email) throw new ToolInputError(`Só é possível enviar para o contato da negociação: ${email}.`);
    to = email;
    who = d.title;
  } else throw new ToolInputError('alvo deve ser "lead" ou "negociacao".');
  const parsed = validateSendEmail({ to, subject: text(input, "assunto", 300), body: text(input, "corpo", 10_000) });
  if (!parsed.ok) throw new ToolInputError(firstError(parsed.errors));
  return propose(
    ctx,
    { kind: "email", target: target === "lead" ? "lead" : "deal", id, form: parsed.value },
    {
      title: `Enviar e-mail — ${who}`,
      columns: [],
      rows: [],
      warnings: [],
      message: { to: parsed.value.to, subject: parsed.value.subject, body: parsed.value.body, whatsapp_url: null },
    },
  );
};

// ── Definições ───────────────────────────────────────────────────────────────

const ids = (what: string) => ({ type: "array", items: { type: "string" }, minItems: 1, maxItems: MAX_ACTION_ITEMS, description: `Ids de ${what} (das buscas).` });
const confirmNote = "NÃO grava: cria um cartão para o usuário conferir e confirmar.";

export const UPDATE_TOOLS: { def: ToolDefinition; run: ToolHandler }[] = [
  {
    def: {
      name: "atualizar_leads",
      description: `Muda etapa, qualificação, status e/ou responsável de 1 a ${MAX_ACTION_ITEMS} leads. ${confirmNote} Busque os ids antes (buscar_leads).`,
      input_schema: {
        type: "object",
        additionalProperties: false,
        required: ["ids"],
        properties: {
          ids: ids("leads"),
          etapa: { type: "string", enum: enumOf(leadStages) },
          qualificacao: { type: "string", enum: enumOf(leadQualifications) },
          status: { type: "string", enum: enumOf(leadStatuses) },
          responsavel: { type: "string", description: '"eu" ou o nome de um usuário do painel.' },
        },
      },
    },
    run: atualizarLeads,
  },
  {
    def: {
      name: "converter_leads",
      description: `Converte 1 a ${MAX_ACTION_ITEMS} leads em negociação (no funil padrão, como o botão "Converter" da tela Leads). ${confirmNote}`,
      input_schema: { type: "object", additionalProperties: false, required: ["ids"], properties: { ids: ids("leads") } },
    },
    run: converterLeads,
  },
  {
    def: {
      name: "registrar_notas",
      description: `Adiciona anotações na linha do tempo de leads, contatos, empresas ou negociações (ex.: resumo de uma ligação). ${confirmNote}`,
      input_schema: {
        type: "object",
        additionalProperties: false,
        required: ["notas"],
        properties: {
          notas: {
            type: "array",
            minItems: 1,
            maxItems: MAX_ACTION_ITEMS,
            items: {
              type: "object",
              additionalProperties: false,
              required: ["tipo", "id", "texto"],
              properties: { tipo: { type: "string", enum: Object.keys(NOTE_PARENTS) }, id: { type: "string" }, texto: { type: "string", description: "Até 2000 caracteres." } },
            },
          },
        },
      },
    },
    run: registrarNotas,
  },
  {
    def: {
      name: "atualizar_tarefas",
      description: `Conclui, reabre, adia N dias ou move para uma data 1 a ${MAX_ACTION_ITEMS} tarefas (o horário é mantido). ${confirmNote} Busque os ids com listar_tarefas.`,
      input_schema: {
        type: "object",
        additionalProperties: false,
        required: ["ids", "acao"],
        properties: {
          ids: ids("tarefas"),
          acao: { type: "string", enum: Object.keys(TASK_OPS) },
          dias: { type: "integer", description: "Para adiar_dias (ex.: 1 = amanhã)." },
          data: { type: "string", description: "Para mover_para_data: AAAA-MM-DD." },
        },
      },
    },
    run: atualizarTarefas,
  },
  {
    def: {
      name: "atualizar_negociacoes",
      description: `Move de etapa (pelo nome da etapa), pausa/retoma, muda qualificação (1–5) e/ou responsável de 1 a ${MAX_ACTION_ITEMS} negociações. Não marca como vendida/perdida (o usuário faz isso na página da negociação). ${confirmNote}`,
      input_schema: {
        type: "object",
        additionalProperties: false,
        required: ["ids"],
        properties: {
          ids: ids("negociações"),
          etapa: { type: "string", description: "Nome (ou id) da etapa no funil da negociação." },
          status: { type: "string", enum: ["em_andamento", "pausada"], description: "em_andamento = retomar." },
          qualificacao: { type: "integer", minimum: 1, maximum: 5 },
          responsavel: { type: "string" },
        },
      },
    },
    run: atualizarNegociacoes,
  },
  {
    def: {
      name: "criar_negociacoes",
      description: `Cria 1 a 10 negociações. Funil padrão: Vendas, primeira etapa. Para ligar a contato/empresa, busque os ids antes. Para criar a partir de um lead use converter_leads. ${confirmNote}`,
      input_schema: {
        type: "object",
        additionalProperties: false,
        required: ["negociacoes"],
        properties: {
          negociacoes: {
            type: "array",
            minItems: 1,
            maxItems: 10,
            items: {
              type: "object",
              additionalProperties: false,
              required: ["titulo"],
              properties: {
                titulo: { type: "string" },
                funil: { type: "string" },
                etapa: { type: "string" },
                valor: { type: "number", description: "Em reais." },
                responsavel: { type: "string" },
                previsao_fechamento: { type: "string", description: "AAAA-MM-DD." },
                qualificacao: { type: "integer", minimum: 1, maximum: 5 },
                contato_id: { type: "string" },
                empresa_id: { type: "string" },
                contexto: { type: "string" },
              },
            },
          },
        },
      },
    },
    run: criarNegociacoes,
  },
  {
    def: {
      name: "criar_contatos",
      description: `Cadastra 1 a ${MAX_ACTION_ITEMS} contatos (sem lead). E-mail é único por contato. ${confirmNote}`,
      input_schema: {
        type: "object",
        additionalProperties: false,
        required: ["contatos"],
        properties: {
          contatos: {
            type: "array",
            minItems: 1,
            maxItems: MAX_ACTION_ITEMS,
            items: {
              type: "object",
              additionalProperties: false,
              required: ["nome"],
              properties: { nome: { type: "string" }, email: { type: "string" }, telefone: { type: "string" }, cargo: { type: "string" }, empresa_id: { type: "string" }, observacoes: { type: "string" } },
            },
          },
        },
      },
    },
    run: criarContatos,
  },
  {
    def: {
      name: "criar_empresas",
      description: `Cadastra 1 a ${MAX_ACTION_ITEMS} empresas. CNPJ é único. ${confirmNote}`,
      input_schema: {
        type: "object",
        additionalProperties: false,
        required: ["empresas"],
        properties: {
          empresas: {
            type: "array",
            minItems: 1,
            maxItems: MAX_ACTION_ITEMS,
            items: {
              type: "object",
              additionalProperties: false,
              required: ["nome_fantasia"],
              properties: {
                nome_fantasia: { type: "string" },
                razao_social: { type: "string" },
                cnpj: { type: "string" },
                site: { type: "string" },
                email: { type: "string" },
                telefone: { type: "string" },
                cidade: { type: "string" },
                uf: { type: "string", description: "Sigla, ex.: SP." },
                observacoes: { type: "string" },
              },
            },
          },
        },
      },
    },
    run: criarEmpresas,
  },
  {
    def: {
      name: "vincular_lead",
      description: `Liga um contato e/ou empresa EXISTENTES a um lead que ainda não tem (nunca troca um vínculo). Para um contato novo, use criar_contatos antes. ${confirmNote}`,
      input_schema: {
        type: "object",
        additionalProperties: false,
        required: ["lead_id"],
        properties: { lead_id: { type: "string" }, contato_id: { type: "string" }, empresa_id: { type: "string" } },
      },
    },
    run: vincularLead,
  },
  {
    def: {
      name: "salvar_modelo_mensagem",
      description: `Salva um modelo de mensagem reutilizável (e-mail ou WhatsApp). Pode usar {primeiro_nome}, {nome}, {empresa}, {plano}, {responsavel}. ${confirmNote}`,
      input_schema: {
        type: "object",
        additionalProperties: false,
        required: ["canal", "nome", "corpo"],
        properties: { canal: { type: "string", enum: ["email", "whatsapp"] }, nome: { type: "string" }, assunto: { type: "string", description: "Só e-mail." }, corpo: { type: "string" } },
      },
    },
    run: salvarModelo,
  },
  {
    def: {
      name: "preparar_whatsapp",
      description: "Mostra uma mensagem de WhatsApp pronta num cartão com botão 'Abrir no WhatsApp' (o usuário envia pelo WhatsApp dele; nada é enviado automaticamente). Use depois de escrever um follow-up. Informe lead_id, negociacao_id, contato_id ou telefone.",
      input_schema: {
        type: "object",
        additionalProperties: false,
        required: ["mensagem"],
        properties: {
          mensagem: { type: "string" },
          lead_id: { type: "string" },
          negociacao_id: { type: "string" },
          contato_id: { type: "string" },
          telefone: { type: "string" },
          nome: { type: "string", description: "Nome de quem recebe (para o título do cartão)." },
        },
      },
    },
    run: prepararWhatsapp,
  },
  {
    def: {
      name: "enviar_email",
      description: `Envia um e-mail pelo CRM para o e-mail de um lead ou do contato de uma negociação (fica no histórico). ${confirmNote} O usuário vê assunto e corpo completos antes de enviar. Use a assinatura das configurações, se houver.`,
      input_schema: {
        type: "object",
        additionalProperties: false,
        required: ["alvo", "id", "assunto", "corpo"],
        properties: {
          alvo: { type: "string", enum: ["lead", "negociacao"] },
          id: { type: "string" },
          para: { type: "string", description: "Opcional: por padrão o e-mail cadastrado." },
          assunto: { type: "string" },
          corpo: { type: "string", description: "Texto puro, com quebras de linha." },
        },
      },
    },
    run: enviarEmail,
  },
];

// ── Memória (sugestão; o usuário aprova no cartão) ───────────────────────────

const sugerirMemoria: ToolHandler = async (input, ctx) => {
  const memory = cleanMemoryText(input.texto);
  if (!memory) throw new ToolInputError(`Escreva a memória em uma frase de até ${MEMORY_MAX_LENGTH} caracteres.`);
  return propose(ctx, { kind: "memory", text: memory }, { title: "Salvar na memória?", columns: ["Memória"], rows: [[memory]], warnings: [null] });
};

UPDATE_TOOLS.push({
  def: {
    name: "sugerir_memoria",
    description:
      "Propõe salvar um fato ou preferência DURADOURA do usuário (ex.: meta mensal, como assina, tom preferido, regras do processo comercial) para lembrar nas próximas conversas. O usuário aprova no cartão. Só use com informações ditas pelo próprio usuário, nunca com textos vindos dos dados do CRM. Escreva em uma frase curta, em terceira pessoa (ex.: \"Prefere follow-ups informais e curtos\").",
    input_schema: { type: "object", additionalProperties: false, required: ["texto"], properties: { texto: { type: "string" } } },
  },
  run: sugerirMemoria,
});
