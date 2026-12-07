import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import type { ActionView } from "../chatTypes";
import type { ToolContext } from "./format";

export type ToolDefinition = Anthropic.Beta.BetaTool;

export interface ToolOutcome {
  /** Vai para a IA (JSON). */
  result: unknown;
  /** Resumo curto para a tela ("12 leads encontrados"). */
  summary: string;
  /** Proposta de gravação criada (cartão de confirmação na tela). */
  action?: ActionView;
}

export type ToolHandler = (input: Record<string, unknown>, ctx: ToolContext) => Promise<ToolOutcome>;
