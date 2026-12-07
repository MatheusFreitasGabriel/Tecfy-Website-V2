import "server-only";
import { getCachedAdmins, getCachedCompanies, getCachedContacts, getCachedDeals, getCachedLeads } from "@/lib/admin/crm/cache";
import { validateTaskForm, type TaskForm } from "@/lib/admin/crm/dealValidation";
import type { Actor } from "@/lib/admin/crm/leads";
import { leadQualifications, leadSources, leadStages, taskReminders, taskTypes } from "@/lib/admin/crm/options";
import {
  CONTACT_COMPANY_FROM_LEAD,
  emptyCompanyForm,
  emptyContactForm,
  emptyLeadForm,
  validateCompanyForm,
  validateContactForm,
  validateLeadForm,
  type ParsedCreateLead,
  type ParsedLink,
} from "@/lib/admin/crm/validation";
import type { ContactData, CompanyData } from "@/lib/admin/crm/types";
import { MAX_ACTION_ITEMS, createAction, type LeadActionItem, type TaskActionItem } from "../actions";
import { ToolInputError, dayKey, fmtDateTime, norm, type ToolContext } from "./format";
import type { ToolDefinition, ToolHandler } from "./types";

/**
 * Ferramentas que PROPÕEM gravações. Nada é gravado aqui: valida com os validadores das telas, resolve
 * nomes → ids, monta a prévia e cria uma proposta pendente. O usuário confirma no cartão da tela.
 */

export const digitsOf = (value: string | null | undefined) => (value ?? "").replace(/\D/g, "");
export const text = (raw: Record<string, unknown>, key: string, max = 2000) => (typeof raw[key] === "string" ? (raw[key] as string).trim().slice(0, max) : "");
export const firstError = (errors: Record<string, string>) => Object.values(errors)[0] ?? "dados inválidos";

export const PROPOSAL_NOTE =
  "Proposta criada e AINDA NÃO GRAVADA. Diga ao usuário, em uma ou duas frases, o que foi preparado e peça para conferir e clicar em Confirmar no cartão logo abaixo. Não diga que já foi criado. O resultado chega no começo da próxima mensagem do usuário.";

export async function resolveAdmin(value: string, ctx: ToolContext, admins: Actor[]): Promise<Actor> {
  const wanted = value.trim();
  if (!wanted || norm(wanted) === "eu") {
    const me = admins.find((a) => a.uid === ctx.uid);
    if (!me) throw new ToolInputError("Seu usuário não está na lista de responsáveis do painel.");
    return me;
  }
  const matches = admins.filter((a) => a.uid === wanted || norm(a.name).includes(norm(wanted)));
  if (matches.length === 1) return matches[0];
  if (!matches.length) throw new ToolInputError(`Nenhum usuário do painel chamado "${wanted}". Use referencias para ver os nomes.`);
  throw new ToolInputError(`Mais de um usuário corresponde a "${wanted}": ${matches.map((a) => a.name).join(", ")}. Pergunte qual.`);
}

export function asItems(input: Record<string, unknown>, key: string): Record<string, unknown>[] {
  const list = input[key];
  if (!Array.isArray(list) || !list.length) throw new ToolInputError(`Envie "${key}" com pelo menos 1 item.`);
  if (list.length > MAX_ACTION_ITEMS) throw new ToolInputError(`No máximo ${MAX_ACTION_ITEMS} por proposta. Divida em partes (ou, para planilhas grandes, indique a tela Leads → Importar lista).`);
  if (!list.every((item) => item && typeof item === "object" && !Array.isArray(item))) throw new ToolInputError(`Cada item de "${key}" deve ser um objeto.`);
  return list as Record<string, unknown>[];
}

// ── criar_leads ──────────────────────────────────────────────────────────────

