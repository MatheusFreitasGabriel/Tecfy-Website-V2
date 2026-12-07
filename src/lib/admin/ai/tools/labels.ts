/** Nome de cada ferramenta como aparece na tela ("Consultando …"). Módulo PURO. */
const LABELS: Record<string, string> = {
  resumo_geral: "Resumo geral do CRM",
  itens_de_atencao: "O que precisa de atenção",
  receita_por_mes: "Receita por mês",
  buscar_leads: "Busca de leads",
  detalhe_lead: "Detalhes do lead",
  buscar_negociacoes: "Busca de negociações",
  detalhe_negociacao: "Detalhes da negociação",
  buscar_contatos: "Busca de contatos",
  detalhe_contato: "Detalhes do contato",
  buscar_empresas: "Busca de empresas",
  detalhe_empresa: "Detalhes da empresa",
  listar_tarefas: "Tarefas",
  produtos: "Produtos",
  detalhe_produto: "Desempenho do produto",
  contratos: "Contratos",
  referencias: "Responsáveis, funis e opções",
  criar_leads: "Cadastro de leads",
  criar_tarefas: "Agendamento de tarefas",
  atualizar_leads: "Alteração de leads",
  converter_leads: "Conversão de leads",
  registrar_notas: "Anotações",
  atualizar_tarefas: "Alteração de tarefas",
  atualizar_negociacoes: "Alteração de negociações",
  criar_negociacoes: "Criação de negociações",
  criar_contatos: "Cadastro de contatos",
  criar_empresas: "Cadastro de empresas",
  vincular_lead: "Vínculo do lead",
  salvar_modelo_mensagem: "Modelo de mensagem",
  preparar_whatsapp: "Mensagem de WhatsApp",
  enviar_email: "Envio de e-mail",
  sugerir_memoria: "Sugestão de memória",
};

export function toolLabel(name: string): string {
  return LABELS[name] ?? name;
}
