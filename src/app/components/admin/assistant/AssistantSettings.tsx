"use client";

import Link from "next/link";
import { useState } from "react";
import { FaArrowLeft, FaCheck, FaPen, FaPlus, FaRobot, FaTrash, FaXmark } from "react-icons/fa6";
import type { MemoryView, UsageDetail, UsagePeriodKey } from "@/lib/admin/ai/chatTypes";
import { STRENGTHS, STRENGTH_ORDER, formatBrl, type Strength } from "@/lib/admin/ai/models";
import PageHeader from "../PageHeader";
import Button from "../form/Button";
import { Field, Select, TextArea, TextInput } from "../form/Field";
import { UsageBreakdown } from "./UsagePopover";

/** Espelho (cliente) de AiSettings. */
export interface SettingsValue {
  default_strength: Strength;
  daily_limit_brl: number | null;
  weekly_limit_brl: number | null;
  monthly_limit_brl: number | null;
  custom_instructions: string;
  message_tone: string;
  signature: string;
  show_thinking: boolean;
  use_memories: boolean;
}

const LIMIT_KEYS: { key: "daily_limit_brl" | "weekly_limit_brl" | "monthly_limit_brl"; period: UsagePeriodKey; label: string }[] = [
  { key: "daily_limit_brl", period: "day", label: "Limite por dia" },
  { key: "weekly_limit_brl", period: "week", label: "Limite por semana" },
  { key: "monthly_limit_brl", period: "month", label: "Limite por mês" },
];

const MEMORY_MAX = 300;
const brlInput = (n: number | null) => (n === null ? "" : n.toFixed(2).replace(".", ","));
const parseBrl = (s: string): number | null | "invalid" => {
  const t = s.trim().replace(/\./g, "").replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0.1 ? Math.round(n * 100) / 100 : "invalid";
};

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-lg border border-admin-card-border bg-admin-card p-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-semibold text-white">{title}</h2>
        {description && <p className="text-[13px] text-admin-text-hint">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 h-4 w-4 accent-white" />
      <span className="flex flex-col">
        <span className="text-sm font-semibold text-white">{label}</span>
        <span className="text-[12.5px] text-admin-text-hint">{hint}</span>
      </span>
    </label>
  );
}

