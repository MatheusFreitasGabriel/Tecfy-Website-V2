/**
 * Marketing → Tarefas do marketing: vagas por dia (meta de frequência do canal), cumprimento,
 * posts no prazo/atrasados, sequência, mapa de calor, "Planejar semana" e datas comemorativas.
 * Módulo PURO. A meta atual do canal vale para todo o histórico (não guardamos versões).
 */
import { postContentTypes, type PostContentType } from "../crm/options";
import { addDays, brDay } from "./marketingValidation";
import { weekStart } from "./marketingMetrics";
import type { MarketingChannel, PostRow, SpecialDate } from "./types";

export const WEEKDAY_SHORT = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"] as const;
export const MAX_POSTS_PER_DAY = 5;
export const MAX_MIX_PER_FORMAT = 21;
export const PLAN_WEEK_MAX = 60;

/** 0 = segunda … 6 = domingo. */
export const weekdayIndex = (day: string) => (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;

export const slotsOn = (channel: Pick<MarketingChannel, "schedule" | "archived">, day: string) => (channel.archived ? 0 : (channel.schedule?.weekdays[weekdayIndex(day)] ?? 0));
export const weeklySlots = (channel: Pick<MarketingChannel, "schedule">) => (channel.schedule?.weekdays ?? []).reduce((s, n) => s + n, 0);
export const hasSchedule = (channel: Pick<MarketingChannel, "schedule">) => weeklySlots(channel) > 0 || Object.values(channel.schedule?.mix ?? {}).some(Boolean);

/** Dia em que o post aparece no calendário: publicação; senão a data planejada. */
export const calendarDay = (p: PostRow): string | null => (p.status === "publicado" && p.published_at ? brDay(p.published_at) : p.planned_date);

const isOpen = (p: PostRow) => p.status !== "publicado" && p.status !== "descartado";
const publishedDay = (p: PostRow) => (p.status === "publicado" && p.published_at ? brDay(p.published_at) : null);

/** Dias de `from` a `to` (inclusive). */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 800; d = addDays(d, 1)) out.push(d);
  return out;
}

export interface ChannelDay {
  channel_id: string;
  slots: number;
  published: PostRow[];
  planned: PostRow[];
}

/** Situação de cada canal num dia: vagas, publicados e planejados (não publicados). */
export function dayPlan(channels: MarketingChannel[], posts: PostRow[], day: string): ChannelDay[] {
  return channels
    .filter((c) => !c.archived)
    .map((c) => ({
      channel_id: c.id,
      slots: slotsOn(c, day),
      published: posts.filter((p) => p.channel_id === c.id && publishedDay(p) === day),
      planned: posts.filter((p) => p.channel_id === c.id && isOpen(p) && p.planned_date === day),
    }));
}

export interface Compliance {
  slots: number;
  done: number;
  /** done ÷ slots (até 1). null sem vagas. */
  ratio: number | null;
}

const ratioOf = (done: number, slots: number): number | null => (slots ? Math.min(1, done / slots) : null);

/** Cumprimento de um canal entre duas datas: posts publicados ÷ vagas. */
export function channelCompliance(channel: MarketingChannel, posts: PostRow[], from: string, to: string): Compliance {
  const slots = daysBetween(from, to).reduce((s, d) => s + slotsOn(channel, d), 0);
  const done = posts.filter((p) => p.channel_id === channel.id && (publishedDay(p) ?? "") >= from && (publishedDay(p) ?? "") <= to).length;
  return { slots, done, ratio: ratioOf(done, slots) };
}

/** Cumprimento somando os canais (cada canal conta no máximo as vagas dele). */
export function totalCompliance(channels: MarketingChannel[], posts: PostRow[], from: string, to: string): Compliance {
  let slots = 0;
  let done = 0;
  for (const c of channels.filter((x) => !x.archived)) {
    const r = channelCompliance(c, posts, from, to);
    slots += r.slots;
    done += r.slots ? Math.min(r.done, r.slots) : 0;
  }
  return { slots, done, ratio: ratioOf(done, slots) };
}

export interface MixLine {
  type: PostContentType;
  target: number;
  done: number;
  planned: number;
}

/** Meta de formatos da semana: publicados e planejados por tipo. */
export function mixProgress(channel: MarketingChannel, posts: PostRow[], week: string): MixLine[] {
  const end = addDays(week, 6);
  const mine = posts.filter((p) => p.channel_id === channel.id);
  return Object.entries(channel.schedule?.mix ?? {})
    .filter(([, target]) => (target ?? 0) > 0)
    .map(([type, target]) => ({
      type: type as PostContentType,
      target: target ?? 0,
      done: mine.filter((p) => p.content_type === type && (publishedDay(p) ?? "") >= week && (publishedDay(p) ?? "") <= end).length,
      planned: mine.filter((p) => p.content_type === type && isOpen(p) && p.planned_date && p.planned_date >= week && p.planned_date <= end).length,
    }));
}

