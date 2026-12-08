/**
 * Opções dos selects do CRM (valor salvo no Firestore → rótulo em pt-BR).
 * Usado no cliente (modais) e no servidor (validação). Para mudar uma lista, edite aqui.
 * Atenção: trocar o `value` de uma opção já usada deixa os registros antigos com um valor órfão.
 */

export interface Option<T extends string = string> {
  value: T;
  label: string;
  /** Explicação curta mostrada no tooltip. */
  hint?: string;
}

function defineOptions<const T extends string>(options: readonly Option<T>[]) {
  const values = options.map((o) => o.value);
  return {
    options,
    is: (value: unknown): value is T => typeof value === "string" && (values as string[]).includes(value),
    label: (value: string | null | undefined): string => options.find((o) => o.value === value)?.label ?? "—",
    hint: (value: string | null | undefined): string | undefined => options.find((o) => o.value === value)?.hint,
  };
}

// ── Lead ─────────────────────────────────────────────────────────────────────

export const leadStages = defineOptions([
  { value: "novo", label: "Novo lead", hint: "Acabou de chegar, ninguém falou com ele ainda." },
  { value: "tentativa_contato", label: "Tentativa de contato", hint: "Já tentamos falar, sem resposta até agora." },
  { value: "qualificacao", label: "Qualificação", hint: "Em conversa para entender necessidade, prazo e orçamento." },
  { value: "reuniao_agendada", label: "Reunião agendada", hint: "Tem reunião marcada." },
  { value: "proposta_enviada", label: "Proposta enviada", hint: "Proposta enviada, aguardando retorno." },
  { value: "em_negociacao", label: "Em negociação", hint: "Virou negociação: valores e condições em discussão." },
  { value: "perdido", label: "Perdido", hint: "Não vai fechar agora." },
] as const);
export type LeadStage = (typeof leadStages.options)[number]["value"];

export const leadQualifications = defineOptions([
  { value: "a_qualificar", label: "A qualificar", hint: "Ainda não avaliado." },
  { value: "frio", label: "Frio", hint: "Pouco interesse ou sem fit no momento." },
  { value: "morno", label: "Morno", hint: "Tem interesse, mas sem urgência." },
  { value: "quente", label: "Quente", hint: "Interesse alto, pronto para proposta." },
  { value: "venda_certa", label: "Venda na certa!", hint: "Decisão tomada: só falta fechar." },
] as const);
export type LeadQualification = (typeof leadQualifications.options)[number]["value"];

/** Cada status vira um ícone na lista (ver `LeadStatusIcon`). */
export const leadStatuses = defineOptions([
  { value: "novo", label: "Novo", hint: "Lead novo, ainda não trabalhado." },
  { value: "em_andamento", label: "Em andamento", hint: "Alguém está trabalhando este lead." },
  { value: "pausado", label: "Pausado", hint: "Parado por enquanto (pediu para retomar depois)." },
  { value: "convertido", label: "Convertido", hint: "Virou negociação." },
  { value: "perdido", label: "Perdido", hint: "Desistiu ou não tem fit." },
  { value: "arquivado", label: "Arquivado", hint: "Guardado, fora do trabalho do dia a dia." },
] as const);
export type LeadStatus = (typeof leadStatuses.options)[number]["value"];

export const leadSources = defineOptions([
  { value: "website", label: "Website" },
  { value: "indicacao", label: "Indicação" },
  { value: "prospeccao_ativa", label: "Prospecção ativa" },
  { value: "linkedin", label: "LinkedIn" },
  { value: "instagram", label: "Instagram" },
  { value: "google", label: "Google" },
  { value: "evento", label: "Evento" },
  { value: "outro", label: "Outro" },
] as const);
export type LeadSource = (typeof leadSources.options)[number]["value"];

/** Como o lead entrou no CRM. Definido só no servidor, nunca enviado pelo cliente. */
export const leadEntries = defineOptions([
  { value: "manual", label: "Manual" },
  { value: "website", label: "Website" },
] as const);
export type LeadEntry = (typeof leadEntries.options)[number]["value"];

