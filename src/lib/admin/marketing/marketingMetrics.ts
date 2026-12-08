/**
 * Marketing → números do operacional e do dashboard: semanas, seguidores ganhos/perdidos, posts por
 * semana, desempenho por tipo de conteúdo e por canal. Módulo PURO (sem Firestore).
 */
import type { PostContentType } from "../crm/options";
import { addDays, analysisDueDay, analysisState, brDay, engagementRate } from "./marketingValidation";
import type { FollowerEntry, MarketingChannel, PostRow } from "./types";

/** Segunda-feira da semana de um dia ("AAAA-MM-DD"). */
export function weekStart(day: string): string {
  const t = new Date(`${day}T12:00:00Z`);
  const dow = (t.getUTCDay() + 6) % 7; // 0 = segunda
  return addDays(day, -dow);
}

/** As `count` semanas que terminam na semana de `today` (mais antiga primeiro). */
export function weeksBack(today: string, count: number): string[] {
  const last = weekStart(today);
  return Array.from({ length: Math.max(1, count) }, (_, i) => addDays(last, -7 * (count - 1 - i)));
}

/** Semanas desde a primeira semana do ano de `today`. */
export const weeksThisYear = (today: string) => Math.floor((Date.parse(`${weekStart(today)}T12:00:00Z`) - Date.parse(`${weekStart(`${today.slice(0, 4)}-01-01`)}T12:00:00Z`)) / (7 * 86_400_000)) + 1;

export interface FollowerMove {
  date: string;
  channel_id: string;
  followers: number;
  gained: number;
  lost: number;
  /** Ganhos/perdidos calculados pela diferença dos totais (a rede não informou). */
  estimated: boolean;
  /** Primeiro registro do canal: só a base, sem movimento. */
  baseline: boolean;
}

/**
 * Ganhos e perdidos de cada registro. Com os dois informados, usa-os. Com um só, o outro vem da
 * diferença dos totais. Sem nenhum, a diferença vira ganho (positiva) ou perda (negativa).
 */
