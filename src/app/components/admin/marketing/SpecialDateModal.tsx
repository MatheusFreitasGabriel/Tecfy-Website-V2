"use client";

import { useState } from "react";
import { SPECIAL_DATE_KINDS, validateSpecialDate, type SpecialDateForm } from "@/lib/admin/marketing/marketingValidation";
import type { FieldErrors } from "@/lib/admin/crm/validation";
import Button from "../form/Button";
import { Field, Select, TextArea, TextInput, inputClass } from "../form/Field";
import Modal from "../form/Modal";
import { mktRequest } from "./marketingVisuals";

/** Nova data especial no calendário (comemorativa, tema do período, lançamento). */
export default function SpecialDateModal({ basePath, initialDate, onClose, onSaved }: { basePath: string; initialDate: string; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<SpecialDateForm>({ date: initialDate, title: "", kind: "tema", notes: "" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof SpecialDateForm, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    if (busy) return;
    const parsed = validateSpecialDate(form);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setBusy(true);
    const result = await mktRequest(`${basePath}/api/crm/marketing/dates`, "POST", { date: form });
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
      title="Nova data especial"
      description="Aparece no topo do dia no calendário, para planejar conteúdo em volta dela."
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
              {busy ? "Salvando..." : "Adicionar"}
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
        <Field label="Nome" required error={errors.title} className="sm:col-span-2">
          {(p) => <TextInput {...p} autoFocus maxLength={80} value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="Ex.: Aniversário da Tecfy, Semana do site" />}
        </Field>
        <Field label="Data" required error={errors.date}>
          {(p) => <input {...p} type="date" value={form.date} onChange={(e) => set("date", e.target.value)} className={`${inputClass} h-11`} />}
        </Field>
        <Field label="Tipo" required error={errors.kind}>
          {(p) => <Select {...p} options={SPECIAL_DATE_KINDS} value={form.kind} onChange={(e) => set("kind", e.target.value)} />}
        </Field>
        <Field label="Observação" error={errors.notes} className="sm:col-span-2">
          {(p) => <TextArea {...p} maxLength={300} value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Ideia de conteúdo, oferta, hashtag do dia…" />}
        </Field>
      </form>
    </Modal>
  );
}
