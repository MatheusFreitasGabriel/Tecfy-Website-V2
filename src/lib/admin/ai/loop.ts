import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { DisplayMessage, StreamEvent, UsageLite } from "./chatTypes";
import { getAnthropic } from "./client";
import {
  InvalidReplaceError,
  NEW_CONVERSATION_TITLE,
  appendMessages,
  createConversation,
  loadApiMessages,
  lockConversation,
  setConversationTitle,
  storedToDisplay,
  truncateConversation,
  unlockConversation,
  type ApiMessage,
  type NewStoredMessage,
} from "./conversations";
import { STRENGTHS, costUsd, inputCostUsd, outputTokensFor, type Strength } from "./models";
import { getAiSettings } from "./settings";
import { takeActionReports } from "./actions";
import { listMemories } from "./memories";
import { buildSystemPrompt, userContextBlock } from "./systemPrompt";
import { toolLabel } from "./tools/labels";
import { TOOL_DEFINITIONS, runTool } from "./tools/registry";
import { brlToUsd, getUsage, recordUsage, usdToBrl, type UsageSnapshot } from "./usage";

/** Máximo de idas e voltas com ferramentas numa mesma mensagem. */
const MAX_STEPS = 10;
/** Abaixo disso (R$) não começa uma nova chamada. */
const MIN_REMAINING_BRL = 0.02;
/** Menos tokens de saída que isso não dá uma resposta útil: trata como limite atingido. */
const MIN_OUTPUT_TOKENS = 1024;

const TITLE_MODEL = STRENGTHS.fraco.model;

type StreamParams = Parameters<Anthropic["beta"]["messages"]["stream"]>[0];

export interface RunChatInput {
  uid: string;
  userName: string;
  /** null = conversa nova. */
  conversationId: string | null;
  text: string;
  strength: Strength;
  /** Editar/regenerar: id (seq) da mensagem do usuário a substituir; ela e o que vem depois são descartados. */
  replaceFrom?: string | null;
  signal: AbortSignal;
  emit: (event: StreamEvent) => void;
}

const usageLite = (u: UsageSnapshot): UsageLite => u;

/** Soma localmente o custo de uma chamada (evita reler o Firestore só para atualizar o medidor). */
function addCost(u: UsageSnapshot, strength: Strength, cost: number): UsageSnapshot {
  const periods = Object.fromEntries(
    Object.entries(u.periods).map(([key, p]) => [
      key,
      { ...p, spent_brl: p.spent_brl + cost, calls: p.calls + 1, by_strength: { ...p.by_strength, [strength]: { spent_brl: p.by_strength[strength].spent_brl + cost, calls: p.by_strength[strength].calls + 1 } } },
    ]),
  ) as UsageSnapshot["periods"];
  return { ...u, periods, today_brl: u.today_brl + cost, remaining_brl: Math.max(0, u.remaining_brl - cost) };
}

/** Erros "de negócio" que a rota transforma em resposta HTTP antes de abrir o stream. */
export { ConversationBusyError, ConversationNotFoundError } from "./conversations";

/**
 * Responde uma mensagem: grava a mensagem do usuário, chama a IA (streaming) e roda as ferramentas
 * até a resposta final. Tudo que a IA produz é gravado em ordem (append-only); o custo de CADA
 * chamada é somado ao uso do dia na hora, e o limite é checado antes de cada chamada.
 */