const criarLeads: ToolHandler = async (input, ctx) => {
  const raws = asItems(input, "leads");
  const [adminRows, { leads }, { contacts }, { companies }] = await Promise.all([getCachedAdmins(), getCachedLeads(), getCachedContacts(), getCachedCompanies()]);
  const admins = adminRows.map((a) => ({ uid: a.uid, name: a.name }));
  const ownerUids = admins.map((a) => a.uid);

  const contactByEmail = new Map(contacts.filter((c) => c.email).map((c) => [c.email!.toLowerCase(), c]));
  const companyByName = new Map(companies.map((c) => [norm(c.trade_name), c]));
  const leadByEmail = new Map(leads.filter((l) => l.email ?? l.contact?.email).map((l) => [(l.email ?? l.contact?.email)!.toLowerCase(), l]));
  const leadByPhone = new Map(leads.filter((l) => digitsOf(l.phone ?? l.contact?.phone).length >= 10).map((l) => [digitsOf(l.phone ?? l.contact?.phone).slice(-9), l]));

  const items: LeadActionItem[] = [];
  const rows: string[][] = [];
  const warnings: (string | null)[] = [];
  const errors: string[] = [];
  const seenEmails = new Set<string>();

  for (const [i, raw] of raws.entries()) {
    const n = i + 1;
    const name = text(raw, "nome", 120);
    const companyName = text(raw, "empresa", 120);
    const email = text(raw, "email", 254).toLowerCase();
    const phone = text(raw, "telefone", 40);
    const label = name || companyName || `item ${n}`;
    try {
      if (!name && !companyName) throw new ToolInputError("informe o nome da pessoa ou da empresa");
      const source = text(raw, "origem", 40);
      const qualification = text(raw, "qualificacao", 40) || "a_qualificar";
      const stage = text(raw, "etapa", 40) || "novo";
      if (source && !leadSources.is(source)) throw new ToolInputError(`origem inválida "${source}"`);
      if (!leadQualifications.is(qualification)) throw new ToolInputError(`qualificação inválida "${qualification}"`);
      if (!leadStages.is(stage)) throw new ToolInputError(`etapa inválida "${stage}"`);
      const owner = await resolveAdmin(text(raw, "responsavel", 80), ctx, admins);
      const value = typeof raw.valor_estimado === "number" && Number.isFinite(raw.valor_estimado) && raw.valor_estimado >= 0 ? raw.valor_estimado : null;
      const tags = Array.isArray(raw.tags) ? raw.tags.filter((t): t is string => typeof t === "string").slice(0, 10) : [];

      const lead = validateLeadForm(
        {
          ...emptyLeadForm(owner.uid),
          title: name && companyName ? `${name} · ${companyName}` : name || companyName,
          email,
          phone,
          stage,
          qualification,
          source,
          campaign: text(raw, "campanha", 80),
          estimated_value: value === null ? "" : value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
          tags,
          notes: text(raw, "observacoes", 2000),
        },
        ownerUids,
      );
      if (!lead.ok) throw new ToolInputError(firstError(lead.errors));

      // Contato: reaproveita pelo e-mail; senão cria (sem nome de pessoa, o lead fica sem contato).
      let contact: ParsedLink<ContactData & { company_choice: string }> = { mode: "none" };
      const existingContact = email ? contactByEmail.get(email) : undefined;
      if (existingContact) contact = { mode: "existing", id: existingContact.id };
      else if (name) {
        const c = validateContactForm({ ...emptyContactForm(), name, email, phone, role: text(raw, "cargo", 120), company_choice: CONTACT_COMPANY_FROM_LEAD });
        if (!c.ok) throw new ToolInputError(firstError(c.errors));
        contact = { mode: "new", data: c.value };
      }

      // Empresa: reaproveita pelo nome exato; senão cria.
      let company: ParsedLink<CompanyData> = { mode: "none" };
      const existingCompany = companyName ? companyByName.get(norm(companyName)) : undefined;
      if (existingCompany) company = { mode: "existing", id: existingCompany.id };
      else if (companyName) {
        const c = validateCompanyForm({ ...emptyCompanyForm(), trade_name: companyName, website: text(raw, "site", 200) });
        if (!c.ok) throw new ToolInputError(firstError(c.errors));
        company = { mode: "new", data: c.value };
      }

      const parsed: ParsedCreateLead = { lead: lead.value, contact, company };
      items.push({ parsed, owner, label });

      const dupe = (email && leadByEmail.get(email)) || (digitsOf(phone).length >= 10 ? leadByPhone.get(digitsOf(phone).slice(-9)) : undefined);
      const notes = [
        dupe ? `Já existe um lead com este contato: "${dupe.title}"` : null,
        email && seenEmails.has(email) ? "E-mail repetido nesta lista" : null,
        existingContact ? "Contato já cadastrado (será reaproveitado)" : null,
        existingCompany ? "Empresa já cadastrada (será reaproveitada)" : null,
      ].filter(Boolean);
      if (email) seenEmails.add(email);
      warnings.push(notes.length ? notes.join(" · ") : null);
      rows.push([
        name || "—",
        companyName || "—",
        lead.value.email ?? "—",
        lead.value.phone ?? "—",
        lead.value.source ? leadSources.label(lead.value.source) : "—",
        leadQualifications.label(lead.value.qualification),
        owner.name,
      ]);
    } catch (error) {
      if (!(error instanceof ToolInputError)) throw error;
      errors.push(`Item ${n} (${label}): ${error.message}`);
    }
  }

  if (errors.length) throw new ToolInputError(`Nada foi proposto. Corrija ou pergunte ao usuário:\n${errors.join("\n")}`);

  const action = await createAction(
    ctx.uid,
    ctx,
    { kind: "leads", items },
    {
      title: items.length === 1 ? "Criar 1 lead" : `Criar ${items.length} leads`,
      columns: ["Nome", "Empresa", "E-mail", "Telefone", "Origem", "Qualificação", "Responsável"],
      rows,
      warnings,
    },
  );
  const avisos = warnings.flatMap((w, i) => (w ? [`${rows[i][0]}: ${w}`] : []));
  return {
    summary: `Proposta: ${action.title.toLowerCase()} — aguardando sua confirmação`,
    action,
    result: { status: "aguardando_confirmacao", proposta_id: ctx.toolUseId, itens: items.length, avisos, instrucao: PROPOSAL_NOTE },
  };
};