// ── Contato ──────────────────────────────────────────────────────────────────

export const contactChannels = defineOptions([
  { value: "whatsapp", label: "WhatsApp" },
  { value: "email", label: "E-mail" },
  { value: "telefone", label: "Telefone" },
  { value: "linkedin", label: "LinkedIn" },
] as const);
export type ContactChannel = (typeof contactChannels.options)[number]["value"];

export const contactConsents = defineOptions([
  { value: "nao_informada", label: "Não informada" },
  { value: "autorizada", label: "Autorizada" },
  { value: "nao_autorizada", label: "Não autorizada" },
] as const);
export type ContactConsent = (typeof contactConsents.options)[number]["value"];

// ── Empresa ──────────────────────────────────────────────────────────────────

/**
 * Segmentos (50), em ordem alfabética com "Outro" no fim. O `value` é o que fica salvo na empresa:
 * nunca renomeie nem remova um value existente (as empresas já cadastradas perderiam o segmento);
 * para mudar o texto, altere só o `label`.
 */
export const companySegments = defineOptions([
  { value: "fitness", label: "Academias e fitness" },
  { value: "advocacia", label: "Advocacia e serviços jurídicos" },
  { value: "agro", label: "Agronegócio" },
  { value: "alimentos", label: "Alimentos e bebidas" },
  { value: "arquitetura", label: "Arquitetura e interiores" },
  { value: "atacado", label: "Atacado e distribuição" },
  { value: "automotivo", label: "Automotivo e oficinas" },
  { value: "comunicacao", label: "Comunicação e mídia" },
  { value: "condominios", label: "Condomínios e administradoras" },
  { value: "construcao", label: "Construção civil" },
  { value: "consultoria", label: "Consultoria empresarial" },
  { value: "contabilidade", label: "Contabilidade" },
  { value: "cursos", label: "Cursos e treinamentos" },
  { value: "design", label: "Design gráfico" },
  { value: "educacao", label: "Educação" },
  { value: "energia", label: "Energia e energia solar" },
  { value: "engenharia", label: "Engenharia" },
  { value: "estetica", label: "Estética e beleza" },
  { value: "eventos", label: "Eventos" },
  { value: "farmacia", label: "Farmácias e drogarias" },
  { value: "financeiro", label: "Financeiro" },
  { value: "audiovisual", label: "Fotografia e audiovisual" },
  { value: "grafica", label: "Gráfica e impressão" },
  { value: "religioso", label: "Igrejas e instituições religiosas" },
  { value: "imobiliario", label: "Imobiliário" },
  { value: "industria", label: "Indústria" },
  { value: "infoprodutos", label: "Infoprodutos e criadores de conteúdo" },
  { value: "laboratorios", label: "Laboratórios e diagnósticos" },
  { value: "facilities", label: "Limpeza e facilities" },
  { value: "logistica", label: "Logística e transporte" },
  { value: "marketing", label: "Marketing e publicidade" },
  { value: "moda", label: "Moda e vestuário" },
  { value: "moveis", label: "Móveis e decoração" },
  { value: "odontologia", label: "Odontologia" },
  { value: "terceiro_setor", label: "ONGs e terceiro setor" },
  { value: "pet", label: "Pet shops e veterinária" },
  { value: "psicologia", label: "Psicologia e terapias" },
  { value: "rh", label: "Recursos humanos e recrutamento" },
  { value: "restaurantes", label: "Restaurantes e bares" },
  { value: "saude", label: "Saúde e clínicas" },
  { value: "seguranca", label: "Segurança patrimonial" },
  { value: "seguros", label: "Seguros" },
  { value: "servicos", label: "Serviços gerais" },
  { value: "setor_publico", label: "Setor público" },
  { value: "saas", label: "Software e SaaS" },
  { value: "tecnologia", label: "Tecnologia" },
  { value: "telecom", label: "Telecomunicações" },
  { value: "turismo", label: "Turismo e hotelaria" },
  { value: "varejo", label: "Varejo e e-commerce" },
  { value: "outro", label: "Outro" },
] as const);
export type CompanySegment = (typeof companySegments.options)[number]["value"];

