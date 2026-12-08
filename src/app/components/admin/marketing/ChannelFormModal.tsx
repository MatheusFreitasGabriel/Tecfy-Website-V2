"use client";

import { useState } from "react";
import { FaCheck, FaPlus, FaTrash } from "react-icons/fa6";
import { extraMetricFormats, marketingChannelKinds, marketingNetworks, stageColors } from "@/lib/admin/crm/options";
import { MKT_LIMITS, validateChannelForm, type ChannelForm } from "@/lib/admin/marketing/marketingValidation";
import type { FieldErrors } from "@/lib/admin/crm/validation";
import Button from "../form/Button";
import { Field, Select, TextInput } from "../form/Field";
import Modal from "../form/Modal";
import { ChannelAvatar, colorVar } from "./marketingVisuals";

interface ChannelFormModalProps {
  mode: "create" | "edit";
  initial: ChannelForm;
  busy: boolean;
  serverError: string | null;
  serverFields?: FieldErrors;
  onClose: () => void;
  onSubmit: (form: ChannelForm) => void;
}

const newMetricId = () => `m_${Math.random().toString(36).slice(2, 10)}`;

/** Cadastro do canal (a "pasta"): rede, de quem é, @, cor, meta de seguidores e métricas extras. */
export default function ChannelFormModal({ mode, initial, busy, serverError, serverFields, onClose, onSubmit }: ChannelFormModalProps) {
  const [form, setForm] = useState<ChannelForm>(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const err = (k: string) => errors[k] || serverFields?.[k] || undefined;
  const set = <K extends keyof ChannelForm>(key: K, value: ChannelForm[K]) => setForm((f) => ({ ...f, [key]: value }));

  const submit = () => {
    if (busy) return;
    const parsed = validateChannelForm(form);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    onSubmit(form);
  };

  const setMetric = (i: number, patch: Partial<ChannelForm["extra_metrics"][number]>) =>
    set("extra_metrics", form.extra_metrics.map((m, j) => (j === i ? { ...m, ...patch } : m)));

  return (
    <Modal
      title={mode === "create" ? "Novo canal" : "Editar canal"}
      description="Cada canal é uma pasta: dentro dele ficam os posts, as ideias e os seguidores."
      onClose={() => !busy && onClose()}
      widthClass="max-w-[720px]"
      footer={
        <div className="flex flex-col gap-3">
          {serverError && (
            <p role="alert" className="text-sm font-medium text-admin-danger">
              {serverError}
            </p>
          )}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              Cancelar
            </Button>
            <Button onClick={submit} disabled={busy}>
              {busy ? "Salvando..." : mode === "create" ? "Criar canal" : "Salvar alterações"}
            </Button>
          </div>
        </div>
      }
    >
      <form
        className="grid grid-cols-1 gap-x-4 gap-y-[18px] sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="flex items-center gap-4 sm:col-span-2">
          <ChannelAvatar channel={{ network: marketingNetworks.is(form.network) ? form.network : "outro", color: stageColors.is(form.color) ? form.color : "blue" }} size="lg" />
          <Field label="Nome do canal" required error={err("name")} className="flex-1">
            {(p) => <TextInput {...p} autoFocus maxLength={MKT_LIMITS.channelName} value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Ex.: Instagram da empresa" />}
          </Field>
        </div>
        <Field label="Rede" required error={err("network")}>
          {(p) => <Select {...p} options={marketingNetworks.options} value={form.network} onChange={(e) => set("network", e.target.value)} />}
        </Field>
        <Field label="Perfil" required error={err("kind")}>
          {(p) => <Select {...p} options={marketingChannelKinds.options} value={form.kind} onChange={(e) => set("kind", e.target.value)} />}
        </Field>
        <Field label="@ do perfil" error={err("handle")}>
          {(p) => <TextInput {...p} maxLength={MKT_LIMITS.handle + 1} value={form.handle} onChange={(e) => set("handle", e.target.value)} placeholder="@tecfy" />}
        </Field>
        <Field label="Link do perfil" error={err("url")}>
          {(p) => <TextInput {...p} value={form.url} onChange={(e) => set("url", e.target.value)} placeholder="instagram.com/tecfy" />}
        </Field>
        <Field label="Meta de seguidores" error={err("follower_goal")} hint="Opcional. Mostra o progresso na pasta do canal.">
          {(p) => <TextInput {...p} inputMode="numeric" value={form.follower_goal} onChange={(e) => set("follower_goal", e.target.value)} placeholder="Ex.: 10.000" />}
        </Field>
        <div className="flex flex-col gap-[3px]">
          <span className="pb-1 text-[11px] font-semibold uppercase leading-4 tracking-[0.06em] text-white/55">Cor</span>
          <div role="radiogroup" aria-label="Cor do canal" className="flex h-11 items-center gap-2">
            {stageColors.options.map((c) => (
              <button
                key={c.value}
                type="button"
                role="radio"
                aria-checked={form.color === c.value}
                aria-label={c.label}
                title={c.label}
                onClick={() => set("color", c.value)}
                style={colorVar(c.value)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-(--pc) outline-offset-2 transition-transform hover:scale-110 aria-checked:outline aria-checked:outline-2 aria-checked:outline-white"
              >
                {form.color === c.value && <FaCheck aria-hidden className="h-3 w-3 text-background" />}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-admin-divider pt-5 sm:col-span-2">
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-[0.06em] text-text-primary">Métricas extras</h3>
            <p className="text-xs font-medium text-admin-text-hint">
              Além das padrão (visualizações, alcance, curtidas, leads, MQL…), crie as que só este canal tem. Ex.: retenção (%), tempo médio assistido.
            </p>
          </div>
          {form.extra_metrics.map((m, i) => (
            <div key={m.id} className="grid grid-cols-[1fr_170px_auto] items-start gap-3">
              <Field label={`Métrica ${i + 1}`} error={err(`extra_${i}`)}>
                {(p) => <TextInput {...p} maxLength={MKT_LIMITS.extraLabel} value={m.label} onChange={(e) => setMetric(i, { label: e.target.value })} placeholder="Ex.: Retenção" />}
              </Field>
              <Field label="Formato">
                {(p) => <Select {...p} options={extraMetricFormats.options} value={m.format} onChange={(e) => setMetric(i, { format: e.target.value })} />}
              </Field>
              <button
                type="button"
                onClick={() => set("extra_metrics", form.extra_metrics.filter((_, j) => j !== i))}
                aria-label={`Remover ${m.label || "métrica"}`}
                className="mt-[22px] inline-flex h-11 w-11 items-center justify-center rounded-lg text-admin-text-hint hover:bg-admin-card hover:text-admin-danger"
              >
                <FaTrash aria-hidden className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {err("extra_metrics") && <p className="text-xs font-medium text-admin-danger">{err("extra_metrics")}</p>}
          {form.extra_metrics.length < MKT_LIMITS.extraMetrics && (
            <Button variant="secondary" icon={FaPlus} className="w-fit" onClick={() => set("extra_metrics", [...form.extra_metrics, { id: newMetricId(), label: "", format: "numero" }])}>
              Adicionar métrica
            </Button>
          )}
          {mode === "edit" && <p className="text-xs text-admin-text-hint">Remover uma métrica só a esconde: os valores já registrados nos posts não são apagados.</p>}
        </div>
      </form>
    </Modal>
  );
}
