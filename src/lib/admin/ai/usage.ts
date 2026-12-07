import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebaseAdmin";
import type { UsageDetail, UsagePeriod, UsagePeriodKey } from "./chatTypes";
import { STRENGTH_ORDER, type Strength, type UsageLike } from "./models";
import { AI_USERS, aiUserRef, type AiSettings } from "./settings";

/**
 * Gasto do assistente, em REAIS, por período de Brasília. Cada chamada à API soma aqui na hora
 * (não só no fim da resposta), e os limites são checados antes de cada chamada.
 *
 *  - ai_users/{uid}/usage/{AAAA-MM-DD}       dia
 *  - ai_users/{uid}/usage/w_{AAAA-MM-DD}     semana (data da segunda-feira)
 *  - ai_users/{uid}/usage/m_{AAAA-MM}        mês
 *  - ai_usage_global/{AAAA-MM-DD}            soma de todos os admins (teto opcional)
 * Cada doc: cost_brl, calls, tokens e by_strength / calls_by_strength (gasto e chamadas por agente).
 */

const TZ_OFFSET_MS = 3 * 3_600_000; // Brasília = UTC−3 (sem horário de verão desde 2019)
const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
export const brazilDayKey = (now = Date.now()) => dayFmt.format(new Date(now));

/** Início do dia/semana(segunda)/mês em Brasília (ms) e o início do próximo (quando zera). */
function periodBounds(now: number): Record<UsagePeriodKey, { id: string; resetsAt: number }> {
  const day = brazilDayKey(now);
  const startOfDay = Date.parse(`${day}T00:00:00-03:00`);
  const weekday = (new Date(startOfDay + TZ_OFFSET_MS).getUTCDay() + 6) % 7; // 0 = segunda
  const monday = startOfDay - weekday * 86_400_000;
  const [y, m] = day.split("-").map(Number);
  const nextMonth = Date.parse(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01T00:00:00-03:00`);
  return {
    day: { id: day, resetsAt: startOfDay + 86_400_000 },
    week: { id: `w_${brazilDayKey(monday)}`, resetsAt: monday + 7 * 86_400_000 },
    month: { id: `m_${day.slice(0, 7)}`, resetsAt: nextMonth },
  };
}

const envNumber = (name: string): number | null => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Cotação fixa US$ → R$ (env AI_USD_BRL). Padrão alto de propósito: melhor superestimar o gasto. */
export const usdBrlRate = () => envNumber("AI_USD_BRL") ?? 6;
export const usdToBrl = (usd: number) => usd * usdBrlRate();
export const brlToUsd = (brl: number) => brl / usdBrlRate();

/**
 * Tetos por usuário definidos no servidor (o usuário só pode escolher valores MENORES).
 * Dia: AI_DAILY_LIMIT_BRL (padrão R$ 5). Semana/mês: AI_WEEKLY_LIMIT_BRL / AI_MONTHLY_LIMIT_BRL;
 * sem env, valem 7× e 30× o diário (não restringem além do limite do dia).
 */
export function serverLimits(): Record<UsagePeriodKey, number> {
  const day = envNumber("AI_DAILY_LIMIT_BRL") ?? 5;
  return { day, week: envNumber("AI_WEEKLY_LIMIT_BRL") ?? day * 7, month: envNumber("AI_MONTHLY_LIMIT_BRL") ?? day * 30 };
}
const globalDailyLimitBrl = () => envNumber("AI_GLOBAL_DAILY_LIMIT_BRL");

type UserLimits = Pick<AiSettings, "daily_limit_brl" | "weekly_limit_brl" | "monthly_limit_brl">;

/** O limite que vale: o do usuário, mas nunca acima do teto do servidor. */
export function effectiveLimits(user: UserLimits): Record<UsagePeriodKey, number> {
  const server = serverLimits();
  return {
    day: Math.min(user.daily_limit_brl ?? Infinity, server.day),
    week: Math.min(user.weekly_limit_brl ?? Infinity, server.week),
    month: Math.min(user.monthly_limit_brl ?? Infinity, server.month),
  };
}

export type UsageSnapshot = UsageDetail;

const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const PERIODS: UsagePeriodKey[] = ["day", "week", "month"];

export async function getUsage(uid: string, user: UserLimits, now = Date.now()): Promise<UsageSnapshot> {
  const db = getAdminDb();
  const usage = aiUserRef(uid).collection("usage");
  const bounds = periodBounds(now);
  const global = globalDailyLimitBrl();
  const snaps = await db.getAll(...PERIODS.map((p) => usage.doc(bounds[p].id)), db.collection("ai_usage_global").doc(bounds.day.id));
  const limits = effectiveLimits(user);
  const server = serverLimits();

  const periods = Object.fromEntries(
    PERIODS.map((p, i): [UsagePeriodKey, UsagePeriod] => {
      const snap = snaps[i];
      const by = (snap.get("by_strength") ?? {}) as Record<string, unknown>;
      const calls = (snap.get("calls_by_strength") ?? {}) as Record<string, unknown>;
      return [
        p,
        {
          spent_brl: num(snap.get("cost_brl")),
          limit_brl: limits[p],
          server_limit_brl: server[p],
          calls: num(snap.get("calls")),
          resets_at: new Date(bounds[p].resetsAt).toISOString(),
          by_strength: Object.fromEntries(STRENGTH_ORDER.map((s) => [s, { spent_brl: num(by[s]), calls: num(calls[s]) }])) as UsagePeriod["by_strength"],
        },
      ];
    }),
  ) as Record<UsagePeriodKey, UsagePeriod>;

  const globalLeft = global === null ? Infinity : global - num(snaps[3].get("cost_brl"));
  const left = PERIODS.map((p) => ({ p, left: periods[p].limit_brl - periods[p].spent_brl })).sort((a, b) => a.left - b.left)[0];
  const remaining = Math.min(left.left, globalLeft);
  return {
    today_brl: periods.day.spent_brl,
    daily_limit_brl: periods.day.limit_brl,
    remaining_brl: Math.max(0, remaining),
    limited_by: globalLeft < left.left ? "global" : left.p,
    periods,
  };
}

/** Soma o custo de UMA chamada à API (incremento atômico; várias abas ao mesmo tempo não perdem valor). */
export async function recordUsage(uid: string, strength: Strength, costBrl: number, usage: UsageLike, now = Date.now()): Promise<void> {
  const db = getAdminDb();
  const tokens = {
    calls: FieldValue.increment(1),
    input_tokens: FieldValue.increment((usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0)),
    output_tokens: FieldValue.increment(usage.output_tokens ?? 0),
    cost_brl: FieldValue.increment(costBrl),
    updated_at: FieldValue.serverTimestamp(),
  };
  const perStrength = {
    by_strength: { [strength]: FieldValue.increment(costBrl) },
    calls_by_strength: { [strength]: FieldValue.increment(1) },
  };
  const bounds = periodBounds(now);
  const batch = db.batch();
  const usageCol = db.collection(AI_USERS).doc(uid).collection("usage");
  for (const p of PERIODS) batch.set(usageCol.doc(bounds[p].id), { ...tokens, ...perStrength }, { merge: true });
  batch.set(db.collection("ai_usage_global").doc(bounds.day.id), tokens, { merge: true });
  await batch.commit();
}