// ── criar_tarefas ────────────────────────────────────────────────────────────

const PARENT_TYPES: Record<string, "deal" | "lead" | "contact" | "company"> = { negociacao: "deal", lead: "lead", contato: "contact", empresa: "company" };

const criarTarefas: ToolHandler = async (input, ctx) => {
  const raws = asItems(input, "tarefas");
  const [adminRows, { leads }, { deals }, { contacts }, { companies }] = await Promise.all([getCachedAdmins(), getCachedLeads(), getCachedDeals(), getCachedContacts(), getCachedCompanies()]);
  const admins = adminRows.map((a) => ({ uid: a.uid, name: a.name }));
  const labels: Record<string, Map<string, string>> = {
    lead: new Map(leads.map((l) => [l.id, l.title])),
    deal: new Map(deals.map((d) => [d.id, d.title])),
    contact: new Map(contacts.map((c) => [c.id, c.name])),
    company: new Map(companies.map((c) => [c.id, c.trade_name])),
  };

  const items: TaskActionItem[] = [];
  const rows: string[][] = [];
  const warnings: (string | null)[] = [];
  const errors: string[] = [];

  for (const [i, raw] of raws.entries()) {
    const title = text(raw, "titulo", 120);
    const label = title || `item ${i + 1}`;
    try {
      const assignee = await resolveAdmin(text(raw, "responsavel", 80), ctx, admins);
      const linkType = text(raw, "vinculo_tipo", 20);
      const linkId = text(raw, "vinculo_id", 128);
      let parentType = "";
      let parentLabel: string | null = null;
      if (linkType || linkId) {
        parentType = PARENT_TYPES[linkType] ?? "";
        if (!parentType || !linkId) throw new ToolInputError("vínculo incompleto: informe vinculo_tipo e vinculo_id (de uma busca)");
        parentLabel = labels[parentType].get(linkId) ?? null;
        if (!parentLabel) throw new ToolInputError(`${linkType} ${linkId} não encontrado; busque o id antes`);
      }
      const remind = raw.lembrete_minutos === undefined || raw.lembrete_minutos === null ? "" : String(raw.lembrete_minutos);
      const form: Partial<TaskForm> = {
        deal_id: "",
        parent_type: parentType,
        parent_id: parentType ? linkId : "",
        title,
        type: text(raw, "tipo", 20) || "follow_up",
        due_date: text(raw, "data", 10),
        due_time: text(raw, "hora", 5) || "09:00",
        assignee_uid: assignee.uid,
        notes: text(raw, "notas", 2000),
        remind_minutes: remind,
      };
      const parsed = validateTaskForm(form, admins.map((a) => a.uid));
      if (!parsed.ok) throw new ToolInputError(firstError(parsed.errors));
      const due = parsed.value.due_at;
      items.push({ data: { ...parsed.value, due_at: due.toISOString() }, assignee, label });
      warnings.push(due.getTime() < ctx.now ? "A data/hora já passou (a tarefa nasce atrasada)" : null);
      rows.push([
        parsed.value.title,
        taskTypes.label(parsed.value.type),
        fmtDateTime(due.toISOString()) ?? "—",
        assignee.name,
        parentLabel ?? "Avulsa",
        parsed.value.remind_minutes === null || parsed.value.remind_minutes === undefined ? "—" : taskReminders.label(String(parsed.value.remind_minutes)),
      ]);
    } catch (error) {
      if (!(error instanceof ToolInputError)) throw error;
      errors.push(`Item ${i + 1} (${label}): ${error.message}`);
    }
  }

  if (errors.length) throw new ToolInputError(`Nada foi proposto. Corrija ou pergunte ao usuário:\n${errors.join("\n")}`);

  const action = await createAction(
    ctx.uid,
    ctx,
    { kind: "tasks", items },
    {
      title: items.length === 1 ? "Criar 1 tarefa" : `Criar ${items.length} tarefas`,
      columns: ["Tarefa", "Tipo", "Quando", "Responsável", "Vínculo", "Lembrete"],
      rows,
      warnings,
    },
  );
  return {
    summary: `Proposta: ${action.title.toLowerCase()} — aguardando sua confirmação`,
    action,
    result: { status: "aguardando_confirmacao", proposta_id: ctx.toolUseId, itens: items.length, hoje: dayKey(ctx.now), instrucao: PROPOSAL_NOTE },
  };
};