/** % publicados na data planejada (ou antes), entre os que tinham data planejada. */
export function onTimeRate(posts: PostRow[], from: string, to: string): { onTime: number; total: number; ratio: number | null } {
  const list = posts.filter((p) => p.planned_date && publishedDay(p) && publishedDay(p)! >= from && publishedDay(p)! <= to);
  const onTime = list.filter((p) => publishedDay(p)! <= p.planned_date!).length;
  return { onTime, total: list.length, ratio: list.length ? onTime / list.length : null };
}

/** Planejados para antes de hoje e ainda não publicados (mais antigos primeiro). */
export const overduePosts = (posts: PostRow[], today: string) => posts.filter((p) => isOpen(p) && p.planned_date && p.planned_date < today).sort((a, b) => a.planned_date!.localeCompare(b.planned_date!));

/** O dia cumpriu a meta? null = nenhum canal tinha vaga (não conta nem quebra a sequência). */
export function dayMet(channels: MarketingChannel[], posts: PostRow[], day: string): boolean | null {
  const plan = dayPlan(channels, posts, day).filter((c) => c.slots > 0);
  if (!plan.length) return null;
  return plan.every((c) => c.published.length >= c.slots);
}

/**
 * Sequência de dias cumprindo a meta. Hoje só conta se já foi cumprido (ainda dá tempo).
 * Recorde = maior sequência no último ano (dias sem vagas não contam nem quebram).
 */
export function streak(channels: MarketingChannel[], posts: PostRow[], today: string): { current: number; best: number } {
  if (!channels.some((c) => !c.archived && weeklySlots(c) > 0)) return { current: 0, best: 0 };
  const firstPost = posts.reduce<string | null>((min, p) => {
    const d = publishedDay(p);
    return d && (!min || d < min) ? d : min;
  }, null);
  let current = 0;
  for (let d = dayMet(channels, posts, today) ? today : addDays(today, -1), i = 0; i < 400 && firstPost && d >= firstPost; d = addDays(d, -1), i++) {
    const met = dayMet(channels, posts, d);
    if (met === null) continue;
    if (!met) break;
    current++;
  }
  let best = current;
  let run = 0;
  if (firstPost) {
    for (const d of daysBetween(firstPost > addDays(today, -365) ? firstPost : addDays(today, -365), today)) {
      const met = dayMet(channels, posts, d);
      if (met === null) continue;
      run = met ? run + 1 : 0;
      best = Math.max(best, run);
    }
  }
  return { current, best };
}

export interface HeatCell {
  day: string;
  slots: number;
  done: number;
  ratio: number | null;
  future: boolean;
}

/** Mapa de calor: `weeks` colunas (semanas) × 7 dias, terminando na semana de hoje. */
export function heatmap(channels: MarketingChannel[], posts: PostRow[], today: string, weeks = 26): HeatCell[][] {
  const first = addDays(weekStart(today), -7 * (weeks - 1));
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, i) => {
      const day = addDays(first, w * 7 + i);
      const plan = dayPlan(channels, posts, day);
      const slots = plan.reduce((s, c) => s + c.slots, 0);
      const done = plan.reduce((s, c) => s + (c.slots ? Math.min(c.published.length, c.slots) : c.published.length), 0);
      return { day, slots, done, ratio: slots ? Math.min(1, done / slots) : done ? 1 : null, future: day > today };
    }),
  );
}

export interface PlanDraft {
  id: string;
  channel_id: string;
  day: string;
  content_type: PostContentType;
  title: string;
}

