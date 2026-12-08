"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { FaChevronLeft, FaChevronRight } from "react-icons/fa6";
import { campaignStatus } from "@/lib/admin/crm/campaignValidation";
import type { CampaignRow } from "@/lib/admin/crm/types";
import { CHANNEL_ICON, colorVar, integer } from "./campaignVisuals";

const monthName = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
const pad = (n: number) => String(n).padStart(2, "0");
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/**
 * Linha do tempo do mês (Gantt simples): uma barra por campanha no período dela, linha de "hoje".
 * Campanhas sem data ficam listadas abaixo, para lembrar de planejar.
 */
export default function CampaignsTimeline({ campaigns, basePath, today }: { campaigns: CampaignRow[]; basePath: string; today: string }) {
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [y, m] = month.split("-").map(Number);
  const total = daysIn(y, m);
  const first = `${month}-01`;
  const last = `${month}-${pad(total)}`;

  const rows = useMemo(
    () =>
      campaigns
        .filter((c) => c.start_date && c.start_date <= last && (!c.end_date || c.end_date >= first))
        .sort((a, b) => (a.start_date ?? "").localeCompare(b.start_date ?? "") || a.name.localeCompare(b.name, "pt-BR")),
    [campaigns, first, last],
  );
  const undated = campaigns.filter((c) => !c.start_date);

  const shift = (delta: number) => {
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    setMonth(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`);
  };
  const dayIndex = (date: string) => Number(date.slice(8, 10)) - 1;
  const todayInMonth = today.slice(0, 7) === month;
  const pct = (i: number) => `${(i / total) * 100}%`;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold capitalize text-text-primary">{monthName.format(new Date(Date.UTC(y, m - 1, 1)))}</h2>
        <div className="flex gap-2">
          <button type="button" onClick={() => shift(-1)} aria-label="Mês anterior" className="inline-flex h-10 w-10 items-center justify-center rounded-lg outline outline-1 -outline-offset-1 outline-admin-button-border hover:bg-admin-card">
            <FaChevronLeft aria-hidden className="h-3 w-3" />
          </button>
          <button type="button" onClick={() => setMonth(today.slice(0, 7))} className="h-10 rounded-lg px-4 text-xs font-semibold outline outline-1 -outline-offset-1 outline-admin-button-border hover:bg-admin-card">
            Hoje
          </button>
          <button type="button" onClick={() => shift(1)} aria-label="Próximo mês" className="inline-flex h-10 w-10 items-center justify-center rounded-lg outline outline-1 -outline-offset-1 outline-admin-button-border hover:bg-admin-card">
            <FaChevronRight aria-hidden className="h-3 w-3" />
          </button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl bg-admin-table outline outline-1 -outline-offset-1 outline-admin-table-border">
        <div className="min-w-[900px]">
          {/* Régua dos dias */}
          <div className="grid grid-cols-[240px_1fr] border-b border-admin-table-divider bg-admin-table-head">
            <div className="px-5 py-3 text-xs font-medium text-admin-table-head-text">Campanha</div>
            <div className="relative h-10">
              {Array.from({ length: total }, (_, i) => (
                <span
                  key={i}
                  className={`absolute top-0 flex h-full items-center justify-center text-[10px] font-medium ${todayInMonth && i === dayIndex(today) ? "text-text-primary" : "text-admin-text-hint"}`}
                  style={{ left: pct(i), width: pct(1) }}
                >
                  {i + 1}
                </span>
              ))}
            </div>
          </div>

          {rows.length === 0 ? (
            <p className="px-5 py-12 text-center text-sm text-admin-text-description">Nenhuma campanha com datas neste mês.</p>
          ) : (
            rows.map((c) => {
              const start = c.start_date! < first ? 0 : dayIndex(c.start_date!);
              const end = !c.end_date || c.end_date > last ? total - 1 : dayIndex(c.end_date);
              const Icon = CHANNEL_ICON[c.channel];
              const status = campaignStatus(c, today);
              return (
                <div key={c.id} className="grid grid-cols-[240px_1fr] border-b border-admin-table-divider last:border-0">
                  <Link href={`${basePath}/marketing/campanhas/${c.id}`} className="flex min-w-0 items-center gap-2 px-5 py-3 hover:bg-admin-card">
                    <Icon aria-hidden className="h-3 w-3 shrink-0 text-admin-text-hint" />
                    <span className="truncate text-[13px] font-semibold text-text-primary">{c.name}</span>
                  </Link>
                  <div className="relative h-12">
                    {todayInMonth && <span aria-hidden className="absolute inset-y-0 w-px bg-white/30" style={{ left: `calc(${pct(dayIndex(today))} + ${50 / total}%)` }} />}
                    <Link
                      href={`${basePath}/marketing/campanhas/${c.id}`}
                      style={{ ...colorVar(c.color), left: pct(start), width: pct(end - start + 1) }}
                      title={`${c.name} · ${integer.format(c.metrics.leads)} leads`}
                      className={`absolute top-1/2 flex h-7 -translate-y-1/2 items-center gap-2 overflow-hidden rounded-md border border-(--pc)/60 bg-(--pc)/20 px-2 text-[11px] font-semibold text-white hover:bg-(--pc)/35 ${
                        status === "cancelada" || status === "pausada" ? "opacity-50" : ""
                      } ${c.start_date! < first ? "rounded-l-none border-l-0" : ""} ${!c.end_date || c.end_date > last ? "rounded-r-none border-r-0" : ""}`}
                    >
                      <span className="truncate">{c.name}</span>
                      {c.metrics.leads > 0 && <span className="shrink-0 text-white/70">· {integer.format(c.metrics.leads)} leads</span>}
                    </Link>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {undated.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-admin-text-description">Sem datas ({undated.length})</p>
          <div className="flex flex-wrap gap-2">
            {undated.map((c) => (
              <Link key={c.id} href={`${basePath}/marketing/campanhas/${c.id}`} style={colorVar(c.color)} className="inline-flex h-8 items-center gap-2 rounded-full px-3 text-xs font-semibold text-admin-text-label outline outline-1 -outline-offset-1 outline-admin-card-border hover:bg-admin-card">
                <span aria-hidden className="h-2 w-2 rounded-full bg-(--pc)" />
                {c.name}
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
