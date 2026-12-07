import "server-only";

/**
 * Ajudantes das ferramentas: formatação em pt-BR (Brasília), leitura das entradas da IA e
 * agregações. As entradas vêm do modelo: trate tudo como não confiável e valide.
 */

export class ToolInputError extends Error {}

export interface ToolContext {
  uid: string;
  userName: string;
  now: number;
  /** Conversa e chamada da ferramenta (as propostas de gravação ficam ligadas a elas). */
  conversationId: string;
  toolUseId: string;
}

const TZ = "America/Sao_Paulo";
const dateFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" });
const dateTimeFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const dayKeyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const moneyFmt = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** Reais → "R$ 1.234,56". */
export const brl = (reais: number | null | undefined) => (typeof reais === "number" ? moneyFmt.format(reais) : null);
/** Centavos (leads/negociações) → "R$ 1.234,56". */
export const centsBrl = (cents: number | null | undefined) => (typeof cents === "number" ? moneyFmt.format(cents / 100) : null);
export const fmtDate = (iso: string | null | undefined) => (iso ? dateFmt.format(new Date(iso)) : null);
export const fmtDateTime = (iso: string | null | undefined) => (iso ? dateTimeFmt.format(new Date(iso)) : null);
/** "AAAA-MM-DD" em Brasília. */
export const dayKey = (value: string | number | Date) => dayKeyFmt.format(new Date(value));
export const pct = (ratio: number | null | undefined) => (typeof ratio === "number" ? `${(ratio * 100).toFixed(1).replace(".", ",")}%` : null);
export const DAY_MS = 86_400_000;

/** Minúsculas e sem acento (busca). */
export const norm = (value: string | null | undefined) =>
  (value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

/** Todos os termos da busca aparecem em algum dos campos? */
export function matchesText(query: string | null, ...fields: (string | null | undefined)[]): boolean {
  if (!query) return true;
  const haystack = norm(fields.filter(Boolean).join(" "));
  return norm(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((term) => haystack.includes(term));
}

// ── Leitura das entradas ─────────────────────────────────────────────────────

type Input = Record<string, unknown>;

export function optString(input: Input, key: string, max = 200): string | null {
  const value = input[key];
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw new ToolInputError(`"${key}" deve ser texto.`);
  return value.trim().slice(0, max) || null;
}

export function optEnum<T extends string>(input: Input, key: string, is: (v: unknown) => v is T): T | null {
  const value = input[key];
  if (value === undefined || value === null || value === "") return null;
  if (!is(value)) throw new ToolInputError(`Valor inválido em "${key}": ${JSON.stringify(value)}.`);
  return value;
}

export function optNumber(input: Input, key: string, min: number, max: number): number | null {
  const value = input[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) throw new ToolInputError(`"${key}" deve ser um número entre ${min} e ${max}.`);
  return value;
}

export function optBool(input: Input, key: string): boolean | null {
  const value = input[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== "boolean") throw new ToolInputError(`"${key}" deve ser true ou false.`);
  return value;
}

export function reqId(input: Input, key = "id"): string {
  const value = input[key];
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw new ToolInputError(`"${key}" inválido. Use o id retornado por uma busca.`);
  return value;
}

/** "AAAA-MM-DD" → início do dia em Brasília (ms). `end` = fim do dia. */
export function optDay(input: Input, key: string, end = false): number | null {
  const value = optString(input, key, 10);
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new ToolInputError(`"${key}" deve estar no formato AAAA-MM-DD.`);
  const ms = Date.parse(`${value}T${end ? "23:59:59.999" : "00:00:00"}-03:00`);
  if (Number.isNaN(ms)) throw new ToolInputError(`Data inválida em "${key}".`);
  return ms;
}

export const limitOf = (input: Input, fallback = 30) => optNumber(input, "limite", 1, 100) ?? fallback;

/** Dentro do período [from, to] (ms)? Sem data = fora quando há filtro. */
export function inRange(iso: string | null | undefined, from: number | null, to: number | null): boolean {
  if (from === null && to === null) return true;
  if (!iso) return false;
  const t = Date.parse(iso);
  return (from === null || t >= from) && (to === null || t <= to);
}

/** Contagem por chave, do maior para o menor. */
export function countBy<T>(items: T[], key: (item: T) => string): { valor: string; quantidade: number }[] {
  const map = new Map<string, number>();
  for (const item of items) {
    const k = key(item);
    map.set(k, (map.get(k) ?? 0) + 1);
  }
  return [...map.entries()].map(([valor, quantidade]) => ({ valor, quantidade })).sort((a, b) => b.quantidade - a.quantidade);
}

/** Resultado final de uma ferramenta: corta textos longos para não estourar contexto/custo. */
export function clampResult(value: unknown, maxChars = 14_000): string {
  const json = JSON.stringify(value);
  if (json.length <= maxChars) return json;
  return `${json.slice(0, maxChars)}…[resultado cortado: refine os filtros ou use "limite" menor]`;
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
