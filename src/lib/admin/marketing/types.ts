/**
 * Marketing → Operacional: canais (pastas), posts e registros de seguidores. Tipos compartilhados
 * entre servidor e cliente.
 */
import type { ExtraMetricFormat, MarketingChannelKind, MarketingNetwork, PostContentType, PostStatus, StageColor } from "../crm/options";

export const MKT_CHANNELS_COLLECTION = "marketing_channels";
export const MKT_POSTS_COLLECTION = "marketing_posts";
export const MKT_FOLLOWERS_COLLECTION = "marketing_followers";
export const MKT_DATES_COLLECTION = "marketing_dates";

/** Métricas padrão de um post (todas opcionais, preenchidas à mão). */
export const POST_METRICS = [
  { key: "views", label: "Visualizações" },
  { key: "reach", label: "Alcance" },
  { key: "impressions", label: "Impressões" },
  { key: "likes", label: "Curtidas" },
  { key: "comments", label: "Comentários" },
  { key: "shares", label: "Compartilhamentos" },
  { key: "saves", label: "Salvamentos" },
  { key: "link_clicks", label: "Cliques no link" },
  { key: "profile_visits", label: "Visitas ao perfil" },
  { key: "new_followers", label: "Novos seguidores" },
  { key: "leads", label: "Leads" },
  { key: "mql", label: "MQL" },
  { key: "meetings", label: "Reuniões" },
  { key: "sales", label: "Vendas" },
] as const;
export type PostMetricKey = (typeof POST_METRICS)[number]["key"];
export type PostMetrics = Record<PostMetricKey, number | null>;

/** Métrica extra definida no canal (ex.: retenção, tempo médio assistido). */
export interface ExtraMetricDef {
  id: string;
  label: string;
  format: ExtraMetricFormat;
}

export interface ChannelData {
  name: string;
  network: MarketingNetwork;
  kind: MarketingChannelKind;
  handle: string | null;
  url: string | null;
  color: StageColor;
  follower_goal: number | null;
  extra_metrics: ExtraMetricDef[];
}

/** Meta de frequência do canal: posts por dia da semana (seg→dom) + mix semanal por formato. */
export interface ChannelSchedule {
  weekdays: number[];
  mix: Partial<Record<PostContentType, number>>;
}

export interface MarketingChannel extends ChannelData {
  id: string;
  schedule: ChannelSchedule | null;
  archived: boolean;
  created_at: string | null;
  updated_at: string | null;
}

/** Post como aparece nas listas (sem os textos longos). */
export interface PostRow {
  id: string;
  channel_id: string;
  campaign_id: string | null;
  title: string;
  status: PostStatus;
  content_type: PostContentType;
  pillar: string | null;
  /** "AAAA-MM-DD" planejado (ideias, agendados). */
  planned_date: string | null;
  /** Instante da publicação (ISO). */
  published_at: string | null;
  url: string | null;
  owner_uid: string | null;
  owner_name: string | null;
  metrics: PostMetrics;
  extra_metrics: Record<string, number | null>;
  /** Primeira vez que as análises foram salvas (ISO). */
  metrics_collected_at: string | null;
  created_at: string | null;
  updated_at: string | null;
}

/** Post completo (página do post). */
export interface MarketingPost extends PostRow {
  hook: string | null;
  script: string | null;
  caption: string | null;
  cta: string | null;
  hashtags: string | null;
  insights: string | null;
  source_post_id: string | null;
  created_by_name: string | null;
}

/** Registro de seguidores (um por canal e data). */
export interface FollowerEntry {
  id: string;
  channel_id: string;
  date: string;
  followers: number;
  gained: number | null;
  lost: number | null;
  created_by_name: string | null;
}

/** Data especial do calendário (comemorativa, tema do mês, lançamento). */
export interface SpecialDate {
  id: string;
  date: string;
  title: string;
  kind: "comemorativa" | "tema" | "lancamento";
  notes: string | null;
  /** Da lista embutida (não é um documento). */
  builtin?: boolean;
}

/** Tudo do operacional numa leitura (cache `crm-marketing`). */
export interface MarketingData {
  channels: MarketingChannel[];
  posts: PostRow[];
  followers: FollowerEntry[];
  dates: SpecialDate[];
}
