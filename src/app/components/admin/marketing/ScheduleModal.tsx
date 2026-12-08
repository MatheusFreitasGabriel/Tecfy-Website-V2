"use client";

import { useState } from "react";
import { FaMinus, FaPlus } from "react-icons/fa6";
import { postContentTypes, type PostContentType } from "@/lib/admin/crm/options";
import { MAX_MIX_PER_FORMAT, MAX_POSTS_PER_DAY, WEEKDAY_SHORT } from "@/lib/admin/marketing/marketingSchedule";
import type { ChannelSchedule, MarketingChannel } from "@/lib/admin/marketing/types";
import Button from "../form/Button";
import Modal from "../form/Modal";
import { ChannelAvatar, FORMAT_ICON, mktRequest } from "./marketingVisuals";

interface ScheduleModalProps {
  channels: MarketingChannel[];
  basePath: string;
  initialChannelId?: string;
  onClose: () => void;
  onSaved: (count: number) => void;
}

const blank = (): ChannelSchedule => ({ weekdays: [0, 0, 0, 0, 0, 0, 0], mix: {} });
/** Forma canônica (sem formatos zerados, ordem fixa) para comparar. */
const canon = (s: ChannelSchedule | null) => {
  const v = s ?? blank();
  return JSON.stringify([v.weekdays, Object.entries(v.mix).filter(([, n]) => n).sort(([a], [b]) => a.localeCompare(b))]);
};
const same = (a: ChannelSchedule | null, b: ChannelSchedule) => canon(a) === canon(b);

function Stepper({ value, max, label, onChange }: { value: number; max: number; label: string; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center gap-1" role="group" aria-label={label}>
      <button type="button" onClick={() => onChange(Math.max(0, value - 1))} disabled={value <= 0} aria-label={`Menos em ${label}`} className="inline-flex h-7 w-7 items-center justify-center rounded-md text-admin-text-hint hover:bg-admin-badge hover:text-text-primary disabled:opacity-30">
        <FaMinus aria-hidden className="h-2.5 w-2.5" />
      </button>
      <span className={`w-5 text-center text-sm font-semibold ${value ? "text-text-primary" : "text-admin-text-hint"}`}>{value}</span>
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={`Mais em ${label}`} className="inline-flex h-7 w-7 items-center justify-center rounded-md text-admin-text-hint hover:bg-admin-badge hover:text-text-primary disabled:opacity-30">
        <FaPlus aria-hidden className="h-2.5 w-2.5" />
      </button>
    </div>
  );
}

