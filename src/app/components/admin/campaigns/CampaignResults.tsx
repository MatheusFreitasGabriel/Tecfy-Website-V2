"use client";

import { useMemo, useState } from "react";
import type { CampaignDetail } from "@/lib/admin/crm/types";
import { GoalProgress, integer, money, moneyCents, percent } from "./campaignVisuals";

const W = 720;
const H = 200;
const PAD = { top: 12, right: 8, bottom: 26, left: 32 };
const innerW = W - PAD.left - PAD.right;
const innerH = H - PAD.top - PAD.bottom;
const MAX_DAYS = 90;

const shortDay = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
const longDay = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "short", timeZone: "UTC" });
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "good" | "bad" }) {
  return (
    <div className="rounded-xl bg-admin-drawer-card p-4">
      <p className="text-xs font-medium text-admin-drawer-muted">{label}</p>
      <p className={`mt-1 text-xl font-semibold ${tone === "good" ? "text-admin-success" : tone === "bad" ? "text-admin-danger" : "text-text-primary"}`}>{value}</p>
      {hint && <p className="mt-0.5 text-[11px] font-medium text-admin-text-hint">{hint}</p>}
    </div>
  );
}

function Panel({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-4 rounded-2xl bg-background-kpi p-5 outline outline-1 -outline-offset-1 outline-admin-card-border">
      <header>
        <h3 className="text-base font-medium text-text-primary">{title}</h3>
        {subtitle && <p className="text-xs font-medium text-admin-text-hint">{subtitle}</p>}
      </header>
      {children}
    </section>
  );
}