export const companySizes = defineOptions([
  { value: "mei", label: "MEI" },
  { value: "micro", label: "Microempresa" },
  { value: "pequena", label: "Pequena empresa" },
  { value: "media", label: "Média empresa" },
  { value: "grande", label: "Grande empresa" },
] as const);
export type CompanySize = (typeof companySizes.options)[number]["value"];

/** "Estado / país": as 27 UFs do Brasil + exterior. */
export const companyRegions = defineOptions([
  { value: "AC", label: "AC · Brasil" },
  { value: "AL", label: "AL · Brasil" },
  { value: "AP", label: "AP · Brasil" },
  { value: "AM", label: "AM · Brasil" },
  { value: "BA", label: "BA · Brasil" },
  { value: "CE", label: "CE · Brasil" },
  { value: "DF", label: "DF · Brasil" },
  { value: "ES", label: "ES · Brasil" },
  { value: "GO", label: "GO · Brasil" },
  { value: "MA", label: "MA · Brasil" },
  { value: "MT", label: "MT · Brasil" },
  { value: "MS", label: "MS · Brasil" },
  { value: "MG", label: "MG · Brasil" },
  { value: "PA", label: "PA · Brasil" },
  { value: "PB", label: "PB · Brasil" },
  { value: "PR", label: "PR · Brasil" },
  { value: "PE", label: "PE · Brasil" },
  { value: "PI", label: "PI · Brasil" },
  { value: "RJ", label: "RJ · Brasil" },
  { value: "RN", label: "RN · Brasil" },
  { value: "RS", label: "RS · Brasil" },
  { value: "RO", label: "RO · Brasil" },
  { value: "RR", label: "RR · Brasil" },
  { value: "SC", label: "SC · Brasil" },
  { value: "SP", label: "SP · Brasil" },
  { value: "SE", label: "SE · Brasil" },
  { value: "TO", label: "TO · Brasil" },
  { value: "EX", label: "Exterior" },
] as const);
export type CompanyRegion = (typeof companyRegions.options)[number]["value"];

// ── Contato / Empresa: situação no cadastro ─────────────────────────────────

/** Contatos e empresas não são apagados: ficam inativos. Ausente no documento = ativo. */
export const entityStatuses = defineOptions([
  { value: "ativo", label: "Ativo", hint: "Cadastro em uso." },
  { value: "inativo", label: "Inativo", hint: "Guardado para histórico, fora do dia a dia." },
] as const);
export type EntityStatus = (typeof entityStatuses.options)[number]["value"];

// ── Negociações ──────────────────────────────────────────────────────────────

/** Status da negociação (cada um com uma cor no card: azul claro, cinza, vermelho, verde). */
export const dealStatuses = defineOptions([
  { value: "em_andamento", label: "Em andamento", hint: "Negociação ativa, em movimento no funil." },
  { value: "pausada", label: "Pausada", hint: "Parada por enquanto (cliente pediu para retomar depois)." },
  { value: "perdida", label: "Perdida", hint: "Não fechou. O motivo fica registrado." },
  { value: "vendida", label: "Vendida", hint: "Fechou! Virou contrato e a empresa é cliente." },
] as const);
export type DealStatus = (typeof dealStatuses.options)[number]["value"];

/** Como a negociação nasceu. */
export const dealOrigins = defineOptions([
  { value: "lead_website", label: "Lead do site" },
  { value: "lead_manual", label: "Lead manual" },
  { value: "manual", label: "Criada manualmente" },
] as const);
export type DealOrigin = (typeof dealOrigins.options)[number]["value"];

