"use client";

import { useState } from "react";
import type { StageColor } from "@/lib/admin/crm/options";
import type { FollowerWeek } from "@/lib/admin/marketing/marketingMetrics";
import { compact, shortDay, signed } from "./marketingVisuals";

const W = 720;
const H = 220;
const PAD = { top: 14, right: 10, bottom: 26, left: 44 };
const innerW = W - PAD.left - PAD.right;
const innerH = H - PAD.top - PAD.bottom;

/** Valor "redondo" para o topo do eixo. */
function niceMax(v: number): number {
  if (v <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(v));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * pow >= v / 1) ?? 10;
  return step * pow;
}

function Tip({ x, children }: { x: number; children: React.ReactNode }) {
  return (
    <div
      role="status"
      className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg bg-admin-card px-3 py-2 text-xs font-medium text-admin-text-label shadow-xl outline outline-1 -outline-offset-1 outline-admin-card-border"
      style={{ left: `clamp(80px, ${(x / W) * 100}%, calc(100% - 80px))` }}
    >
      {children}
    </div>
  );
}

function XLabels({ labels, step }: { labels: string[]; step: number }) {
  const every = Math.ceil(labels.length / 9);
  return (
    <g className="text-admin-text-hint" fontSize="11" fill="currentColor">
      {labels.map((l, i) =>
        i % every === 0 ? (
          <text key={l + i} x={PAD.left + step * i + step / 2} y={H - 8} textAnchor="middle">
            {shortDay(l)}
          </text>
        ) : null,
      )}
    </g>
  );
}

const Empty = ({ text }: { text: string }) => <p className="flex h-[160px] items-center justify-center text-center text-sm text-admin-text-hint">{text}</p>;

/** Seguidores ganhos (para cima) × perdidos (para baixo) por semana, com o saldo. */
export function GainLossChart({ weeks }: { weeks: FollowerWeek[] }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!weeks.some((w) => w.recorded)) return <Empty text="Registre os seguidores toda semana para ver ganhos e perdas aqui." />;
  const max = niceMax(Math.max(1, ...weeks.map((w) => Math.max(w.gained, w.lost))));
  const mid = PAD.top + innerH / 2;
  const scale = innerH / 2 / max;
  const step = innerW / weeks.length;
  const bar = Math.max(3, Math.min(22, step - 6));
  const w = hover !== null ? weeks[hover] : null;
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Seguidores ganhos e perdidos por semana" onMouseLeave={() => setHover(null)}>
        <g className="text-admin-text-hint" fontSize="11" fill="currentColor">
          {[max, max / 2, 0, -max / 2, -max].map((v) => {
            const y = mid - v * scale;
            return (
              <g key={v}>
                <line x1={PAD.left} x2={W - PAD.right} y1={y} y2={y} stroke="currentColor" strokeOpacity={v === 0 ? 0.5 : 0.12} />
                <text x={PAD.left - 6} y={y + 4} textAnchor="end">
                  {v > 0 ? "+" : v < 0 ? "−" : ""}
                  {compact.format(Math.abs(v))}
                </text>
              </g>
            );
          })}
        </g>
        <XLabels labels={weeks.map((x) => x.week)} step={step} />
        {weeks.map((x, i) => {
          const cx = PAD.left + step * i + step / 2;
          const dim = hover !== null && hover !== i ? 0.35 : 0.9;
          return (
            <g key={x.week}>
              {x.gained > 0 && <rect x={cx - bar / 2} y={mid - x.gained * scale} width={bar} height={x.gained * scale} rx={2} fill="var(--admin-success)" fillOpacity={dim} />}
              {x.lost > 0 && <rect x={cx - bar / 2} y={mid} width={bar} height={x.lost * scale} rx={2} fill="var(--admin-danger)" fillOpacity={dim} />}
              <rect x={PAD.left + step * i} y={PAD.top} width={step} height={innerH} fill="transparent" onMouseEnter={() => setHover(i)} />
            </g>
          );
        })}
        <polyline
          fill="none"
          stroke="#FFFFFF"
          strokeWidth={1.5}
          strokeOpacity={0.8}
          points={weeks
            .map((x, i) => (x.recorded ? `${PAD.left + step * i + step / 2},${mid - Math.max(-max, Math.min(max, x.net)) * scale}` : null))
            .filter(Boolean)
            .join(" ")}
          pointerEvents="none"
        />
        {weeks.map((x, i) => (x.recorded ? <circle key={x.week} cx={PAD.left + step * i + step / 2} cy={mid - Math.max(-max, Math.min(max, x.net)) * scale} r={2.5} fill="#FFFFFF" pointerEvents="none" /> : null))}
      </svg>
      {w && hover !== null && (
        <Tip x={PAD.left + step * hover + step / 2}>
          <p className="text-admin-text-hint">Semana de {shortDay(w.week, true)}</p>
          {w.recorded ? (
            <>
              <p className="text-admin-success">Ganhos: +{w.gained.toLocaleString("pt-BR")}</p>
              <p className="text-admin-danger">Perdidos: −{w.lost.toLocaleString("pt-BR")}</p>
              <p className="font-semibold text-text-primary">Saldo: {signed(w.net)}</p>
              {w.followers !== null && <p>Total: {w.followers.toLocaleString("pt-BR")}</p>}
              {w.estimated && <p className="text-[11px] text-admin-text-hint">Calculado pela diferença dos totais</p>}
            </>
          ) : (
            <p>Sem registro nesta semana</p>
          )}
        </Tip>
      )}
      <div className="mt-2 flex flex-wrap gap-4 text-xs font-medium text-admin-text-description">
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm bg-admin-success" />Ganhos</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm bg-admin-danger" />Perdidos</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-0.5 w-3 bg-white" />Saldo</span>
      </div>
    </div>
  );
}

