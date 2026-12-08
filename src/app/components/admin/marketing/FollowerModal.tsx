"use client";

import { useState } from "react";
import { validateFollowerForm, type FollowerForm } from "@/lib/admin/marketing/marketingValidation";
import type { FieldErrors } from "@/lib/admin/crm/validation";
import Button from "../form/Button";
import { Field, TextInput, inputClass } from "../form/Field";
import Modal from "../form/Modal";
import { mktRequest } from "./marketingVisuals";

interface FollowerModalProps {
  basePath: string;
  channelId: string;
  channelName: string;
  today: string;
  /** Último total registrado (sugestão / comparação). */
  lastFollowers: number | null;
  onClose: () => void;
  onSaved: () => void;
}

/** Registro semanal de seguidores: total + (opcional) ganhos e perdidos que a rede mostra. */
export default function FollowerModal({ basePath, channelId, channelName, today, lastFollowers, onClose, onSaved }: FollowerModalProps) {
  const [form, setForm] = useState<FollowerForm>({ date: today, followers: "", gained: "", lost: "" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof FollowerForm, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const parsed = validateFollowerForm(form, today);
  const diff = parsed.ok && lastFollowers !== null ? parsed.value.followers - lastFollowers : null;

  const submit = async () => {
    if (busy) return;
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setBusy(true);
    setServerError(null);
    const result = await mktRequest(`${basePath}/api/crm/marketing/followers`, "POST", { channel_id: channelId, entry: form });
    setBusy(false);
    if (!result.ok) {
      setServerError(result.text);
      setErrors(result.fields ?? {});
      return;
    }
    onSaved();
  };

  return (
    <Modal
      title="Registrar seguidores"
      description={`${channelName}. O ideal é uma vez por semana, no mesmo dia. Registrar de novo na mesma data substitui.`}
      onClose={() => !busy && onClose()}
      widthClass="max-w-[560px]"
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
              {busy ? "Salvando..." : "Registrar"}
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
        <Field label="Data" required error={errors.date}>
          {(p) => <input {...p} type="date" max={today} value={form.date} onChange={(e) => set("date", e.target.value)} className={`${inputClass} h-11`} />}
        </Field>
        <Field label="Total de seguidores" required error={errors.followers} hint={lastFollowers !== null ? `Último registro: ${lastFollowers.toLocaleString("pt-BR")}` : undefined}>
          {(p) => <TextInput {...p} autoFocus inputMode="numeric" value={form.followers} onChange={(e) => set("followers", e.target.value)} placeholder="Ex.: 12.345" />}
        </Field>
        <Field label="Novos seguidores na semana" error={errors.gained} hint="Opcional, se a rede mostrar.">
          {(p) => <TextInput {...p} inputMode="numeric" value={form.gained} onChange={(e) => set("gained", e.target.value)} placeholder="Ex.: 180" />}
        </Field>
        <Field label="Deixaram de seguir" error={errors.lost} hint="Opcional, se a rede mostrar.">
          {(p) => <TextInput {...p} inputMode="numeric" value={form.lost} onChange={(e) => set("lost", e.target.value)} placeholder="Ex.: 25" />}
        </Field>
        {diff !== null && (
          <p className="rounded-lg bg-admin-drawer-card px-4 py-3 text-xs font-medium text-admin-text-label sm:col-span-2">
            Diferença para o último registro:{" "}
            <strong className={diff > 0 ? "text-admin-success" : diff < 0 ? "text-admin-danger" : "text-text-primary"}>
              {diff > 0 ? "+" : ""}
              {diff.toLocaleString("pt-BR")}
            </strong>
            . Sem ganhos e perdidos informados, o painel usa essa diferença.
          </p>
        )}
      </form>
    </Modal>
  );
}