/** Qualificação da negociação em estrelas (1 = mais baixa, 5 = mais alta). */
export const dealQualifications = defineOptions([
  { value: "1", label: "1 estrela", hint: "A qualificar" },
  { value: "2", label: "2 estrelas", hint: "Frio" },
  { value: "3", label: "3 estrelas", hint: "Morno" },
  { value: "4", label: "4 estrelas", hint: "Quente" },
  { value: "5", label: "5 estrelas", hint: "Venda na certa" },
] as const);

/** Qualificação do lead → estrelas da negociação. */
export const STARS_FROM_LEAD_QUALIFICATION: Record<LeadQualification, number> = {
  a_qualificar: 1,
  frio: 2,
  morno: 3,
  quente: 4,
  venda_certa: 5,
};

export const taskTypes = defineOptions([
  { value: "follow_up", label: "Follow-up" },
  { value: "ligacao", label: "Ligação" },
  { value: "reuniao", label: "Reunião" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "email", label: "E-mail" },
  { value: "proposta", label: "Proposta" },
  { value: "outro", label: "Outro" },
] as const);
export type TaskType = (typeof taskTypes.options)[number]["value"];

/** Tipos de campo personalizado da negociação (por funil). */
export const customFieldTypes = defineOptions([
  { value: "text", label: "Texto" },
  { value: "number", label: "Número" },
  { value: "currency", label: "Moeda (R$)" },
  { value: "date", label: "Data" },
  { value: "select", label: "Seleção (lista)" },
  { value: "boolean", label: "Sim / Não" },
] as const);
export type CustomFieldType = (typeof customFieldTypes.options)[number]["value"];

/** Cores das etapas do funil (nome → classe de fundo/texto no Kanban). */
export const stageColors = defineOptions([
  { value: "slate", label: "Cinza" },
  { value: "blue", label: "Azul" },
  { value: "violet", label: "Roxo" },
  { value: "amber", label: "Âmbar" },
  { value: "orange", label: "Laranja" },
  { value: "green", label: "Verde" },
] as const);
export type StageColor = (typeof stageColors.options)[number]["value"];

// ── Produtos ─────────────────────────────────────────────────────────────────

/** Como o produto é cobrado. Produtos antigos sem o campo: mensal se tiver preço, senão sob consulta. */
export const productBillings = defineOptions([
  { value: "mensal", label: "Mensal", hint: "Mensalidade fixa, com fidelidade mínima." },
  { value: "sob_consulta", label: "Sob consulta", hint: "Mensalidade negociada em cada venda." },
  { value: "unico", label: "Pagamento único", hint: "Projeto ou serviço pago uma vez só (não entra no faturamento mensal)." },
] as const);
export type ProductBilling = (typeof productBillings.options)[number]["value"];

/** Ícones disponíveis para o produto (nomes ligados aos ícones Font Awesome em `productVisuals`). */
export const productIcons = defineOptions([
  { value: "rocket", label: "Foguete" },
  { value: "code", label: "Código" },
  { value: "globe", label: "Site" },
  { value: "layers", label: "Camadas" },
  { value: "mobile", label: "App" },
  { value: "cart", label: "Loja" },
  { value: "chart", label: "Dados" },
  { value: "robot", label: "Automação" },
  { value: "headset", label: "Suporte" },
  { value: "handshake", label: "Parceria" },
  { value: "gem", label: "Premium" },
  { value: "box", label: "Pacote" },
  { value: "check", label: "Check" },
  { value: "file", label: "Página" },
  { value: "bezier", label: "Design" },
  { value: "search", label: "SEO" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "gear", label: "Manutenção" },
  { value: "arrow_left", label: "Inclui o anterior" },
  { value: "money", label: "Franquia" },
  { value: "chart_bar", label: "Relatórios" },
  { value: "clock", label: "Prazo" },
  { value: "ban", label: "Sem taxa" },
  { value: "wrench", label: "Ferramentas" },
] as const);
export type ProductIcon = (typeof productIcons.options)[number]["value"];

