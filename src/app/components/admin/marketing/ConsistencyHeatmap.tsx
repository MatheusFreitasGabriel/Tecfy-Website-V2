"use client";

import type { HeatCell } from "@/lib/admin/marketing/marketingSchedule";
import { WEEKDAY_SHORT } from "@/lib/admin/marketing/marketingSchedule";
import { shortDay } from "./marketingVisuals";

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

function cellClass(c: HeatCell): string {
  if (c.future) return "bg-admin-badge/30";
  if (c.ratio === null) return "bg-admin-badge/60";
  if (c.ratio >= 1) return "bg-admin-success";
  if (c.ratio >= 0.5) return "bg-admin-success/50";
  if (c.ratio > 0) return "bg-admin-stage-amber/60";
  return "bg-admin-danger/50";
}

function cellText(c: HeatCell): string {
  const day = shortDay(c.day, true);
  if (c.future) return `${day} · ainda não chegou`;
  if (!c.slots) return `${day} · sem meta${c.done ? ` · ${c.done} postado(s)` : ""}`;
  return `${day} · ${c.done} de ${c.slots} vagas cumpridas`;
}

/** Mapa de calor (semanas × dias): quanto da meta de cada dia foi cumprido. */
export default function ConsistencyHeatmap({ weeks }: { weeks: HeatCell[][] }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto">
        <div className="inline-flex gap-1.5">
          <div className="flex flex-col gap-[3px] pt-5">
            {WEEKDAY_SHORT.map((d, i) => (
              <span key={d} className={`h-3 text-[10px] leading-3 text-admin-text-hint ${i % 2 ? "invisible" : ""}`}>
                {d}
              </span>
            ))}
          </div>
          <div className="flex gap-[3px]">
            {weeks.map((week, w) => {
              const month = Number(week[0].day.slice(5, 7));
              const showMonth = w === 0 || Number(weeks[w - 1][0].day.slice(5, 7)) !== month;
              return (
                <div key={week[0].day} className="flex flex-col gap-[3px]">
                  <span className="h-[17px] text-[10px] leading-3 text-admin-text-hint">{showMonth ? MONTHS[month - 1] : ""}</span>
                  {week.map((c) => (
                    <span key={c.day} title={cellText(c)} aria-label={cellText(c)} className={`h-3 w-3 rounded-[2px] ${cellClass(c)}`} />
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-[11px] text-admin-text-hint">
        {[
          ["bg-admin-danger/50", "Nada postado"],
          ["bg-admin-stage-amber/60", "Menos da metade"],
          ["bg-admin-success/50", "Metade ou mais"],
          ["bg-admin-success", "Meta cumprida"],
          ["bg-admin-badge/60", "Sem meta"],
        ].map(([cls, label]) => (
          <span key={label} className="inline-flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 rounded-[2px] ${cls}`} />
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}
