"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FaArrowRight, FaFolderOpen } from "react-icons/fa6";
import { postContentTypes } from "@/lib/admin/crm/options";
import { computeMarketingDashboard, weeksThisYear } from "@/lib/admin/marketing/marketingMetrics";
import type { MarketingData } from "@/lib/admin/marketing/types";
import FilterTabs from "../shared/FilterTabs";
import { FilterSelect, ReloadButton } from "../shared/ListControls";
import { BarList, GainLossChart, LineChart, Panel, StackedBars } from "./marketingCharts";
import { ChannelAvatar, Kpi, compact, integer, percent1, shortDay, signed } from "./marketingVisuals";

interface MarketingDashboardProps extends Omit<MarketingData, "dates"> {
  basePath: string;
  today: string;
}

type Period = "4" | "12" | "26" | "ano";
const PERIOD_LABEL: Record<Period, string> = { "4": "4 semanas", "12": "12 semanas", "26": "6 meses", ano: "Este ano" };

/** Dashboard de marketing: seguidores (ganhos × perdidos), posts, visualizações, engajamento, leads/MQL. */
export default function MarketingDashboard({ channels, posts, followers, basePath, today }: MarketingDashboardProps) {
  const router = useRouter();
  const [period, setPeriod] = useState<Period>("12");
  const [channelId, setChannelId] = useState("");
  const [reloading, startReload] = useTransition();
  const active = channels.filter((c) => !c.archived);
  const weeks = period === "ano" ? weeksThisYear(today) : Number(period);
  const d = useMemo(() => computeMarketingDashboard({ channels, posts, followers, today, weeks, channelId: channelId || null }), [channels, posts, followers, today, weeks, channelId]);
  const byId = new Map(channels.map((c) => [c.id, c]));
  const scope = channelId ? channels.filter((c) => c.id === channelId) : active;

  if (!channels.length) {
    return (
      <div className="flex flex-col gap-8">
        <Header basePath={basePath} />
        <div className="flex flex-col items-center gap-3 rounded-xl bg-background-kpi px-6 py-16 text-center outline outline-1 -outline-offset-1 outline-admin-table-border">
          <FaFolderOpen aria-hidden className="h-8 w-8 text-admin-text-hint" />
          <p className="text-base font-semibold text-text-primary">Ainda não há canais</p>
          <p className="max-w-[520px] text-sm text-admin-text-description">Crie os canais no Operacional e registre posts e seguidores: os gráficos aparecem aqui.</p>
          <Link href={`${basePath}/marketing/operacional`} className="mt-2 inline-flex h-11 items-center gap-2 rounded-lg bg-admin-primary px-5 text-sm font-semibold text-admin-primary-text hover:bg-admin-primary-hover">
            Ir para o Operacional
            <FaArrowRight aria-hidden className="h-3 w-3" />
          </Link>
        </div>
      </div>
    );
  }

  const k = d.kpis;
  return (
    <div className="flex flex-col gap-8">
      <Header basePath={basePath} action={<ReloadButton onClick={() => startReload(() => router.refresh())} reloading={reloading} />} />

      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <FilterTabs label="Período" value={period} onChange={setPeriod} options={(Object.keys(PERIOD_LABEL) as Period[]).map((p) => ({ value: p, label: PERIOD_LABEL[p] }))} />
        <div className="w-full lg:w-[280px]">
          <FilterSelect label="Canal" value={channelId} options={channels.map((c) => ({ value: c.id, label: c.archived ? `${c.name} (arquivado)` : c.name }))} allLabel="Todos os canais ativos" onChange={setChannelId} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Seguidores" value={k.followers === null ? "—" : integer.format(k.followers)} hint={`${signed(k.followers_net)} no período`} tip="Soma do último registro de cada canal. O saldo vem dos registros semanais." />
        <Kpi label="Ganhos × perdidos" value={`+${compact.format(k.gained)} / −${compact.format(k.lost)}`} hint="seguidores no período" tip="Quando a rede não informa, o painel usa a diferença entre os totais registrados." />
        <Kpi label="Posts publicados" value={integer.format(k.posts)} hint={`${(k.posts / Math.max(1, weeks)).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} por semana`} />
        <Kpi label="Visualizações" value={compact.format(k.views)} hint={k.posts ? `${compact.format(k.views / k.posts)} por post` : "sem posts no período"} />
        <Kpi label="Engajamento médio" value={k.avg_engagement === null ? "—" : percent1.format(k.avg_engagement)} hint="dos posts com análise" tip="(curtidas + comentários + compartilhamentos + salvamentos) ÷ alcance (ou visualizações)." />
        <Kpi label="Leads dos posts" value={integer.format(k.leads)} hint={k.views ? `${percent1.format(k.leads / k.views)} das visualizações` : undefined} />
        <Kpi label="MQL" value={integer.format(k.mql)} hint={k.leads ? `${percent1.format(k.mql / k.leads)} dos leads` : undefined} />
        <Kpi label="Análises pendentes" value={integer.format(k.pending)} hint={k.pending ? "posts com 14+ dias sem números" : "Tudo em dia"} />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Panel title="Seguidores ganhos × perdidos por semana" subtitle="Barras: ganhos e perdidos · linha: saldo">
          <GainLossChart weeks={d.followerWeeks} />
        </Panel>
        <Panel title="Seguidores por canal" subtitle="Total no fim de cada semana">
          <LineChart labels={d.weeks} series={d.followersByChannel.map((s) => ({ id: s.channel_id, label: byId.get(s.channel_id)?.name ?? "Canal", color: byId.get(s.channel_id)?.color ?? "slate", points: s.points }))} emptyText="Registre os seguidores nos canais para ver a evolução." />
        </Panel>
        <Panel title="Posts publicados por semana" subtitle="Por canal">
          <StackedBars labels={d.weeks} stacks={scope.map((c) => ({ id: c.id, label: c.name, color: c.color, values: d.postsPerWeek.map((w) => w.byChannel[c.id] ?? 0) }))} emptyText="Nenhum post publicado no período." />
        </Panel>
        <Panel title="Visualizações por tipo de conteúdo" subtitle="Média por post (com análise registrada)">
          <BarList
            items={d.byType.filter((t) => t.avg_views !== null).map((t) => ({ id: t.type, label: postContentTypes.label(t.type), value: t.avg_views ?? 0, display: compact.format(t.avg_views ?? 0), sub: `${t.posts} posts${t.avg_engagement !== null ? ` · ${percent1.format(t.avg_engagement)} eng.` : ""}` }))}
            emptyText="Registre as análises dos posts para comparar os tipos."
          />
        </Panel>
        <Panel title="Leads e MQL por canal">
          <BarList
            items={d.byChannel.map((c) => ({ id: c.channel_id, label: byId.get(c.channel_id)?.name ?? "Canal", value: c.leads, display: `${integer.format(c.leads)} leads`, sub: `${integer.format(c.mql)} MQL · ${c.posts} posts` }))}
            emptyText="Nenhum lead registrado nos posts do período."
          />
        </Panel>
        <Panel title="Melhores posts do período" subtitle="Por visualizações">
          {d.topPosts.length === 0 ? (
            <p className="py-8 text-center text-sm text-admin-text-hint">Sem análises registradas no período.</p>
          ) : (
            <ol className="flex flex-col divide-y divide-admin-table-divider">
              {d.topPosts.map((p, i) => {
                const ch = byId.get(p.channel_id);
                return (
                  <li key={p.id} className="flex items-center gap-3 py-2.5">
                    <span className="w-5 text-sm font-semibold text-admin-text-hint">{i + 1}</span>
                    {ch && <ChannelAvatar channel={ch} size="sm" />}
                    <Link href={`${basePath}/marketing/operacional/posts/${p.id}`} className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-text-primary hover:underline">{p.title}</span>
                      <span className="block truncate text-xs text-admin-text-description">
                        {ch?.name} · {postContentTypes.label(p.content_type)}
                      </span>
                    </Link>
                    <span className="text-right text-sm font-semibold text-text-primary">
                      {compact.format(p.metrics.views ?? 0)}
                      <span className="block text-[11px] font-medium text-admin-text-hint">{integer.format(p.metrics.leads ?? 0)} leads</span>
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </Panel>
      </div>

      {d.pending.length > 0 && (
        <Panel title="Posts aguardando análise" subtitle="Publicados há 14 dias ou mais, sem os números registrados">
          <ul className="flex flex-col divide-y divide-admin-table-divider">
            {d.pending.map((p) => {
              const ch = byId.get(p.channel_id);
              return (
                <li key={p.id} className="flex items-center gap-3 py-2.5">
                  {ch && <ChannelAvatar channel={ch} size="sm" />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-text-primary">{p.title}</p>
                    <p className="text-xs text-admin-text-description">
                      {ch?.name} · coleta desde {shortDay(p.due)}
                      {p.late && <span className="text-admin-danger"> · atrasada</span>}
                    </p>
                  </div>
                  <Link href={`${basePath}/marketing/operacional/posts/${p.id}?aba=analises`} className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg px-3 text-[13px] font-semibold text-text-primary outline outline-1 -outline-offset-1 outline-admin-card-border hover:bg-admin-card">
                    Registrar
                    <FaArrowRight aria-hidden className="h-3 w-3" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
    </div>
  );
}

function Header({ basePath, action }: { basePath: string; action?: React.ReactNode }) {
  return (
    <header className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
      <div className="flex min-w-0 flex-col gap-2.5">
        <p className="text-[13px] font-medium uppercase tracking-[0.06em] text-secondary">Marketing</p>
        <h1 className="text-[32px] font-semibold leading-[38px] text-text-primary">Dashboard de marketing</h1>
        <p className="text-sm font-medium leading-5 text-admin-text-description">
          Seguidores, posts e resultados dos canais. Os números vêm do que você registra no{" "}
          <Link href={`${basePath}/marketing/operacional`} className="text-admin-accent hover:underline">
            Operacional
          </Link>
          .
        </p>
      </div>
      {action}
    </header>
  );
}