/** Formato mais usado no canal (para vagas sem meta de mix). */
export function usualType(channelId: string, posts: PostRow[]): PostContentType {
  const count = new Map<PostContentType, number>();
  for (const p of posts) if (p.channel_id === channelId) count.set(p.content_type, (count.get(p.content_type) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "outro";
}

/**
 * Rascunhos para as vagas vazias da semana (de hoje em diante), por canal com meta. O formato vem
 * do que falta no mix da semana. Ids fixos: rodar de novo não duplica.
 */
export function planWeekDrafts(channels: MarketingChannel[], posts: PostRow[], week: string, today: string): PlanDraft[] {
  const out: PlanDraft[] = [];
  const end = addDays(week, 6);
  for (const c of channels.filter((x) => !x.archived && weeklySlots(x) > 0)) {
    const deficit = new Map(mixProgress(c, posts, week).map((m) => [m.type, Math.max(0, m.target - m.done - m.planned)]));
    const fallback = usualType(c.id, posts);
    for (const day of daysBetween(week < today ? today : week, end)) {
      const slots = slotsOn(c, day);
      const filled = posts.filter((p) => p.channel_id === c.id && ((isOpen(p) && p.planned_date === day) || publishedDay(p) === day)).length;
      for (let n = filled; n < slots; n++) {
        const pick = [...deficit.entries()].sort((a, b) => b[1] - a[1])[0];
        let type = fallback;
        if (pick && pick[1] > 0) {
          type = pick[0];
          deficit.set(pick[0], pick[1] - 1);
        }
        out.push({ id: `p_auto_${c.id}_${day}_${n}`, channel_id: c.id, day, content_type: type, title: `Post ${c.name} · ${postContentTypes.label(type)}` });
      }
    }
  }
  return out.slice(0, PLAN_WEEK_MAX);
}

/** Formato sugerido para a próxima vaga do canal na semana: o que mais falta no mix, senão o mais usado. */
export function suggestType(channel: MarketingChannel, posts: PostRow[], week: string): PostContentType {
  const best = mixProgress(channel, posts, week)
    .map((m) => ({ type: m.type, missing: m.target - m.done - m.planned }))
    .sort((a, b) => b.missing - a.missing)[0];
  return best && best.missing > 0 ? best.type : usualType(channel.id, posts);
}

/** "5 por semana · Seg a Sex · 2 Carrossel + 3 Reels" (null sem meta). */
export function scheduleLabel(channel: Pick<MarketingChannel, "schedule">): string | null {
  if (!hasSchedule(channel)) return null;
  const w = channel.schedule!.weekdays;
  const total = weeklySlots(channel);
  const days = WEEKDAY_SHORT.filter((_, i) => w[i] > 0);
  const dayText = days.length === 5 && w.slice(0, 5).every((n) => n > 0) ? "Seg a Sex" : days.length === 7 ? "todo dia" : days.join(", ");
  const mix = Object.entries(channel.schedule!.mix)
    .filter(([, n]) => n)
    .map(([t, n]) => `${n} ${postContentTypes.label(t as PostContentType)}`)
    .join(" + ");
  return [total ? `${total} ${total === 1 ? "post" : "posts"} por semana` : null, total ? dayText : null, mix || null].filter(Boolean).join(" · ");
}

// ── Datas comemorativas embutidas ────────────────────────────────────────────

/** n-ésimo dia da semana (0 = domingo) do mês. */
function nthWeekday(year: number, month: number, weekday: number, n: number): string {
  const first = new Date(Date.UTC(year, month - 1, 1, 12));
  const offset = (weekday - first.getUTCDay() + 7) % 7;
  return new Date(Date.UTC(year, month - 1, 1 + offset + 7 * (n - 1), 12)).toISOString().slice(0, 10);
}

const FIXED: [string, string][] = [
  ["01-01", "Ano Novo"],
  ["03-08", "Dia Internacional da Mulher"],
  ["03-15", "Dia do Consumidor"],
  ["04-21", "Tiradentes"],
  ["05-01", "Dia do Trabalho"],
  ["06-12", "Dia dos Namorados"],
  ["09-07", "Independência do Brasil"],
  ["09-15", "Dia do Cliente"],
  ["10-12", "Dia das Crianças"],
  ["10-31", "Halloween"],
  ["11-15", "Proclamação da República"],
  ["11-20", "Dia da Consciência Negra"],
  ["12-25", "Natal"],
  ["12-31", "Véspera de Ano Novo"],
];

/** Datas comemorativas do ano (fixas + calculadas: Dia das Mães, Dia dos Pais, Black Friday, Cyber Monday). */
export function builtinDates(year: number): SpecialDate[] {
  const blackFriday = addDays(nthWeekday(year, 11, 4, 4), 1);
  const list: [string, string][] = [
    ...FIXED.map(([md, title]) => [`${year}-${md}`, title] as [string, string]),
    [nthWeekday(year, 5, 0, 2), "Dia das Mães"],
    [nthWeekday(year, 8, 0, 2), "Dia dos Pais"],
    [blackFriday, "Black Friday"],
    [addDays(blackFriday, 3), "Cyber Monday"],
  ];
  return list.map(([date, title]) => ({ id: `builtin_${date}`, date, title, kind: "comemorativa" as const, notes: null, builtin: true })).sort((a, b) => a.date.localeCompare(b.date));
}