// ── Definições ───────────────────────────────────────────────────────────────

const enumOf = (opts: { options: readonly { value: string }[] }) => opts.options.map((o) => o.value);

export const WRITE_TOOLS: { def: ToolDefinition; run: ToolHandler }[] = [
  {
    def: {
      name: "criar_leads",
      description: `Prepara o cadastro de 1 a ${MAX_ACTION_ITEMS} leads (com contato e empresa). NÃO grava: cria um cartão para o usuário conferir e confirmar. Use quando o usuário pedir para cadastrar/adicionar leads ou colar uma lista. Contato com e-mail já cadastrado e empresa com o mesmo nome são reaproveitados. Para listas maiores, divida em várias chamadas ou indique Leads → Importar lista. Não invente dados: deixe vazio o que não foi informado.`,
      input_schema: {
        type: "object",
        additionalProperties: false,
        required: ["leads"],
        properties: {
          leads: {
            type: "array",
            minItems: 1,
            maxItems: MAX_ACTION_ITEMS,
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                nome: { type: "string", description: "Nome da pessoa (vira o contato)." },
                empresa: { type: "string", description: "Nome da empresa." },
                email: { type: "string" },
                telefone: { type: "string", description: "Com DDD, ex.: (11) 99999-9999." },
                cargo: { type: "string" },
                site: { type: "string", description: "Site da empresa." },
                origem: { type: "string", enum: enumOf(leadSources) },
                qualificacao: { type: "string", enum: enumOf(leadQualifications), description: "Padrão: a_qualificar." },
                etapa: { type: "string", enum: enumOf(leadStages), description: "Padrão: novo." },
                responsavel: { type: "string", description: '"eu" (padrão) ou o nome de um usuário do painel.' },
                valor_estimado: { type: "number", description: "Em reais." },
                campanha: { type: "string" },
                tags: { type: "array", items: { type: "string" }, maxItems: 10 },
                observacoes: { type: "string" },
              },
            },
          },
        },
      },
    },
    run: criarLeads,
  },
  {
    def: {
      name: "criar_tarefas",
      description: `Prepara de 1 a ${MAX_ACTION_ITEMS} tarefas/follow-ups. NÃO grava: cria um cartão para o usuário conferir e confirmar. Datas e horas no horário de Brasília; calcule "amanhã", "sexta" etc. a partir do <contexto>. Para ligar a tarefa a um lead/negociação/contato/empresa, busque o id antes e informe vinculo_tipo + vinculo_id.`,
      input_schema: {
        type: "object",
        additionalProperties: false,
        required: ["tarefas"],
        properties: {
          tarefas: {
            type: "array",
            minItems: 1,
            maxItems: MAX_ACTION_ITEMS,
            items: {
              type: "object",
              additionalProperties: false,
              required: ["titulo", "data"],
              properties: {
                titulo: { type: "string", description: "O que fazer (até 120 caracteres)." },
                tipo: { type: "string", enum: enumOf(taskTypes), description: "Padrão: follow_up." },
                data: { type: "string", description: "AAAA-MM-DD." },
                hora: { type: "string", description: "HH:mm (padrão 09:00)." },
                responsavel: { type: "string", description: '"eu" (padrão) ou o nome de um usuário do painel.' },
                vinculo_tipo: { type: "string", enum: Object.keys(PARENT_TYPES) },
                vinculo_id: { type: "string", description: "Id retornado por uma busca." },
                lembrete_minutos: { type: "string", enum: enumOf(taskReminders), description: "Minutos antes para lembrar." },
                notas: { type: "string" },
              },
            },
          },
        },
      },
    },
    run: criarTarefas,
  },
];