/** Em qual aba da seção de planos do site o produto aparece. */
export const siteSections = defineOptions([
  { value: "monthly", label: "Planos Mensais" },
  { value: "oneTime", label: "Planos Únicos" },
] as const);
export type SiteSection = (typeof siteSections.options)[number]["value"];

/** Tipo de desconto da promoção. */
export const promotionKinds = defineOptions([
  { value: "percent", label: "Desconto em %" },
  { value: "fixed", label: "Preço promocional" },
] as const);
export type PromotionKind = (typeof promotionKinds.options)[number]["value"];

/** Motivos de cancelamento de contrato. */
export const cancelReasons = defineOptions([
  { value: "preco", label: "Preço" },
  { value: "insatisfacao", label: "Insatisfação com o serviço" },
  { value: "encerrou", label: "Encerrou as atividades / projeto" },
  { value: "concorrente", label: "Foi para um concorrente" },
  { value: "interno", label: "Trouxe para dentro (equipe própria)" },
  { value: "inadimplencia", label: "Inadimplência" },
  { value: "upgrade", label: "Trocou de plano" },
  { value: "outro", label: "Outro motivo" },
] as const);

/** Motivos de perda da negociação. */
export const lostReasons = defineOptions([
  { value: "preco", label: "Preço" },
  { value: "concorrente", label: "Fechou com concorrente" },
  { value: "sem_orcamento", label: "Sem orçamento" },
  { value: "sem_resposta", label: "Parou de responder" },
  { value: "timing", label: "Não é o momento" },
  { value: "sem_fit", label: "Sem fit com a solução" },
  { value: "desistiu", label: "Desistiu do projeto" },
  { value: "outro", label: "Outro motivo" },
] as const);

/** Tipos de arquivo aceitos nas negociações (só documentos). */
export const DEAL_FILE_TYPES: Record<string, { ext: string; label: string; magic: "pdf" | "zip" }> = {
  "application/pdf": { ext: "pdf", label: "PDF", magic: "pdf" },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": { ext: "docx", label: "Word", magic: "zip" },
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": { ext: "pptx", label: "PowerPoint", magic: "zip" },
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": { ext: "xlsx", label: "Excel", magic: "zip" },
};
export const DEAL_FILE_MAX_BYTES = 25 * 1024 * 1024;

/** A que a tarefa está ligada. */
export const taskParents = defineOptions([
  { value: "deal", label: "Negociação" },
  { value: "lead", label: "Lead" },
  { value: "contact", label: "Contato" },
  { value: "company", label: "Empresa" },
  { value: "campaign", label: "Campanha" },
  { value: "post", label: "Post" },
] as const);
export type TaskParentType = (typeof taskParents.options)[number]["value"];

/** Repetição da tarefa (ao concluir, a próxima é criada). */
export const taskRecurrences = defineOptions([
  { value: "daily", label: "Todo dia" },
  { value: "weekdays", label: "Dias úteis (seg–sex)" },
  { value: "weekly", label: "Toda semana" },
  { value: "monthly", label: "Todo mês" },
  { value: "every_n_days", label: "A cada N dias" },
] as const);
export type TaskRecurrenceFreq = (typeof taskRecurrences.options)[number]["value"];

/** Lembrete antes do horário (minutos). */
export const taskReminders = defineOptions([
  { value: "0", label: "Na hora" },
  { value: "5", label: "5 min antes" },
  { value: "15", label: "15 min antes" },
  { value: "30", label: "30 min antes" },
  { value: "60", label: "1 hora antes" },
  { value: "120", label: "2 horas antes" },
  { value: "1440", label: "1 dia antes" },
] as const);

// ── Marketing: campanhas ─────────────────────────────────────────────────────

