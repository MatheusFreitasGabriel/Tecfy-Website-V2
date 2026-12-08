"use client";

import { useId, useState } from "react";
import { postContentTypes, postStatuses } from "@/lib/admin/crm/options";
import type { AdminUserOption } from "@/lib/admin/crm/types";
import { ANALYSIS_DAYS, MKT_LIMITS, addDays, validatePostForm, type PostForm } from "@/lib/admin/marketing/marketingValidation";
import type { FieldErrors } from "@/lib/admin/crm/validation";
import Button from "../form/Button";
import { Field, Select, TextArea, TextInput, inputClass } from "../form/Field";
import Modal from "../form/Modal";
import SearchableSelect from "../form/SearchableSelect";
import { useCrmOptions } from "../leads/crmOptionsStore";

interface PostFormModalProps {
  mode: "create" | "edit";
  channelName: string;
  /** Sem canal fixo (calendário): escolher o canal no próprio cadastro. */
  channelOptions?: { value: string; label: string }[];
  initialChannelId?: string;
  initial: PostForm;
  admins: AdminUserOption[];
  /** Temas já usados (sugestões do campo). */
  pillars: string[];
  basePath: string;
  busy: boolean;
  serverError: string | null;
  serverFields?: FieldErrors;
  onClose: () => void;
  onSubmit: (form: PostForm, channelId?: string) => void;
}

function Section({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-1 border-t border-admin-divider pt-5 sm:col-span-2">
      <h3 className="text-sm font-semibold uppercase tracking-[0.06em] text-text-primary">{title}</h3>
      {hint && <p className="text-xs font-medium text-admin-text-hint">{hint}</p>}
    </div>
  );
}

const dateBr = (d: string) => d.split("-").reverse().join("/");