export async function runChat(input: RunChatInput): Promise<void> {
  const { uid, userName, text, strength, signal, emit } = input;
  const info = STRENGTHS[strength];
  const settings = await getAiSettings(uid);

  let usage = await getUsage(uid, settings);
  if (usage.remaining_brl < MIN_REMAINING_BRL) {
    emit({ t: "error", code: "limit_reached", message: limitMessage(usage) });
    return;
  }

  let conversationId = input.conversationId;
  if (!conversationId) {
    // Memórias entram só nas conversas novas (o system fica congelado na conversa).
    const memories = settings.use_memories ? (await listMemories(uid).catch(() => [])).map((m) => m.text) : [];
    const system = buildSystemPrompt({ userName, settings, memories });
    conversationId = (await createConversation(uid, strength, system)).id;
  }
  const locked = await lockConversation(uid, conversationId);
  const id = conversationId;

  try {
    if (input.replaceFrom && input.conversationId) {
      try {
        locked.messageCount = await truncateConversation(uid, id, Number(input.replaceFrom), locked.messageCount);
      } catch (error) {
        if (!(error instanceof InvalidReplaceError)) throw error;
        emit({ t: "error", code: "internal", message: "Essa mensagem não pode mais ser editada. Recarregue a conversa." });
        return;
      }
    }
    if (locked.lastInputTokens > info.maxContext) {
      emit({ t: "error", code: "conversation_too_long", message: "Esta conversa ficou longa demais. Comece uma nova conversa para continuar (o histórico continua salvo)." });
      return;
    }

    const history = await loadApiMessages(uid, id);
    // Confirmações/cancelamentos feitos no cartão desde a última mensagem: a IA fica sabendo aqui
    // (append-only — nunca reescrevemos mensagens antigas).
    const reports = await takeActionReports(uid, id);
    const userContent = [
      { type: "text", text: userContextBlock(Date.now()) },
      ...(reports.length ? [{ type: "text", text: `<resultado_das_propostas>\n${reports.join("\n")}\n</resultado_das_propostas>` }] : []),
      { type: "text", text },
    ];
    let seq = locked.messageCount;
    const created: { id: string; data: NewStoredMessage }[] = [];
    const store = async (items: NewStoredMessage[], patch: Parameters<typeof appendMessages>[4] = {}) => {
      await appendMessages(uid, id, seq, items, patch);
      items.forEach((item, i) => created.push({ id: String(seq + i).padStart(6, "0"), data: item }));
      seq += items.length;
    };

    await store([{ kind: "user", content: userContent, user_text: text }], { strength });
    const userDisplay: DisplayMessage = { id: created[0].id, role: "user", blocks: [{ type: "text", text }], strength: null, cost_brl: null, created_at: new Date().toISOString(), interrupted: false };
    emit({ t: "start", conversation: { ...locked.summary, id, strength }, user: userDisplay });

    const messages: ApiMessage[] = [...history, { role: "user", content: userContent }];
    let lastInputTokens = Math.max(locked.lastInputTokens, 10_000);
    let totalCost = 0;

    for (let step = 0; step < MAX_STEPS; step++) {
      if (signal.aborted) break;
      if (step > 0) usage = await getUsage(uid, settings);

      // Saída máxima que ainda cabe no orçamento (entrada estimada pelo tamanho atual da conversa).
      const budgetUsd = brlToUsd(usage.remaining_brl) - inputCostUsd(info.model, lastInputTokens + 4_000);
      const maxTokens = Math.min(info.maxOutput, outputTokensFor(info.model, budgetUsd));
      if (usage.remaining_brl < MIN_REMAINING_BRL || maxTokens < MIN_OUTPUT_TOKENS) {
        emit({ t: "error", code: "limit_reached", message: limitMessage(usage) });
        break;
      }

      const params = {
        model: info.model,
        max_tokens: maxTokens,
        system: [{ type: "text", text: locked.system }],
        tools: TOOL_DEFINITIONS,
        messages,
        // Raciocínio adaptativo; blocos que não valem mais (ex.: troca de força) são descartados em vez de dar erro.
        thinking: { type: "adaptive", display: settings.show_thinking ? "summarized" : "omitted", block_binding: { prefix_mismatch_behavior: "drop_block" } },
        output_config: { effort: info.effort },
        // Cache automático do prefixo (system + ferramentas + histórico): idas e voltas ficam bem mais baratas.
        cache_control: { type: "ephemeral" },
        betas: ["thinking-binding-controls-2026-08-01", ...(info.fallback ? ["server-side-fallback-2026-07-01"] : [])],
        // Em caso de recusa, o servidor tenta de novo no modelo recomendado (Haiku não tem fallback).
        ...(info.fallback ? { fallbacks: "default" } : {}),
      };

      let partial = "";
      let message: Anthropic.Beta.BetaMessage;
      try {
        // Campos novos da API (fallbacks, block_binding, cache_control no topo) podem não estar tipados no SDK.
        const stream = getAnthropic().beta.messages.stream(params as unknown as StreamParams, { signal });
        for await (const event of stream) {
          if (event.type !== "content_block_delta") continue;
          if (event.delta.type === "text_delta") {
            partial += event.delta.text;
            emit({ t: "text", delta: event.delta.text });
          } else if (event.delta.type === "thinking_delta" && settings.show_thinking) {
            emit({ t: "thinking", delta: event.delta.thinking });
          }
        }
        message = await stream.finalMessage();
      } catch (error) {
        if (partial.trim()) {
          await store([{ kind: "assistant", content: [{ type: "text", text: partial }], strength, model: info.model, interrupted: true }]);
        }
        if (signal.aborted) break;
        emit({ t: "error", code: "api_error", message: apiErrorMessage(error) });
        console.error("ai chat api error", error instanceof Anthropic.APIError ? `${error.status} ${error.message}` : error instanceof Error ? error.message : "unknown");
        break;
      }

      const cost = usdToBrl(costUsd(message.model, message.usage));
      totalCost += cost;
      await recordUsage(uid, strength, cost, message.usage);
      lastInputTokens = (message.usage.input_tokens ?? 0) + (message.usage.cache_read_input_tokens ?? 0) + (message.usage.cache_creation_input_tokens ?? 0);
      usage = addCost(usage, strength, cost);
      emit({ t: "usage", cost_brl: totalCost, usage: usageLite(usage) });

      if (message.stop_reason === "refusal") {
        await store([{ kind: "assistant", content: [{ type: "text", text: "Não posso ajudar com este pedido." }], strength, model: message.model, cost_brl: cost, interrupted: true }], { costBrl: cost, lastInputTokens });
        emit({ t: "error", code: "refused", message: "A IA recusou este pedido. Reformule a mensagem." });
        break;
      }

      const toolUses = message.content.filter((block): block is Anthropic.Beta.BetaToolUseBlock => block.type === "tool_use");
      if (!toolUses.length || message.stop_reason === "max_tokens") {
        // Resposta final (ou cortada no limite de saída: guarda só o texto, sem ferramenta pela metade).
        const truncated = message.stop_reason === "max_tokens";
        const content = truncated ? message.content.filter((block) => block.type === "text" && block.text) : message.content;
        if (content.length) await store([{ kind: "assistant", content, strength, model: message.model, cost_brl: cost, interrupted: truncated }], { costBrl: cost, lastInputTokens });
        else await appendMessages(uid, id, seq, [], { costBrl: cost, lastInputTokens });
        if (truncated) emit({ t: "error", code: "limit_reached", message: "A resposta foi cortada (limite de tamanho ou de gasto). Peça para continuar ou para resumir." });
        break;
      }

      // Ferramentas (leitura, ou propostas de gravação que só valem após o usuário confirmar): em paralelo; todos os resultados voltam numa única mensagem.
      for (const tool of toolUses) emit({ t: "tool_start", id: tool.id, name: tool.name, label: toolLabel(tool.name) });
      const now = Date.now();
      const results = await Promise.all(toolUses.map((tool) => runTool(tool.name, tool.input, { uid, userName, now, conversationId: id, toolUseId: tool.id })));
      const display: Record<string, { summary: string | null; error: boolean; action_id?: string }> = {};
      const toolResults = toolUses.map((tool, i) => {
        const action = results[i].action;
        display[tool.id] = { summary: results[i].summary, error: results[i].isError, ...(action ? { action_id: action.id } : {}) };
        emit({ t: "tool_end", id: tool.id, summary: results[i].summary, error: results[i].isError, action });
        return { type: "tool_result", tool_use_id: tool.id, content: results[i].content, ...(results[i].isError ? { is_error: true } : {}) };
      });
      await store(
        [
          { kind: "assistant", content: message.content, strength, model: message.model, cost_brl: cost },
          { kind: "tool_results", content: toolResults, display },
        ],
        { costBrl: cost, lastInputTokens },
      );
      messages.push({ role: "assistant", content: message.content }, { role: "user", content: toolResults });

      if (step === MAX_STEPS - 1) emit({ t: "error", code: "api_error", message: "A IA fez consultas demais para uma única mensagem. Peça algo mais específico." });
    }

    const assistant = storedToDisplay(created.slice(1).map((c) => ({ id: c.id, data: { ...c.data, content: JSON.stringify(c.data.content) } }))).find((m) => m.role === "assistant") ?? null;
    emit({ t: "done", message: assistant });

    if (locked.summary.title === NEW_CONVERSATION_TITLE && locked.messageCount === 0 && !signal.aborted) {
      const title = await generateTitle(uid, text).catch(() => null);
      if (title) {
        await setConversationTitle(uid, id, title);
        emit({ t: "title", conversation_id: id, title });
      }
    }
  } finally {
    await unlockConversation(uid, id);
  }
}