export function followerMoves(entries: FollowerEntry[]): FollowerMove[] {
  const byChannel = new Map<string, FollowerEntry[]>();
  for (const e of entries) byChannel.set(e.channel_id, [...(byChannel.get(e.channel_id) ?? []), e]);
  const out: FollowerMove[] = [];
  for (const list of byChannel.values()) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    list.forEach((e, i) => {
      const prev = i > 0 ? list[i - 1] : null;
      const net = prev ? e.followers - prev.followers : null;
      let gained = 0;
      let lost = 0;
      let estimated = false;
      if (e.gained !== null && e.lost !== null) {
        gained = e.gained;
        lost = e.lost;
      } else if (e.gained !== null) {
        gained = e.gained;
        lost = net === null ? 0 : Math.max(0, e.gained - net);
        estimated = net !== null;
      } else if (e.lost !== null) {
        lost = e.lost;
        gained = net === null ? 0 : Math.max(0, net + e.lost);
        estimated = net !== null;
      } else if (net !== null) {
        gained = Math.max(0, net);
        lost = Math.max(0, -net);
        estimated = true;
      }
      out.push({ date: e.date, channel_id: e.channel_id, followers: e.followers, gained, lost, estimated, baseline: !prev && e.gained === null && e.lost === null });
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Último total conhecido do canal até `day` (inclusive). */
export function followersAt(entries: FollowerEntry[], channelId: string, day: string): number | null {
  let best: FollowerEntry | null = null;
  for (const e of entries) if (e.channel_id === channelId && e.date <= day && (!best || e.date > best.date)) best = e;
  return best?.followers ?? null;
}

export interface FollowerWeek {
  week: string;
  /** Soma dos totais conhecidos no fim da semana (null sem nenhum registro até lá). */
  followers: number | null;
  gained: number;
  lost: number;
  net: number;
  estimated: boolean;
  /** Algum registro caiu nesta semana. */
  recorded: boolean;
}

export function followerWeeks(entries: FollowerEntry[], channelIds: string[], weeks: string[]): FollowerWeek[] {
  const ids = new Set(channelIds);
  const scoped = entries.filter((e) => ids.has(e.channel_id));
  const moves = followerMoves(scoped);
  return weeks.map((week) => {
    const end = addDays(week, 6);
    const inWeek = moves.filter((m) => m.date >= week && m.date <= end);
    const gained = inWeek.reduce((s, m) => s + m.gained, 0);
    const lost = inWeek.reduce((s, m) => s + m.lost, 0);
    let total: number | null = null;
    for (const id of ids) {
      const v = followersAt(scoped, id, end);
      if (v !== null) total = (total ?? 0) + v;
    }
    return { week, followers: total, gained, lost, net: gained - lost, estimated: inWeek.some((m) => m.estimated), recorded: inWeek.length > 0 };
  });
}

/** Resumo do canal para o card da pasta. */
export interface ChannelSummary {
  followers: number | null;
  /** Variação nos últimos 7 dias (null sem base para comparar). */
  delta7: number | null;
  last_record: string | null;
  posts_month: number;
  ideas: number;
  pending: number;
}

export function channelSummary(channel: MarketingChannel, posts: PostRow[], followers: FollowerEntry[], today: string): ChannelSummary {
  const own = followers.filter((f) => f.channel_id === channel.id).sort((a, b) => a.date.localeCompare(b.date));
  const last = own.at(-1) ?? null;
  const before = last ? followersAt(own, channel.id, addDays(today, -7)) : null;
  const month = today.slice(0, 7);
  const mine = posts.filter((p) => p.channel_id === channel.id);
  return {
    followers: last?.followers ?? null,
    delta7: last && before !== null && last.date > addDays(today, -7) ? last.followers - before : null,
    last_record: last?.date ?? null,
    posts_month: mine.filter((p) => p.status === "publicado" && p.published_at && brDay(p.published_at).startsWith(month)).length,
    ideas: mine.filter((p) => p.status === "ideia" || p.status === "roteiro" || p.status === "pronto" || p.status === "agendado").length,
    pending: mine.filter((p) => ["pendente", "atrasada"].includes(analysisState(p, today))).length,
  };
}

/** Posts aguardando análise (do 14º dia em diante), mais antigos primeiro. */
export function pendingAnalyses(posts: PostRow[], today: string): (PostRow & { due: string; late: boolean })[] {
  return posts
    .map((p) => ({ p, state: analysisState(p, today) }))
    .filter(({ state }) => state === "pendente" || state === "atrasada")
    .map(({ p, state }) => ({ ...p, due: analysisDueDay(p.published_at!), late: state === "atrasada" }))
    .sort((a, b) => a.due.localeCompare(b.due));
}

export interface TypeStats {
  type: PostContentType;
  posts: number;
  /** Média de visualizações dos posts com o número preenchido. */
  avg_views: number | null;
  avg_engagement: number | null;
  leads: number;
}

export interface ChannelStats {
  channel_id: string;
  posts: number;
  views: number;
  leads: number;
  mql: number;
  avg_engagement: number | null;
}

const avg = (list: number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);

export function statsByType(posts: PostRow[]): TypeStats[] {
  const map = new Map<PostContentType, PostRow[]>();
  for (const p of posts) map.set(p.content_type, [...(map.get(p.content_type) ?? []), p]);
  return [...map.entries()]
    .map(([type, list]) => ({
      type,
      posts: list.length,
      avg_views: avg(list.flatMap((p) => (p.metrics.views === null ? [] : [p.metrics.views]))),
      avg_engagement: avg(list.flatMap((p) => {
        const r = engagementRate(p.metrics);
        return r === null ? [] : [r];
      })),
      leads: list.reduce((s, p) => s + (p.metrics.leads ?? 0), 0),
    }))
    .sort((a, b) => (b.avg_views ?? -1) - (a.avg_views ?? -1) || b.posts - a.posts);
}

export function statsByChannel(posts: PostRow[], channelIds: string[]): ChannelStats[] {
  return channelIds.map((id) => {
    const list = posts.filter((p) => p.channel_id === id);
    return {
      channel_id: id,
      posts: list.length,
      views: list.reduce((s, p) => s + (p.metrics.views ?? 0), 0),
      leads: list.reduce((s, p) => s + (p.metrics.leads ?? 0), 0),
      mql: list.reduce((s, p) => s + (p.metrics.mql ?? 0), 0),
      avg_engagement: avg(list.flatMap((p) => {
        const r = engagementRate(p.metrics);
        return r === null ? [] : [r];
      })),
    };
  });
}

/** Posts publicados entre `from` e `to` (dias de Brasília, inclusive). */
export const publishedBetween = (posts: PostRow[], from: string, to: string) =>
  posts.filter((p) => p.status === "publicado" && p.published_at && brDay(p.published_at) >= from && brDay(p.published_at) <= to);

export interface MarketingDashboard {
  weeks: string[];
  followerWeeks: FollowerWeek[];
  /** Total de seguidores por canal no fim de cada semana. */
  followersByChannel: { channel_id: string; points: (number | null)[] }[];
  postsPerWeek: { week: string; total: number; byChannel: Record<string, number> }[];
  kpis: {
    followers: number | null;
    followers_net: number;
    gained: number;
    lost: number;
    posts: number;
    views: number;
    avg_engagement: number | null;
    leads: number;
    mql: number;
    pending: number;
  };
  byType: TypeStats[];
  byChannel: ChannelStats[];
  topPosts: PostRow[];
  pending: (PostRow & { due: string; late: boolean })[];
}

/** Dashboard de marketing do período (`weeks` semanas até hoje), de todos os canais ou de um. */
export function computeMarketingDashboard(input: { channels: MarketingChannel[]; posts: PostRow[]; followers: FollowerEntry[]; today: string; weeks: number; channelId: string | null }): MarketingDashboard {
  const channels = input.channels.filter((c) => (input.channelId ? c.id === input.channelId : !c.archived));
  const ids = channels.map((c) => c.id);
  const idSet = new Set(ids);
  const posts = input.posts.filter((p) => idSet.has(p.channel_id));
  const weeks = weeksBack(input.today, input.weeks);
  const from = weeks[0];
  const fw = followerWeeks(input.followers, ids, weeks);
  const inPeriod = publishedBetween(posts, from, input.today);
  const rates = inPeriod.flatMap((p) => {
    const r = engagementRate(p.metrics);
    return r === null ? [] : [r];
  });
  const lastWithFollowers = [...fw].reverse().find((w) => w.followers !== null);
  return {
    weeks,
    followerWeeks: fw,
    followersByChannel: ids.map((id) => ({ channel_id: id, points: weeks.map((w) => followersAt(input.followers, id, addDays(w, 6))) })),
    postsPerWeek: weeks.map((week) => {
      const end = addDays(week, 6);
      const list = inPeriod.filter((p) => {
        const d = brDay(p.published_at!);
        return d >= week && d <= end;
      });
      const byChannel: Record<string, number> = {};
      for (const p of list) byChannel[p.channel_id] = (byChannel[p.channel_id] ?? 0) + 1;
      return { week, total: list.length, byChannel };
    }),
    kpis: {
      followers: lastWithFollowers?.followers ?? null,
      followers_net: fw.reduce((s, w) => s + w.net, 0),
      gained: fw.reduce((s, w) => s + w.gained, 0),
      lost: fw.reduce((s, w) => s + w.lost, 0),
      posts: inPeriod.length,
      views: inPeriod.reduce((s, p) => s + (p.metrics.views ?? 0), 0),
      avg_engagement: avg(rates),
      leads: inPeriod.reduce((s, p) => s + (p.metrics.leads ?? 0), 0),
      mql: inPeriod.reduce((s, p) => s + (p.metrics.mql ?? 0), 0),
      pending: pendingAnalyses(posts, input.today).length,
    },
    byType: statsByType(inPeriod),
    byChannel: statsByChannel(inPeriod, ids),
    topPosts: [...inPeriod]
      .filter((p) => p.metrics.views !== null || p.metrics.leads !== null)
      .sort((a, b) => (b.metrics.views ?? 0) - (a.metrics.views ?? 0) || (b.metrics.leads ?? 0) - (a.metrics.leads ?? 0))
      .slice(0, 5),
    pending: pendingAnalyses(posts, input.today),
  };
}
