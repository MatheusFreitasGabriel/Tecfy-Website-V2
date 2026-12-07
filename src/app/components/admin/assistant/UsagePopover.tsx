"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { FaGaugeHigh, FaXmark } from "react-icons/fa6";
import type { UsageDetail, UsagePeriod, UsagePeriodKey } from "@/lib/admin/ai/chatTypes";
import { STRENGTHS, STRENGTH_ORDER, formatBrl } from "@/lib/admin/ai/models";

const PERIOD_LABEL: Record<UsagePeriodKey, string> = {
  day: "Hoje",
  week: "Semana",
  month: "Mês",
};
const RESET_FMT = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

const ratioOf = (p: UsagePeriod) => (p.limit_brl > 0 ? Math.min(1, p.spent_brl / p.limit_brl) : 1);
const toneOf = (ratio: number) => (ratio >= 1 ? "bg-admin-danger" : ratio >= 0.8 ? "bg-admin-warning" : "bg-white/70");

function Bar({ ratio, className = "h-1.5" }: { ratio: number; className?: string }) {
  return (
    <div className={`${className} w-full overflow-hidden rounded-full bg-white/10`}>
      <div className={`h-full ${toneOf(ratio)}`} style={{ width: `${Math.max(ratio > 0 ? 2 : 0, ratio * 100)}%` }} />
    </div>
  );
}

/** Gasto de hoje, da semana e do mês contra cada limite + detalhe por agente (modal de uso e Configurações). */
export function UsageBreakdown({ usage }: { usage: UsageDetail }) {
  const [period, setPeriod] = useState<UsagePeriodKey>("day");
  const current = usage.periods[period];
  return (
    <>
      {/* Limites: dia, semana, mês */}
      <div className="flex flex-col gap-3">
        {(["day", "week", "month"] as const).map((key) => {
          const p = usage.periods[key];
          const r = ratioOf(p);
          return (
            <div key={key} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between text-[12px]">
                <span className="font-semibold text-admin-text-label">{PERIOD_LABEL[key]}</span>
                <span className={r >= 1 ? "text-admin-danger" : "text-admin-text-description"}>
                  {formatBrl(p.spent_brl)} <span className="text-admin-text-hint">de {formatBrl(p.limit_brl)}</span>
                </span>
              </div>
              <Bar ratio={r} />
              <span className="text-[11px] text-admin-text-hint">
                Resta {formatBrl(Math.max(0, p.limit_brl - p.spent_brl))} · zera {RESET_FMT.format(new Date(p.resets_at))}
              </span>
            </div>
          );
        })}
      </div>

      {/* Por agente */}
      <div className="mt-4 border-t border-admin-card-border pt-3">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-[12px] font-semibold text-admin-text-label">Por agente</p>
          <div className="flex rounded-lg border border-admin-card-border p-0.5" role="tablist">
            {(["day", "week", "month"] as const).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={period === key}
                onClick={() => setPeriod(key)}
                className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${period === key ? "bg-white text-black" : "text-admin-text-hint hover:text-white"}`}
              >
                {PERIOD_LABEL[key]}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          {STRENGTH_ORDER.map((s) => {
            const a = current.by_strength[s];
            const share = current.spent_brl > 0 ? a.spent_brl / current.spent_brl : 0;
            return (
              <div key={s} className="flex flex-col gap-1">
                <div className="flex items-baseline justify-between text-[12px]">
                  <span className="text-white">
                    {STRENGTHS[s].label} <span className="text-admin-text-hint">· {STRENGTHS[s].modelLabel}</span>
                  </span>
                  <span className="text-admin-text-description">
                    {formatBrl(a.spent_brl)}{" "}
                    <span className="text-admin-text-hint">
                      · {a.calls} {a.calls === 1 ? "chamada" : "chamadas"}
                    </span>
                  </span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                  <div className="h-full bg-white/50" style={{ width: `${share * 100}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

/**
 * Ícone de uso ao lado da caixa de mensagem. Clicar abre um micro modal (acima do ícone) com o gasto
 * de hoje, da semana e do mês contra cada limite, e o detalhe por agente (Fraco/Médio/Forte).
 */
export default function UsagePopover({ usage, basePath, onUsage }: { usage: UsageDetail | null; basePath: string; onUsage: (u: UsageDetail) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    // Atualiza ao abrir (outra aba pode ter gastado).
    fetch(`${basePath}/api/ai/usage`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { usage?: UsageDetail } | null) => data?.usage && onUsage(data.usage))
      .catch(() => {});
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open, basePath, onUsage]);

  if (!usage) return null;
  const worst = Math.max(...(["day", "week", "month"] as const).map((k) => ratioOf(usage.periods[k])));

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Uso da IA"
        className="flex h-8 items-center gap-2 rounded-lg px-2 text-[11.5px] font-medium text-admin-text-hint transition-colors hover:bg-white/5 hover:text-white"
      >
        <FaGaugeHigh aria-hidden className={`h-3.5 w-3.5 ${worst >= 1 ? "text-admin-danger" : worst >= 0.8 ? "text-admin-warning" : ""}`} />
        <span className="hidden sm:inline">
          {formatBrl(usage.today_brl)} de {formatBrl(usage.daily_limit_brl)} hoje
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Uso da IA"
          className="absolute bottom-11 left-0 z-30 w-[min(340px,calc(100vw-48px))] rounded-xl border border-admin-card-border bg-admin-card p-4 shadow-2xl"
        >
          <div className="mb-3 flex items-center justify-between">
            <p className="text-[13px] font-semibold text-white">Uso da IA</p>
            <button type="button" onClick={() => setOpen(false)} aria-label="Fechar" className="text-admin-text-hint hover:text-white">
              <FaXmark aria-hidden className="h-3.5 w-3.5" />
            </button>
          </div>

          <UsageBreakdown usage={usage} />

          {usage.limited_by === "global" && usage.remaining_brl <= 0 && (
            <p className="mt-3 text-[11.5px] text-admin-danger">O limite diário de todo o painel acabou.</p>
          )}
          <Link
            href={`${basePath}/assistente/configuracoes`}
            className="mt-3 block text-[11.5px] font-semibold text-admin-text-label underline underline-offset-2 hover:text-white"
          >
            Ajustar limites
          </Link>
        </div>
      )}
    </div>
  );
}