/** Cadastro do post: ideia, roteiro, publicação e campanha. As análises ficam na página do post. */
export default function PostFormModal({ mode, channelName, channelOptions, initialChannelId = "", initial, admins, pillars, basePath, busy, serverError, serverFields, onClose, onSubmit }: PostFormModalProps) {
  const [form, setForm] = useState<PostForm>(initial);
  const [channelId, setChannelId] = useState(initialChannelId || channelOptions?.[0]?.value || "");
  const [errors, setErrors] = useState<FieldErrors>({});
  const campaigns = useCrmOptions(basePath, "campaigns");
  const listId = useId();
  const err = (k: string) => errors[k] || serverFields?.[k] || undefined;
  const set = <K extends keyof PostForm>(key: K, value: PostForm[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    if (errors[key as string]) setErrors((e) => ({ ...e, [key]: "" }));
  };

  const submit = () => {
    if (busy) return;
    const parsed = validatePostForm(form, admins.map((a) => a.uid));
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    if (channelOptions && !channelId) {
      setErrors({ channel: "Escolha o canal." });
      return;
    }
    setErrors({});
    onSubmit(form, channelOptions ? channelId : undefined);
  };

  const publishing = form.status === "publicado" || form.status === "agendado";

  return (
    <Modal
      title={mode === "create" ? "Novo post" : "Editar post"}
      description={`${channelOptions ? "" : `Canal: ${channelName}. `}${mode === "create" ? "Comece como ideia e avance até publicado — ou registre um post que já está no ar." : "Cada alteração fica no histórico do post."}`}
      onClose={() => !busy && onClose()}
      widthClass="max-w-[880px]"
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
              {busy ? "Salvando..." : mode === "create" ? "Criar post" : "Salvar alterações"}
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
        {channelOptions && (
          <Field label="Canal" required error={err("channel")} className="sm:col-span-2">
            {(p) => <Select {...p} options={channelOptions} value={channelId} onChange={(e) => setChannelId(e.target.value)} />}
          </Field>
        )}
        <Field label="Título" required error={err("title")} hint="Só para você reconhecer o post na lista." className="sm:col-span-2">
          {(p) => <TextInput {...p} autoFocus maxLength={MKT_LIMITS.title} value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="Ex.: 3 sinais de que seu site está perdendo clientes" />}
        </Field>
        <Field label="Situação" required error={err("status")} hint={postStatuses.hint(form.status)}>
          {(p) => <Select {...p} options={postStatuses.options} value={form.status} onChange={(e) => set("status", e.target.value)} />}
        </Field>
        <Field label="Tipo de conteúdo" required error={err("content_type")}>
          {(p) => <Select {...p} options={postContentTypes.options} value={form.content_type} onChange={(e) => set("content_type", e.target.value)} />}
        </Field>
        <Field label="Tema / pilar" error={err("pillar")} hint="Ex.: bastidores, dica técnica, case. Ajuda a ver o que performa melhor.">
          {(p) => (
            <>
              <TextInput {...p} list={listId} maxLength={MKT_LIMITS.pillar} value={form.pillar} onChange={(e) => set("pillar", e.target.value)} placeholder="Ex.: Dica técnica" />
              <datalist id={listId}>
                {pillars.map((x) => (
                  <option key={x} value={x} />
                ))}
              </datalist>
            </>
          )}
        </Field>
        <Field label="Responsável" error={err("owner_uid")} hint="Recebe a tarefa de coletar as análises.">
          {(p) => <Select {...p} placeholder="Sem responsável (quem publicar)" options={admins.map((a) => ({ value: a.uid, label: a.name }))} value={form.owner_uid} onChange={(e) => set("owner_uid", e.target.value)} />}
        </Field>
        <Field label="Campanha" error={err("campaign_id")} hint="Opcional. O post aparece na aba Posts da campanha." className="sm:col-span-2">
          {(p) => (
            <SearchableSelect
              {...p}
              options={(campaigns.options ?? []).map((c) => ({ value: c.id, label: c.hint ? `${c.label} · ${c.hint}` : c.label }))}
              value={form.campaign_id}
              onChange={(value) => set("campaign_id", value)}
              placeholder={campaigns.options ? "Sem campanha" : "Carregando..."}
              searchPlaceholder="Buscar campanha"
            />
          )}
        </Field>

        <Section title="Datas e link" hint={`Ao marcar como publicado, o sistema cria a tarefa “Coletar análises” para ${ANALYSIS_DAYS} dias depois.`} />
        <Field label="Data planejada" error={err("planned_date")}>
          {(p) => <input {...p} type="date" value={form.planned_date} onChange={(e) => set("planned_date", e.target.value)} className={`${inputClass} h-11`} />}
        </Field>
        <div className="grid grid-cols-[1fr_120px] gap-3">
          <Field label={form.status === "agendado" ? "Vai ao ar em" : "Publicado em"} required={form.status === "publicado"} error={err("published_date")}>
            {(p) => <input {...p} type="date" value={form.published_date} onChange={(e) => set("published_date", e.target.value)} className={`${inputClass} h-11`} />}
          </Field>
          <Field label="Hora" error={err("published_time")}>
            {(p) => <input {...p} type="time" value={form.published_time} onChange={(e) => set("published_time", e.target.value)} className={`${inputClass} h-11`} />}
          </Field>
        </div>
        {form.status === "publicado" && form.published_date && (
          <p className="rounded-lg bg-admin-drawer-card px-4 py-3 text-xs font-medium text-admin-text-label sm:col-span-2">
            Coleta das análises em <strong className="text-text-primary">{dateBr(addDays(form.published_date, ANALYSIS_DAYS))}</strong> (tarefa automática para o responsável).
          </p>
        )}
        <Field label="Link do post" error={err("url")} className="sm:col-span-2">
          {(p) => <TextInput {...p} value={form.url} onChange={(e) => set("url", e.target.value)} placeholder={publishing ? "https://www.instagram.com/p/..." : "Depois de publicar"} />}
        </Field>

        <Section title="Conteúdo" hint="Roteiro, legenda e chamada. Tudo opcional." />
        <Field label="Gancho (primeiros segundos / primeira linha)" error={err("hook")} className="sm:col-span-2">
          {(p) => <TextArea {...p} maxLength={MKT_LIMITS.hook} value={form.hook} onChange={(e) => set("hook", e.target.value)} placeholder="Ex.: Seu site demora mais de 3 segundos? Você está perdendo metade dos clientes." />}
        </Field>
        <Field label="Roteiro" error={err("script")} hint={`${form.script.length.toLocaleString("pt-BR")} / ${MKT_LIMITS.script.toLocaleString("pt-BR")} caracteres`} className="sm:col-span-2">
          {(p) => <TextArea {...p} heightClass="h-[220px]" maxLength={MKT_LIMITS.script} value={form.script} onChange={(e) => set("script", e.target.value)} placeholder="Cena a cena, falas, texto do carrossel…" />}
        </Field>
        <Field label="Legenda" error={err("caption")} className="sm:col-span-2">
          {(p) => <TextArea {...p} heightClass="h-[120px]" maxLength={MKT_LIMITS.caption} value={form.caption} onChange={(e) => set("caption", e.target.value)} />}
        </Field>
        <Field label="Chamada para ação (CTA)" error={err("cta")}>
          {(p) => <TextInput {...p} maxLength={MKT_LIMITS.cta} value={form.cta} onChange={(e) => set("cta", e.target.value)} placeholder="Ex.: Comente SITE que eu te mando o checklist" />}
        </Field>
        <Field label="Hashtags" error={err("hashtags")}>
          {(p) => <TextInput {...p} maxLength={MKT_LIMITS.hashtags} value={form.hashtags} onChange={(e) => set("hashtags", e.target.value)} placeholder="#marketingdigital #sites" />}
        </Field>
      </form>
    </Modal>
  );
}
