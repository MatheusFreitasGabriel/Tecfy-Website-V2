/**
 * Tipos compartilhados entre o servidor e a tela do assistente (módulo PURO).
 * A rota do chat responde em NDJSON: uma linha JSON (`StreamEvent`) por evento.
 */
import type { Strength } from "./models";

export type DisplayBlock =
  | { type: "text"; text: string }
  | { type: "thinking"; text: string }
  | { type: "tool"; id: string; name: string; label: string; summary: string | null; error: boolean; action?: ActionView | null };

export type ActionStatus = "pending" | "executing" | "done" | "partial" | "failed" | "rejected" | "expired" | "ready";

export type ActionKind =
  | "leads"
  | "tasks"
  | "lead_update"
  | "lead_convert"
  | "notes"
  | "task_update"
  | "deal_update"
  | "deals"
  | "contacts"
  | "companies"
  | "link"
  | "template"
  | "email"
  | "whatsapp"
  | "memory";

export interface MemoryView {
  id: string;
  text: string;
  /** manual = digitada pelo usuário; ai = sugerida pela IA e aprovada. */
  source: "manual" | "ai";
  created_at: string;
}

/** Proposta de gravação feita pela IA: só vira dado quando o usuário confirma no cartão. */
export interface ActionView {
  id: string;
  kind: ActionKind;
  title: string;
  columns: string[];
  rows: string[][];
  /** Avisos por linha (ex.: e-mail já existe), mesmo índice de `rows`. */
  warnings: (string | null)[];
  /** Mensagem pronta (e-mail / WhatsApp / modelo): mostrada por inteiro no cartão. */
  message: { to: string | null; subject: string | null; body: string; whatsapp_url: string | null } | null;
  status: ActionStatus;
  /** Texto do resultado depois de confirmar/cancelar. */
  result: string | null;
  /** Links para o que foi criado. */
  links: { label: string; path: string }[];
}

export interface DisplayMessage {
  id: string;
  role: "user" | "assistant";
  blocks: DisplayBlock[];
  /** Força usada na resposta (assistente). */
  strength: Strength | null;
  /** Custo da resposta (assistente), em R$. */
  cost_brl: number | null;
  created_at: string | null;
  /** Resposta interrompida (botão Parar, erro ou limite). */
  interrupted: boolean;
  /** 👍/👎 do usuário (respostas). */
  feedback?: "up" | "down" | null;
}

export interface ConversationSummary {
  id: string;
  title: string;
  pinned: boolean;
  strength: Strength;
  updated_at: string | null;
  cost_brl: number;
}

export type UsagePeriodKey = "day" | "week" | "month";

export interface UsagePeriod {
  spent_brl: number;
  /** Limite que vale (o do usuário, nunca acima do teto do servidor). */
  limit_brl: number;
  server_limit_brl: number;
  /** Chamadas à API no período. */
  calls: number;
  /** Quando o período zera (ISO). */
  resets_at: string;
  by_strength: Record<Strength, { spent_brl: number; calls: number }>;
}

/** Gasto do assistente: dia, semana (segunda a domingo) e mês, em R$, com o detalhe por agente. */
export interface UsageDetail {
  today_brl: number;
  daily_limit_brl: number;
  /** Quanto ainda pode gastar agora (o menor saldo entre dia, semana, mês e o teto global). */
  remaining_brl: number;
  /** Qual limite está mais perto de acabar. */
  limited_by: UsagePeriodKey | "global";
  periods: Record<UsagePeriodKey, UsagePeriod>;
}

export type UsageLite = UsageDetail;

export type StreamEvent =
  | { t: "start"; conversation: ConversationSummary; user: DisplayMessage }
  | { t: "text"; delta: string }
  | { t: "thinking"; delta: string }
  | { t: "tool_start"; id: string; name: string; label: string }
  | { t: "tool_end"; id: string; summary: string | null; error: boolean; action?: ActionView | null }
  | { t: "usage"; cost_brl: number; usage: UsageLite }
  | { t: "title"; conversation_id: string; title: string }
  | { t: "error"; code: ChatErrorCode; message: string }
  | { t: "done"; message: DisplayMessage | null };

export type ChatErrorCode =
  | "limit_reached"
  | "rate_limited"
  | "conversation_too_long"
  | "busy"
  | "not_configured"
  | "refused"
  | "api_error"
  | "internal";

export const MAX_USER_MESSAGE = 8000;
