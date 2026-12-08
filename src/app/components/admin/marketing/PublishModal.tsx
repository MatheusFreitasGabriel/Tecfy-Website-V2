"use client";

import { useState } from "react";
import { validatePublishForm, type PublishForm } from "@/lib/admin/marketing/marketingValidation";
import type { PostRow } from "@/lib/admin/marketing/types";
import type { FieldErrors } from "@/lib/admin/crm/validation";
import Button from "../form/Button";
import { Field, TextInput, inputClass } from "../form/Field";
import Modal from "../form/Modal";
import { mktRequest } from "./marketingVisuals";

const nowParts = () => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date())
      .map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
};

/** "Marcar postado": quando foi ao ar e o link. Cria a tarefa de coletar análises (14 dias). */
export default function PublishModal({ post, channelName, basePath, onClose, onDone }: { post: PostRow; channelName: string; basePath: string; onClose: () => void; onDone: () => void }) {
  const [form, setForm] = useState<PublishForm>(() => ({ ...nowParts(), url: post.url ?? "" }));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (busy) return;
    const parsed = validatePublishForm(form, new Date().toISOString());
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setBusy(true);
    setServerError(null);
    const result = await mktRequest(`${basePath}/api/crm/marketing/posts/${post.id}`, "PATCH", { publish: form });
    setBusy(false);
    if (!result.ok) {
      setServerError(result.text);
      setErrors(result.fields ?? {});
      return;
    }
    onDone();
  };

  return (
    <Modal
      title="Marcar como postado"
      description={`${post.title} · ${channelName}. Daqui a 14 dias o painel pede as análises.`}
      onClose={() => !busy && onClose()}
      widthClass="max-w-[520px]"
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
              {busy ? "Salvando..." : "Marcar postado"}
            </Button>
          </div>
        </div>
      }
    >
      <form
        className="grid grid-cols-[1fr_120px] gap-x-4 gap-y-[18px]"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="Data" required error={errors.date}>
          {(p) => <input {...p} type="date" value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} className={`${inputClass} h-11`} />}
        </Field>
        <Field label="Hora" error={errors.time}>
          {(p) => <input {...p} type="time" value={form.time} onChange={(e) => setForm((f) => ({ ...f, time: e.target.value }))} className={`${inputClass} h-11`} />}
        </Field>
        <Field label="Link do post" error={errors.url} hint="Opcional, mas ajuda na hora de coletar as análises." className="col-span-2">
          {(p) => <TextInput {...p} autoFocus value={form.url} onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))} placeholder="https://..." />}
        </Field>
      </form>
    </Modal>
  );
}