/** Leads por dia no período da campanha (até hoje; no máximo os últimos 90 dias). */
function LeadsPerDay({ byDay, start, end, today }: { byDay: Record<string, number>; start: string | null; end: string | null; today: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const days = useMemo(() => {
    const last = end && end < today ? end : today;
    let first = start && start <= last ? start : addDays(last, -29);
    if (addDays(first, MAX_DAYS - 1) < last) first = addDays(last, -(MAX_DAYS - 1));
    const list: string[] = [];
    for (let d = first; d <= last && list.length < MAX_DAYS; d = addDays(d, 1)) list.push(d);
    return list;
  }, [start, end, today]);
  const values = days.map((d) => byDay[d] ?? 0);
  const max = Math.max(4, ...values);
  const top = Math.ceil(max / 4) * 4;
  const step = innerW / days.length;
  const bar = Math.max(2, Math.min(18, step - 3));
  const base = PAD.top + innerH;
  const every = Math.ceil(days.length / 10);

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Leads por dia" onMouseLeave={() => setHover(null)}>
        <g className="text-admin-text-hint" fontSize="11" fill="currentColor">
          {[0, 0.5, 1].map((t) => {
            const y = base - t * innerH;
            return (
              <g key={t}>
                <line x1={PAD.left} x2={W - PAD.right} y1={y} y2={y} stroke="currentColor" strokeOpacity={t === 0 ? 0.5 : 0.15} />
                <text x={PAD.left - 6} y={y + 4} textAnchor="end">
                  {Math.round(top * t)}
                </text>
              </g>
            );
          })}
          {days.map((d, i) =>
            i % every === 0 ? (
              <text key={d} x={PAD.left + step * i + step / 2} y={H - 8} textAnchor="middle">
                {shortDay.format(new Date(`${d}T12:00:00Z`))}
              </text>
            ) : null,
          )}
        </g>
        {values.map((v, i) => {
          const h = (v / top) * innerH;
          return (
            <g key={days[i]}>
              {v > 0 && <rect x={PAD.left + step * i + (step - bar) / 2} y={base - h} width={bar} height={h} rx={Math.min(3, bar / 2)} fill="#FFFFFF" fillOpacity={hover === null || hover === i ? 0.9 : 0.35} />}
              <rect x={PAD.left + step * i} y={PAD.top} width={step} height={innerH} fill="transparent" onMouseEnter={() => setHover(i)} />
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <div
          role="status"
          className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg bg-admin-card px-3 py-2 text-xs font-medium text-admin-text-label shadow-xl outline outline-1 -outline-offset-1 outline-admin-card-border"
          style={{ left: `clamp(70px, ${((PAD.left + step * hover + step / 2) / W) * 100}%, calc(100% - 70px))` }}
        >
          <p className="capitalize text-admin-text-hint">{longDay.format(new Date(`${days[hover]}T12:00:00Z`))}</p>
          <p className="text-sm font-semibold text-text-primary">
            {integer.format(values[hover])} {values[hover] === 1 ? "lead" : "leads"}
          </p>
        </div>
      )}
    </div>
  );
}

/** Funil: leads → qualificados → negociações → vendas (largura relativa aos leads). */
function Funnel({ steps }: { steps: { label: string; value: number }[] }) {
  const first = steps[0]?.value ?? 0;
  return (
    <ol className="flex flex-col gap-3">
      {steps.map((s, i) => {
        const ratio = first ? s.value / first : 0;
        const prev = i > 0 ? steps[i - 1].value : null;
        return (
          <li key={s.label} className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3 text-xs font-medium">
              <span className="text-admin-text-label">{s.label}</span>
              <span className="text-admin-text-hint">
                <span className="text-sm font-semibold text-text-primary">{integer.format(s.value)}</span>
                {i > 0 && first > 0 && ` · ${percent.format(ratio)} dos leads`}
                {prev ? ` · ${percent.format(s.value / prev)} da etapa anterior` : ""}
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-admin-badge">
              <div className="h-full rounded-full bg-white" style={{ width: `${first ? Math.max(s.value ? 2 : 0, Math.round(ratio * 100)) : 0}%`, opacity: 1 - i * 0.18 }} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Aba Resultados: números, funil, leads por dia e metas. */
export default function CampaignResults({ campaign, today }: { campaign: CampaignDetail; today: string }) {
  const m = campaign.metrics;
  const hasGoals = Object.values(campaign.goals).some(Boolean);
  const rate = (a: number, b: number) => (b ? percent.format(a / b) : "—");
  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Stat label="Leads" value={integer.format(m.leads)} hint={campaign.goals.leads ? `meta: ${integer.format(campaign.goals.leads)}` : undefined} />
        <Stat label="Qualificados" value={integer.format(m.qualified)} hint={`${rate(m.qualified, m.leads)} dos leads (morno ou melhor)`} />
        <Stat label="Viraram negociação" value={integer.format(m.deals)} hint={`${rate(m.deals, m.leads)} dos leads`} />
        <Stat label="Vendas" value={integer.format(m.sales)} hint={`${rate(m.sales, m.leads)} dos leads`} />
        <Stat label="Em negociação" value={integer.format(m.open_deals)} hint={m.pipeline_cents ? `${money(m.pipeline_cents / 100)} em aberto` : m.lost ? `${integer.format(m.lost)} perdidas` : undefined} />
        <Stat label="Valor contratado" value={money(m.contracted)} hint={m.mrr ? `${money(m.mrr)}/mês recorrente` : "implantação + único + fidelidade"} />
        <Stat label="Gasto" value={money(m.spent)} hint={campaign.budget ? `${rate(m.spent, campaign.budget)} do orçamento (${money(campaign.budget)})` : "sem orçamento definido"} tone={campaign.budget && m.spent > campaign.budget ? "bad" : undefined} />
        <Stat label="Custo por lead" value={m.cpl === null ? "—" : moneyCents(m.cpl)} hint={m.spent ? undefined : "lance os gastos em Planejamento"} />
        <Stat label="Custo por venda" value={m.cac === null ? "—" : moneyCents(m.cac)} />
        <Stat
          label="ROI"
          value={m.roi === null ? "—" : `${m.roi >= 0 ? "+" : ""}${percent.format(m.roi)}`}
          hint="(valor contratado − gasto) ÷ gasto"
          tone={m.roi === null ? undefined : m.roi >= 0 ? "good" : "bad"}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Panel title="Leads por dia" subtitle={m.last_lead_at ? `Último lead em ${new Date(m.last_lead_at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}` : "Nenhum lead ainda"}>
          <LeadsPerDay byDay={m.by_day} start={campaign.start_date} end={campaign.end_date} today={today} />
        </Panel>
        <Panel title="Funil da campanha" subtitle="Do lead à venda">
          <Funnel
            steps={[
              { label: "Leads", value: m.leads },
              { label: "Qualificados", value: m.qualified },
              { label: "Negociações", value: m.deals },
              { label: "Vendas", value: m.sales },
            ]}
          />
        </Panel>
      </div>

      {hasGoals && (
        <Panel title="Metas">
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <GoalProgress label="Leads" value={m.leads} goal={campaign.goals.leads} />
            <GoalProgress label="Negociações" value={m.deals} goal={campaign.goals.deals} />
            <GoalProgress label="Vendas" value={m.sales} goal={campaign.goals.sales} />
            <GoalProgress label="Valor contratado" value={m.contracted} goal={campaign.goals.revenue} format={money} />
          </div>
        </Panel>
      )}
    </div>
  );
}