/** Canal da campanha. `utm_source`/`utm_medium` sugeridos para o link rastreável (podem ser trocados). */
export const campaignChannels = defineOptions([
  { value: "google_ads", label: "Google Ads", hint: "Anúncios na pesquisa / display do Google." },
  { value: "meta_ads", label: "Meta Ads", hint: "Anúncios no Instagram e Facebook." },
  { value: "instagram", label: "Instagram orgânico", hint: "Posts, stories e bio, sem anúncio pago." },
  { value: "linkedin", label: "LinkedIn", hint: "Posts e anúncios no LinkedIn." },
  { value: "email", label: "E-mail marketing", hint: "Disparos para a base de contatos." },
  { value: "whatsapp", label: "WhatsApp", hint: "Listas de transmissão e grupos." },
  { value: "evento", label: "Evento", hint: "Feiras, palestras e encontros (use o QR Code)." },
  { value: "indicacao", label: "Indicação", hint: "Programa de indicação / parceiros." },
  { value: "outbound", label: "Prospecção ativa", hint: "Abordagem direta (ligação, mensagem, e-mail frio)." },
  { value: "outro", label: "Outro" },
] as const);
export type CampaignChannel = (typeof campaignChannels.options)[number]["value"];

/** UTM padrão por canal (o link da campanha já sai pronto). */
export const CHANNEL_UTM: Record<CampaignChannel, { source: string; medium: string }> = {
  google_ads: { source: "google", medium: "cpc" },
  meta_ads: { source: "meta", medium: "paid_social" },
  instagram: { source: "instagram", medium: "social" },
  linkedin: { source: "linkedin", medium: "social" },
  email: { source: "newsletter", medium: "email" },
  whatsapp: { source: "whatsapp", medium: "messaging" },
  evento: { source: "evento", medium: "offline" },
  indicacao: { source: "indicacao", medium: "referral" },
  outbound: { source: "outbound", medium: "outbound" },
  outro: { source: "outro", medium: "other" },
};

/** Lead que chega por uma campanha deste canal recebe esta origem quando não tem outra. */
export const CHANNEL_LEAD_SOURCE: Record<CampaignChannel, LeadSource> = {
  google_ads: "google",
  meta_ads: "instagram",
  instagram: "instagram",
  linkedin: "linkedin",
  email: "outro",
  whatsapp: "outro",
  evento: "evento",
  indicacao: "indicacao",
  outbound: "prospeccao_ativa",
  outro: "outro",
};

export const campaignObjectives = defineOptions([
  { value: "leads", label: "Gerar leads", hint: "Trazer contatos novos interessados." },
  { value: "vendas", label: "Vender", hint: "Fechar vendas de um produto ou oferta." },
  { value: "lancamento", label: "Lançamento", hint: "Apresentar um produto ou plano novo." },
  { value: "reconhecimento", label: "Reconhecimento de marca", hint: "Ser lembrado: alcance e audiência." },
  { value: "reativacao", label: "Reativar a base", hint: "Voltar a falar com leads e clientes antigos." },
] as const);
export type CampaignObjective = (typeof campaignObjectives.options)[number]["value"];

/**
 * Situação da campanha. "Planejamento", "Pausada" e "Cancelada" são escolhidas na tela; as outras
 * vêm das datas: antes do início = Agendada, no período = Ativa, depois do fim = Encerrada.
 */
export const campaignStatuses = defineOptions([
  { value: "planejamento", label: "Planejamento", hint: "Em preparação. Ainda não foi liberada." },
  { value: "agendada", label: "Agendada", hint: "Liberada, começa na data de início." },
  { value: "ativa", label: "Ativa", hint: "No ar agora (dentro do período)." },
  { value: "pausada", label: "Pausada", hint: "Parada por enquanto. O link continua registrando leads." },
  { value: "encerrada", label: "Encerrada", hint: "O período terminou." },
  { value: "cancelada", label: "Cancelada", hint: "Não vai acontecer (ou foi interrompida de vez)." },
] as const);
export type CampaignStatus = (typeof campaignStatuses.options)[number]["value"];

/** O que a tela grava; o resto da situação vem das datas. */
export const campaignManualStatuses = ["planejamento", "pausada", "cancelada"] as const;
export type CampaignManualStatus = (typeof campaignManualStatuses)[number];

