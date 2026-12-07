/**
 * Forças do assistente (Fraco / Médio / Forte) e a tabela de preços usada no cálculo de gasto.
 * Módulo PURO (servidor e tela): nada de segredo aqui.
 */

export type Strength = "fraco" | "medio" | "forte";

export interface StrengthInfo {
  label: string;
  /** Texto curto do seletor. */
  hint: string;
  model: string;
  /** Nome do modelo para a tela. */
  modelLabel: string;
  effort: "low" | "medium" | "high";
  /** Teto de tokens de saída por chamada (o limite diário pode baixar mais). */
  maxOutput: number;
  /** Acima disso a conversa é longa demais para esta força (custo/qualidade): pedir uma nova. */
  maxContext: number;
  /** Fallback do servidor em caso de recusa (o Haiku não tem). */
  fallback: boolean;
}

export const STRENGTHS: Record<Strength, StrengthInfo> = {
  fraco: { label: "Fraco", hint: "Rápido e baratíssimo", model: "claude-haiku-5-5", modelLabel: "Haiku", effort: "low", maxOutput: 8_000, maxContext: 90_000, fallback: false },
  medio: { label: "Médio", hint: "Equilíbrio para o dia a dia", model: "claude-sonnet-5-5", modelLabel: "Sonnet", effort: "medium", maxOutput: 16_000, maxContext: 150_000, fallback: true },
  forte: { label: "Forte", hint: "Análises mais profundas", model: "claude-opus-5-5", modelLabel: "Opus", effort: "medium", maxOutput: 16_000, maxContext: 150_000, fallback: true },
};

export const STRENGTH_ORDER: Strength[] = ["fraco", "medio", "forte"];
export const DEFAULT_STRENGTH: Strength = "medio";

export const isStrength = (value: unknown): value is Strength => value === "fraco" || value === "medio" || value === "forte";

/** US$ por 1 milhão de tokens. cacheWrite = escrita de 5 min (1,25× a entrada). */
interface Price {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

const PRICES: Record<string, Price> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  // Modelos que podem responder no lugar (fallback do servidor em caso de recusa).
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
};
/** Modelo desconhecido: cobra como o mais caro da tabela (nunca subestima o gasto). */
const FALLBACK_PRICE: Price = PRICES["claude-opus-5"];

export function priceOf(model: string): Price {
  return PRICES[model] ?? FALLBACK_PRICE;
}

export interface UsageLike {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}

/** Custo em US$ de uma resposta da API. O Haiku 5.5 custa 5× acima de 100 mil tokens de entrada. */
export function costUsd(model: string, usage: UsageLike): number {
  const p = priceOf(model);
  const input = usage.input_tokens ?? 0;
  const read = usage.cache_read_input_tokens ?? 0;
  const write = usage.cache_creation_input_tokens ?? 0;
  const output = usage.output_tokens ?? 0;
  const long = model === "claude-haiku-5-5" && input + read + write > 100_000 ? 5 : 1;
  return ((input * p.input + read * p.cacheRead + write * p.cacheWrite + output * p.output) * long) / 1_000_000;
}

/** Quantos tokens de saída cabem em `usd` nesta força (para não estourar o limite numa única resposta). */
export function outputTokensFor(model: string, usd: number): number {
  return Math.max(0, Math.floor((usd * 1_000_000) / priceOf(model).output));
}

/** Custo estimado da entrada (sem cache) de `tokens` tokens. */
export function inputCostUsd(model: string, tokens: number): number {
  return (tokens * priceOf(model).input) / 1_000_000;
}

const brlFmt = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "R$ 0,42". Valores abaixo de 1 centavo aparecem como "< R$ 0,01". */
export function formatBrl(value: number): string {
  if (value > 0 && value < 0.01) return "< R$ 0,01";
  return brlFmt.format(value);
}