export interface LineSeries {
  id: string;
  label: string;
  color: StageColor | "white";
  points: (number | null)[];
}

/** Linhas por semana (ex.: seguidores por canal). */
export function LineChart({ labels, series, emptyText }: { labels: string[]; series: LineSeries[]; emptyText: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const values = series.flatMap((s) => s.points.filter((v): v is number => v !== null));
  if (!values.length) return <Empty text={emptyText} />;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || Math.max(1, hi * 0.1);
  const min = Math.max(0, lo - span * 0.15);
  const max = hi + span * 0.15;
  const step = innerW / labels.length;
  const y = (v: number) => PAD.top + innerH - ((v - min) / (max - min)) * innerH;
  const color = (c: LineSeries["color"]) => (c === "white" ? "#FFFFFF" : `var(--admin-stage-${c})`);
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Evolução por semana" onMouseLeave={() => setHover(null)}>
        <g className="text-admin-text-hint" fontSize="11" fill="currentColor">
          {[0, 0.5, 1].map((t) => {
            const v = min + (max - min) * t;
            return (
              <g key={t}>
                <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="currentColor" strokeOpacity={0.12} />
                <text x={PAD.left - 6} y={y(v) + 4} textAnchor="end">
                  {compact.format(v)}
                </text>
              </g>
            );
          })}
        </g>
        <XLabels labels={labels} step={step} />
        {series.map((s) => {
          const pts = s.points.map((v, i) => (v === null ? null : `${PAD.left + step * i + step / 2},${y(v)}`)).filter(Boolean);
          return (
            <g key={s.id} pointerEvents="none">
              <polyline fill="none" stroke={color(s.color)} strokeWidth={2} points={pts.join(" ")} />
              {s.points.map((v, i) => (v === null ? null : <circle key={i} cx={PAD.left + step * i + step / 2} cy={y(v)} r={hover === i ? 3.5 : 2} fill={color(s.color)} />))}
            </g>
          );
        })}
        {labels.map((l, i) => (
          <rect key={l + i} x={PAD.left + step * i} y={PAD.top} width={step} height={innerH} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
      </svg>
      {hover !== null && (
        <Tip x={PAD.left + step * hover + step / 2}>
          <p className="text-admin-text-hint">Semana de {shortDay(labels[hover], true)}</p>
          {series.map((s) => (
            <p key={s.id} className="flex items-center gap-1.5">
              <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: color(s.color) }} />
              {s.label}: <span className="font-semibold text-text-primary">{s.points[hover] === null ? "—" : s.points[hover]!.toLocaleString("pt-BR")}</span>
            </p>
          ))}
        </Tip>
      )}
      {series.length > 1 && (
        <div className="mt-2 flex flex-wrap gap-4 text-xs font-medium text-admin-text-description">
          {series.map((s) => (
            <span key={s.id} className="inline-flex items-center gap-1.5">
              <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: color(s.color) }} />
              {s.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Barras empilhadas por semana (ex.: posts publicados por canal). */
export function StackedBars({ labels, stacks, emptyText }: { labels: string[]; stacks: { id: string; label: string; color: StageColor; values: number[] }[]; emptyText: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const totals = labels.map((_, i) => stacks.reduce((s, st) => s + (st.values[i] ?? 0), 0));
  if (!totals.some(Boolean)) return <Empty text={emptyText} />;
  const max = niceMax(Math.max(...totals));
  const step = innerW / labels.length;
  const bar = Math.max(3, Math.min(22, step - 6));
  const base = PAD.top + innerH;
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Posts por semana" onMouseLeave={() => setHover(null)}>
        <g className="text-admin-text-hint" fontSize="11" fill="currentColor">
          {[0, 0.5, 1].map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={W - PAD.right} y1={base - innerH * t} y2={base - innerH * t} stroke="currentColor" strokeOpacity={t === 0 ? 0.5 : 0.12} />
              <text x={PAD.left - 6} y={base - innerH * t + 4} textAnchor="end">
                {Math.round(max * t)}
              </text>
            </g>
          ))}
        </g>
        <XLabels labels={labels} step={step} />
        {labels.map((l, i) => {
          let acc = 0;
          return (
            <g key={l + i}>
              {stacks.map((st) => {
                const v = st.values[i] ?? 0;
                if (!v) return null;
                const h = (v / max) * innerH;
                acc += h;
                return <rect key={st.id} x={PAD.left + step * i + (step - bar) / 2} y={base - acc} width={bar} height={h} fill={`var(--admin-stage-${st.color})`} fillOpacity={hover === null || hover === i ? 0.9 : 0.35} />;
              })}
              <rect x={PAD.left + step * i} y={PAD.top} width={step} height={innerH} fill="transparent" onMouseEnter={() => setHover(i)} />
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <Tip x={PAD.left + step * hover + step / 2}>
          <p className="text-admin-text-hint">Semana de {shortDay(labels[hover], true)}</p>
          <p className="font-semibold text-text-primary">{totals[hover]} {totals[hover] === 1 ? "post" : "posts"}</p>
          {stacks.filter((st) => st.values[hover]).map((st) => (
            <p key={st.id}>
              {st.label}: {st.values[hover]}
            </p>
          ))}
        </Tip>
      )}
    </div>
  );
}

/** Lista com barra horizontal (ranking simples). */
export function BarList({ items, emptyText }: { items: { id: string; label: React.ReactNode; value: number; display: string; sub?: string }[]; emptyText: string }) {
  const max = Math.max(0, ...items.map((i) => i.value));
  if (!items.length || !max) return <Empty text={emptyText} />;
  return (
    <ul className="flex flex-col gap-3">
      {items.map((i) => (
        <li key={i.id} className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-3 text-xs font-medium">
            <span className="min-w-0 truncate text-admin-text-label">{i.label}</span>
            <span className="shrink-0 text-admin-text-hint">
              <span className="text-sm font-semibold text-text-primary">{i.display}</span>
              {i.sub && ` · ${i.sub}`}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-admin-badge">
            <div className="h-full rounded-full bg-white/85" style={{ width: `${Math.max(2, Math.round((i.value / max) * 100))}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Painel com título (gráficos). */
export function Panel({ title, subtitle, action, children, className = "" }: { title: string; subtitle?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`flex min-w-0 flex-col gap-4 rounded-2xl bg-background-kpi p-5 outline outline-1 -outline-offset-1 outline-admin-card-border ${className}`}>
      <header className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-medium text-text-primary">{title}</h3>
          {subtitle && <p className="text-xs font-medium text-admin-text-hint">{subtitle}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}