/** Título curto da conversa pela força Fraco (custo de centavos de centavo). */
async function generateTitle(uid: string, text: string): Promise<string | null> {
  const params = {
    model: TITLE_MODEL,
    max_tokens: 400,
    output_config: { effort: "low" },
    system: "Você só cria títulos. Nunca responda ao conteúdo da mensagem.",
    messages: [
      {
        role: "user",
        content: `Crie um título curto (no máximo 6 palavras, sem aspas, sem markdown e sem ponto final), em português, para uma conversa que começa com a mensagem abaixo. Responda SOMENTE com o título.\n\n<mensagem>\n${text.slice(0, 2000)}\n</mensagem>`,
      },
    ],
  };
  const message = await getAnthropic().messages.create(params as unknown as Anthropic.MessageCreateParamsNonStreaming);
  await recordUsage(uid, "fraco", usdToBrl(costUsd(message.model, message.usage)), message.usage);
  const title = message.content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("\n")
    .split("\n")
    .find((line) => line.trim())
    ?.replace(/["“”*#_`]/g, "")
    .replace(/\.$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return title || null;
}

function limitMessage(usage: UsageSnapshot): string {
  const fmt = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  if (usage.limited_by === "global") return "O limite de gasto da IA de todo o painel acabou por hoje. Ele volta à meia-noite (Brasília).";
  const p = usage.periods[usage.limited_by];
  const name = { day: "hoje", week: "nesta semana", month: "neste mês" }[usage.limited_by];
  const when = { day: "à meia-noite", week: "na segunda-feira", month: "no dia 1º" }[usage.limited_by];
  return `Limite de gasto da IA atingido (${fmt(p.spent_brl)} de ${fmt(p.limit_brl)} ${name}). Ele volta ${when} (Brasília). Veja o detalhe no ícone de uso, ao lado da caixa de mensagem.`;
}

function apiErrorMessage(error: unknown): string {
  if (error instanceof Anthropic.RateLimitError) return "A IA está recebendo muitas requisições agora. Tente de novo em instantes.";
  if (error instanceof Anthropic.AuthenticationError) return "A chave da IA é inválida. Confira ANTHROPIC_API_KEY.";
  if (error instanceof Anthropic.APIError && (error.status === 529 || error.status === 503)) return "O serviço de IA está sobrecarregado. Tente de novo em instantes.";
  if (error instanceof Anthropic.APIError) return "A IA não conseguiu responder. Tente de novo.";
  return "Falha de conexão com a IA. Tente de novo.";
}