function MemoryRow({ memory, basePath, onChange, onDelete }: { memory: MemoryView; basePath: string; onChange: (m: MemoryView) => void; onDelete: () => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(memory.text);
  const [busy, setBusy] = useState(false);

  async function save() {
    const value = text.trim();
    if (!value || value.length > MEMORY_MAX) return;
    setBusy(true);
    const res = await fetch(`${basePath}/api/ai/memories/${memory.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: value }) }).catch(() => null);
    setBusy(false);
    if (res?.ok) {
      onChange({ ...memory, text: value });
      setEditing(false);
    }
  }

  async function remove() {
    setBusy(true);
    const res = await fetch(`${basePath}/api/ai/memories/${memory.id}`, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (res?.ok) onDelete();
  }

  return (
    <li className="flex items-start gap-3 border-b border-admin-card-border/60 py-3 last:border-0">
      {editing ? (
        <div className="flex flex-1 flex-col gap-2">
          <TextInput value={text} maxLength={MEMORY_MAX} onChange={(e) => setText(e.target.value)} aria-label="Editar memória" autoFocus />
          <div className="flex gap-2">
            <Button icon={FaCheck} onClick={() => void save()} disabled={busy || !text.trim()}>
              Salvar
            </Button>
            <Button
              variant="ghost"
              icon={FaXmark}
              onClick={() => {
                setText(memory.text);
                setEditing(false);
              }}
            >
              Cancelar
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-1 flex-col gap-0.5">
            <p className="text-sm text-admin-text-description">{memory.text}</p>
            <p className="text-[11px] text-admin-text-hint">{memory.source === "ai" ? "Sugerida pela IA" : "Adicionada por você"}</p>
          </div>
          <button type="button" onClick={() => setEditing(true)} aria-label="Editar memória" className="p-1.5 text-admin-text-hint hover:text-white">
            <FaPen aria-hidden className="h-3 w-3" />
          </button>
          <button type="button" onClick={() => void remove()} disabled={busy} aria-label="Excluir memória" className="p-1.5 text-admin-text-hint hover:text-admin-danger">
            <FaTrash aria-hidden className="h-3 w-3" />
          </button>
        </>
      )}
    </li>
  );
}

interface AssistantSettingsProps {
  basePath: string;
  initialSettings: SettingsValue;
  serverLimits: Record<UsagePeriodKey, number>;
  initialMemories: MemoryView[];
  usage: UsageDetail | null;
}

/** Configurações do assistente: comportamento, mensagens, limites de gasto, memórias e uso. */
export default function AssistantSettings({ basePath, initialSettings, serverLimits, initialMemories, usage }: AssistantSettingsProps) {
  const [settings, setSettings] = useState(initialSettings);
  const [draft, setDraft] = useState(initialSettings);
  const [limits, setLimits] = useState(() => Object.fromEntries(LIMIT_KEYS.map(({ key }) => [key, brlInput(initialSettings[key])])) as Record<string, string>);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [memories, setMemories] = useState(initialMemories);
  const [newMemory, setNewMemory] = useState("");
  const [memoryBusy, setMemoryBusy] = useState(false);
  const [memoryError, setMemoryError] = useState<string | null>(null);

  const limitErrors: Record<string, string> = {};
  for (const { key, period } of LIMIT_KEYS) {
    const parsed = parseBrl(limits[key]);
    if (parsed === "invalid") limitErrors[key] = "Valor inválido (mínimo R$ 0,10).";
    else if (parsed !== null && parsed > serverLimits[period]) limitErrors[key] = `O máximo permitido é ${formatBrl(serverLimits[period])}.`;
  }

  const set = <K extends keyof SettingsValue>(key: K, value: SettingsValue[K]) => setDraft((d) => ({ ...d, [key]: value }));

  async function save() {
    if (Object.keys(limitErrors).length) return;
    const patch: Partial<SettingsValue> = {
      ...draft,
      daily_limit_brl: parseBrl(limits.daily_limit_brl) as number | null,
      weekly_limit_brl: parseBrl(limits.weekly_limit_brl) as number | null,
      monthly_limit_brl: parseBrl(limits.monthly_limit_brl) as number | null,
    };
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch(`${basePath}/api/ai/settings`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { settings: SettingsValue };
      setSettings(data.settings);
      setDraft(data.settings);
      setNotice({ ok: true, text: "Salvo. Instruções, tom, assinatura e memórias valem para as próximas conversas." });
    } catch {
      setNotice({ ok: false, text: "Não foi possível salvar. Tente de novo." });
    } finally {
      setSaving(false);
    }
  }

  async function addMemory() {
    const text = newMemory.trim();
    if (!text) return;
    setMemoryBusy(true);
    setMemoryError(null);
    const res = await fetch(`${basePath}/api/ai/memories`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) }).catch(() => null);
    setMemoryBusy(false);
    if (res?.ok) {
      const data = (await res.json()) as { memory: MemoryView };
      setMemories((m) => [...m, data.memory]);
      setNewMemory("");
    } else setMemoryError(res?.status === 409 ? "Limite de 50 memórias atingido. Exclua alguma antes." : "Não foi possível salvar a memória.");
  }

  const dirty = JSON.stringify(draft) !== JSON.stringify(settings) || LIMIT_KEYS.some(({ key }) => limits[key] !== brlInput(settings[key]));

  return (
    <div className="flex min-h-screen w-full flex-col gap-8 p-8">
      <div className="flex flex-col gap-4">
        <Link href={`${basePath}/assistente`} className="flex w-fit items-center gap-2 text-[13px] font-semibold text-admin-text-label hover:text-white">
          <FaArrowLeft aria-hidden className="h-3 w-3" /> Voltar ao assistente
        </Link>
        <PageHeader icon={FaRobot} section="Assistente" title="Configurações" />
      </div>

      <div className="grid max-w-5xl grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-6">
          <Section title="Comportamento">
            <Field label="Força padrão" hint="Usada ao abrir uma conversa nova. Dá para trocar em cada mensagem.">
              {(a) => (
                <Select
                  {...a}
                  value={draft.default_strength}
                  onChange={(e) => set("default_strength", e.target.value as Strength)}
                  options={STRENGTH_ORDER.map((s) => ({ value: s, label: `${STRENGTHS[s].label} (${STRENGTHS[s].modelLabel}) — ${STRENGTHS[s].hint}` }))}
                />
              )}
            </Field>
            <Field label="Como você quer que a IA responda" hint={`${draft.custom_instructions.length}/1500 · ex.: "Respostas curtas, sempre com uma tabela no final".`}>
              {(a) => <TextArea {...a} heightClass="h-28" maxLength={1500} value={draft.custom_instructions} onChange={(e) => set("custom_instructions", e.target.value)} />}
            </Field>
            <Toggle checked={draft.show_thinking} onChange={(v) => set("show_thinking", v)} label="Mostrar o raciocínio" hint="Exibe um resumo recolhível do que a IA pensou antes de responder." />
          </Section>

          <Section title="Mensagens de follow-up" description="Usados quando a IA escreve WhatsApp e e-mail.">
            <Field label="Tom" hint='ex.: "informal, direto, sem emojis"'>
              {(a) => <TextInput {...a} maxLength={300} value={draft.message_tone} onChange={(e) => set("message_tone", e.target.value)} />}
            </Field>
            <Field label="Assinatura" hint='ex.: "Matheus — Tecfy"'>
              {(a) => <TextArea {...a} maxLength={300} value={draft.signature} onChange={(e) => set("signature", e.target.value)} />}
            </Field>
          </Section>

          <Section title="Limites de gasto" description="Você pode baixar os limites; o máximo é definido no servidor. Ao atingir qualquer um, a IA para até o período virar.">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {LIMIT_KEYS.map(({ key, period, label }) => (
                <Field key={key} label={label} error={limitErrors[key]} hint={`Máx. ${formatBrl(serverLimits[period])}. Vazio = máximo.`}>
                  {(a) => <TextInput {...a} inputMode="decimal" placeholder={brlInput(serverLimits[period])} value={limits[key]} onChange={(e) => setLimits((l) => ({ ...l, [key]: e.target.value }))} />}
                </Field>
              ))}
            </div>
          </Section>

          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => void save()} disabled={saving || !dirty || Object.keys(limitErrors).length > 0}>
              {saving ? "Salvando…" : "Salvar configurações"}
            </Button>
            {notice && <p className={`text-[13px] ${notice.ok ? "text-admin-success" : "text-admin-danger"}`}>{notice.text}</p>}
          </div>
        </div>

        <div className="flex flex-col gap-6">
          <Section title="Memórias" description="Fatos que a IA lembra em toda conversa nova (ex.: sua meta mensal, como você assina, regras do seu processo). A IA pode sugerir; só entra o que você aprovar.">
            <Toggle checked={draft.use_memories} onChange={(v) => set("use_memories", v)} label="Usar memórias" hint="Desligado, as conversas novas não recebem as memórias (salve as configurações)." />
            <div className="flex gap-2">
              <div className="flex-1">
                <TextInput
                  value={newMemory}
                  maxLength={MEMORY_MAX}
                  placeholder="Ex.: Minha meta é fechar 10 contratos por mês"
                  aria-label="Nova memória"
                  onChange={(e) => setNewMemory(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void addMemory();
                  }}
                />
              </div>
              <Button icon={FaPlus} onClick={() => void addMemory()} disabled={memoryBusy || !newMemory.trim()}>
                Adicionar
              </Button>
            </div>
            {memoryError && <p className="text-[12.5px] text-admin-danger">{memoryError}</p>}
            {memories.length ? (
              <ul className="flex flex-col">
                {memories.map((m) => (
                  <MemoryRow
                    key={m.id}
                    memory={m}
                    basePath={basePath}
                    onChange={(next) => setMemories((list) => list.map((x) => (x.id === next.id ? next : x)))}
                    onDelete={() => setMemories((list) => list.filter((x) => x.id !== m.id))}
                  />
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-admin-text-hint">Nenhuma memória ainda.</p>
            )}
            <p className="text-[11.5px] text-admin-text-hint">{memories.length}/50 · Mudanças valem para as próximas conversas.</p>
          </Section>

          {usage && (
            <Section title="Uso">
              <UsageBreakdown usage={usage} />
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
