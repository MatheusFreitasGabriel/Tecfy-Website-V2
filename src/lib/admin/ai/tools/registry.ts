import "server-only";
import { ToolInputError, clampResult, type ToolContext } from "./format";
import type { ActionView } from "../chatTypes";
import { READ_TOOLS } from "./read";
import type { ToolDefinition, ToolHandler } from "./types";
import { UPDATE_TOOLS } from "./update";
import { WRITE_TOOLS } from "./write";

/**
 * Todas as ferramentas do assistente, em ordem FIXA (o conjunto de ferramentas faz parte do cache e do
 * raciocínio guardado: mudar entre mensagens de uma conversa invalida os dois).
 */
const ALL: { def: ToolDefinition; run: ToolHandler }[] = [...READ_TOOLS, ...WRITE_TOOLS, ...UPDATE_TOOLS];

const HANDLERS = new Map(ALL.map((t) => [t.def.name, t.run]));

export const TOOL_DEFINITIONS: ToolDefinition[] = ALL.map((t) => t.def);

export interface ToolRunResult {
  content: string;
  summary: string | null;
  isError: boolean;
  /** Proposta de gravação (cartão de confirmação). */
  action: ActionView | null;
}

/** Roda uma ferramenta pedida pela IA. Erros viram resultado com is_error (a IA pode corrigir e tentar de novo). */
export async function runTool(name: string, input: unknown, ctx: ToolContext): Promise<ToolRunResult> {
  const handler = HANDLERS.get(name);
  if (!handler) return { content: `Ferramenta desconhecida: ${name}`, summary: "Ferramenta desconhecida", isError: true, action: null };
  if (!input || typeof input !== "object" || Array.isArray(input)) return { content: "Entrada inválida: envie um objeto JSON.", summary: "Entrada inválida", isError: true, action: null };
  try {
    const outcome = await handler(input as Record<string, unknown>, ctx);
    return { content: clampResult(outcome.result), summary: outcome.summary, isError: false, action: outcome.action ?? null };
  } catch (error) {
    if (error instanceof ToolInputError) return { content: error.message, summary: error.message.split("\n")[0], isError: true, action: null };
    console.error(`ai tool ${name} error`, error instanceof Error ? error.message : "unknown");
    return { content: "Erro interno ao consultar os dados. Tente de novo ou avise o usuário.", summary: "Erro ao consultar", isError: true, action: null };
  }
}