/** Metas de frequência: posts por dia da semana e mix semanal de formatos, por canal. */
export default function ScheduleModal({ channels, basePath, initialChannelId, onClose, onSaved }: ScheduleModalProps) {
  const active = channels.filter((c) => !c.archived);
  const [selected, setSelected] = useState(initialChannelId && active.some((c) => c.id === initialChannelId) ? initialChannelId : (active[0]?.id ?? ""));
  const [drafts, setDrafts] = useState<Record<string, ChannelSchedule>>(() => Object.fromEntries(active.map((c) => [c.id, c.schedule ? { weekdays: [...c.schedule.weekdays], mix: { ...c.schedule.mix } } : blank()])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = drafts[selected];
  const channel = active.find((c) => c.id === selected);
  const changed = active.filter((c) => !same(c.schedule, drafts[c.id]));

  const update = (fn: (s: ChannelSchedule) => ChannelSchedule) => setDrafts((d) => ({ ...d, [selected]: fn(d[selected]) }));
  const perWeek = current ? current.weekdays.reduce((s, n) => s + n, 0) : 0;
  const mixTotal = current ? Object.values(current.mix).reduce((s, n) => s + (n ?? 0), 0) : 0;

  const save = async () => {
    setBusy(true);
    setError(null);
    for (const c of changed) {
      const s = drafts[c.id];
      const empty = s.weekdays.every((n) => !n) && !Object.values(s.mix).some(Boolean);
      const mix = Object.fromEntries(Object.entries(s.mix).filter(([, n]) => n));
      const result = await mktRequest(`${basePath}/api/crm/marketing/channels/${c.id}`, "PATCH", { schedule: empty ? null : { weekdays: s.weekdays, mix } });
      if (!result.ok) {
        setBusy(false);
        setError(`${c.name}: ${result.text}`);
        return;
      }
    }
    setBusy(false);
    onSaved(changed.length);
  };

  return (
    <Modal
      title="Metas de frequência"
      description="Quantos posts por dia em cada canal (viram as “vagas” do calendário) e quantos de cada formato por semana."
      onClose={() => !busy && onClose()}
      widthClass="max-w-[820px]"
      footer={
        <div className="flex flex-col gap-3">
          {error && (
            <p role="alert" className="text-sm font-medium text-admin-danger">
              {error}
            </p>
          )}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-admin-text-hint">{changed.length ? `${changed.length} ${changed.length === 1 ? "canal alterado" : "canais alterados"}` : "Nenhuma alteração"}</p>
            <div className="flex flex-col-reverse gap-3 sm:flex-row">
              <Button variant="secondary" onClick={onClose} disabled={busy}>
                Cancelar
              </Button>
              <Button onClick={save} disabled={busy || !changed.length}>
                {busy ? "Salvando..." : "Salvar metas"}
              </Button>
            </div>
          </div>
        </div>
      }
    >
      {!active.length ? (
        <p className="text-sm text-admin-text-description">Crie um canal no Operacional primeiro.</p>
      ) : (
        <div className="flex flex-col gap-6">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Canal">
            {active.map((c) => (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={selected === c.id}
                onClick={() => setSelected(c.id)}
                className="inline-flex h-10 items-center gap-2 rounded-lg px-3 text-[13px] font-semibold text-admin-text-label outline outline-1 -outline-offset-1 outline-admin-card-border hover:bg-admin-card aria-selected:bg-white aria-selected:text-background aria-selected:outline-white"
              >
                <ChannelAvatar channel={c} size="sm" />
                {c.name}
                {!same(c.schedule, drafts[c.id]) && <span aria-label="alterado" className="h-1.5 w-1.5 rounded-full bg-secondary" />}
              </button>
            ))}
          </div>

          {current && channel && (
            <>
              <section className="flex flex-col gap-3">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="text-sm font-semibold uppercase tracking-[0.06em] text-text-primary">Posts por dia</h3>
                  <span className="text-xs font-medium text-admin-text-hint">{perWeek} por semana</span>
                </div>
                <div className="grid grid-cols-7 gap-2">
                  {WEEKDAY_SHORT.map((label, i) => (
                    <div key={label} className="flex flex-col items-center gap-1.5 rounded-lg bg-admin-drawer-card py-3">
                      <span className="text-xs font-semibold text-admin-text-description">{label}</span>
                      <Stepper value={current.weekdays[i]} max={MAX_POSTS_PER_DAY} label={label} onChange={(v) => update((s) => ({ ...s, weekdays: s.weekdays.map((n, j) => (j === i ? v : n)) }))} />
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  {[
                    { label: "Seg a sex: 1", days: [1, 1, 1, 1, 1, 0, 0] },
                    { label: "Todo dia: 1", days: [1, 1, 1, 1, 1, 1, 1] },
                    { label: "Seg, qua, sex", days: [1, 0, 1, 0, 1, 0, 0] },
                    { label: "Ter e qui", days: [0, 1, 0, 1, 0, 0, 0] },
                    { label: "Zerar", days: [0, 0, 0, 0, 0, 0, 0] },
                  ].map((p) => (
                    <button key={p.label} type="button" onClick={() => update((s) => ({ ...s, weekdays: [...p.days] }))} className="h-8 rounded-full px-3 text-xs font-semibold text-admin-text-label outline outline-1 -outline-offset-1 outline-admin-card-border hover:bg-admin-card">
                      {p.label}
                    </button>
                  ))}
                </div>
              </section>

              <section className="flex flex-col gap-3 border-t border-admin-divider pt-5">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="text-sm font-semibold uppercase tracking-[0.06em] text-text-primary">Formatos por semana</h3>
                  <span className={`text-xs font-medium ${mixTotal > perWeek && perWeek ? "text-admin-stage-amber" : "text-admin-text-hint"}`}>
                    {mixTotal} de {perWeek} posts da semana{mixTotal > perWeek && perWeek ? " · mais formatos que vagas" : ""}
                  </span>
                </div>
                <p className="text-xs text-admin-text-hint">Opcional. Ex.: 2 carrosséis + 3 reels. O “Planejar semana” usa isto para escolher o formato de cada vaga.</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                  {postContentTypes.options.map((o) => {
                    const Icon = FORMAT_ICON[o.value as PostContentType];
                    const value = current.mix[o.value as PostContentType] ?? 0;
                    return (
                      <div key={o.value} className={`flex flex-col gap-2 rounded-lg p-3 ${value ? "bg-admin-card outline outline-1 -outline-offset-1 outline-admin-card-border" : "bg-admin-drawer-card"}`}>
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-admin-text-label">
                          <Icon aria-hidden className="h-3 w-3" />
                          {o.label}
                        </span>
                        <Stepper value={value} max={MAX_MIX_PER_FORMAT} label={o.label} onChange={(v) => update((s) => ({ ...s, mix: { ...s.mix, [o.value]: v } }))} />
                      </div>
                    );
                  })}
                </div>
              </section>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