export const campaignExpenseCategories = defineOptions([
  { value: "midia", label: "Mídia paga", hint: "Verba de anúncios." },
  { value: "criacao", label: "Criação", hint: "Design, vídeo, copy, fotos." },
  { value: "ferramentas", label: "Ferramentas", hint: "Assinaturas e softwares." },
  { value: "evento", label: "Evento", hint: "Estande, inscrição, viagem, brindes." },
  { value: "comissao", label: "Comissão / indicação" },
  { value: "outro", label: "Outro" },
] as const);
export type CampaignExpenseCategory = (typeof campaignExpenseCategories.options)[number]["value"];

export const campaignLinkKinds = defineOptions([
  { value: "criativo", label: "Criativo", hint: "Arte, vídeo ou texto do anúncio." },
  { value: "anuncio", label: "Anúncio no ar", hint: "Link do anúncio / post publicado." },
  { value: "briefing", label: "Briefing / documento" },
  { value: "relatorio", label: "Relatório" },
  { value: "outro", label: "Outro" },
] as const);
export type CampaignLinkKind = (typeof campaignLinkKinds.options)[number]["value"];

// ── Marketing → Operacional (canais e posts) ─────────────────────────────────

/** Rede social / meio de um canal do operacional. */
export const marketingNetworks = defineOptions([
  { value: "instagram", label: "Instagram" },
  { value: "threads", label: "Threads" },
  { value: "linkedin", label: "LinkedIn" },
  { value: "tiktok", label: "TikTok" },
  { value: "youtube", label: "YouTube" },
  { value: "x", label: "X (Twitter)" },
  { value: "facebook", label: "Facebook" },
  { value: "blog", label: "Blog" },
  { value: "newsletter", label: "Newsletter" },
  { value: "outro", label: "Outro" },
] as const);
export type MarketingNetwork = (typeof marketingNetworks.options)[number]["value"];

/** De quem é o perfil. */
export const marketingChannelKinds = defineOptions([
  { value: "empresa", label: "Empresa" },
  { value: "pessoal", label: "Pessoal" },
] as const);
export type MarketingChannelKind = (typeof marketingChannelKinds.options)[number]["value"];

/** Situação do post (da ideia à publicação). */
export const postStatuses = defineOptions([
  { value: "ideia", label: "Ideia", hint: "Só a ideia, ainda sem roteiro." },
  { value: "roteiro", label: "Roteiro", hint: "Roteiro / texto em produção." },
  { value: "pronto", label: "Pronto", hint: "Conteúdo pronto, falta publicar." },
  { value: "agendado", label: "Agendado", hint: "Programado na rede para a data planejada." },
  { value: "publicado", label: "Publicado", hint: "No ar. 14 dias depois, colete as análises." },
  { value: "descartado", label: "Descartado", hint: "Não vai ser publicado." },
] as const);
export type PostStatus = (typeof postStatuses.options)[number]["value"];

/** Tipo de conteúdo do post. */
export const postContentTypes = defineOptions([
  { value: "video", label: "Vídeo" },
  { value: "reels", label: "Reels / Short" },
  { value: "carrossel", label: "Carrossel" },
  { value: "imagem", label: "Imagem" },
  { value: "texto", label: "Texto" },
  { value: "story", label: "Story" },
  { value: "artigo", label: "Artigo" },
  { value: "live", label: "Live" },
  { value: "enquete", label: "Enquete" },
  { value: "outro", label: "Outro" },
] as const);
export type PostContentType = (typeof postContentTypes.options)[number]["value"];

/** Formato de uma métrica extra do canal. */
export const extraMetricFormats = defineOptions([
  { value: "numero", label: "Número" },
  { value: "percentual", label: "Percentual (%)" },
  { value: "tempo", label: "Tempo (segundos)" },
] as const);
export type ExtraMetricFormat = (typeof extraMetricFormats.options)[number]["value"];
