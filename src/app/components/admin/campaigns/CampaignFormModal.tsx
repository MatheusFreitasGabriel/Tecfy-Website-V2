"use client";

import { useRef, useState } from "react";
import { FaCheck } from "react-icons/fa6";
import { campaignChannels, campaignObjectives, stageColors } from "@/lib/admin/crm/options";
import type { AdminUserOption } from "@/lib/admin/crm/types";
import {
  CAMPAIGN_LANDINGS,
  CAMPAIGN_LIMITS,
  slugify,
  trackingUrl,
  utmForChannel,
  validateCampaignForm,
  type CampaignForm,
} from "@/lib/admin/crm/campaignValidation";
import { withoutKey, type FieldErrors } from "@/lib/admin/crm/validation";
import { maskCurrencyBRL } from "@/utils/masks";
import Button from "../form/Button";
import { Field, Select, TextArea, TextInput, inputClass } from "../form/Field";
import Modal from "../form/Modal";
import { colorVar } from "./campaignVisuals";

interface CampaignFormModalProps {
  mode: "create" | "edit";
  initial: CampaignForm;
  admins: AdminUserOption[];
  /** Produtos ativos (para "produtos em foco"). */
  products: { id: string; name: string }[];
  busy: boolean;
  serverError: string | null;
  /** Erros por campo vindos do servidor (ex.: código já usado). */
  serverFields?: FieldErrors;
  onClose: () => void;
  onSubmit: (form: CampaignForm) => void;
}

function SectionTitle({ children, hint }: { children: React.ReactNode; hint?: string }) {
  return (
    <div className="flex flex-col gap-1 border-t border-admin-divider pt-5 sm:col-span-2">
      <h3 className="text-sm font-semibold uppercase tracking-[0.06em] text-text-primary">{children}</h3>
      {hint && <p className="text-xs font-medium text-admin-text-hint">{hint}</p>}
    </div>
  );
}

/** Cadastro da campanha: o básico, período e orçamento, metas e o link rastreável (com prévia). */
export default function CampaignFormModal({ mode, initial, admins, products, busy, serverError, serverFields, onClose, onSubmit }: CampaignFormModalProps) {
  const [form, setForm] = useState<CampaignForm>(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  // O código acompanha o nome até ser editado à mão (na edição ele já existe: não muda sozinho).
  const slugTouched = useRef(mode === "edit" || Boolean(initial.slug));
  // A UTM acompanha o canal enquanto for a sugestão padrão.
  const allErrors = { ...serverFields, ...errors };

  const set = <K extends keyof CampaignForm>(key: K, value: CampaignForm[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    if (allErrors[key as string]) setErrors((e) => ({ ...withoutKey(e, key as string), [key]: "" }));
  };

  const setName = (name: string) => {
    setForm((f) => ({ ...f, name, ...(slugTouched.current ? {} : { slug: slugify(name) }) }));
    if (allErrors.name || allErrors.slug) setErrors((e) => ({ ...e, name: "", slug: "" }));
  };

  const setChannel = (channel: string) => {
    setForm((f) => {
      const before = utmForChannel(f.channel);
      const next = utmForChannel(channel);
      const followSuggestion = f.utm_source === before.source && f.utm_medium === before.medium;
      return { ...f, channel, ...(followSuggestion ? { utm_source: next.source, utm_medium: next.medium } : {}) };
    });
  };

  const submit = () => {
    if (busy) return;
    const parsed = validateCampaignForm(form, admins.map((a) => a.uid));
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    onSubmit({ ...form, slug: parsed.value.slug });
  };

  const preview = (() => {
    const slug = slugify(form.slug || form.name);
    if (!slug) return null;
    try {
      return trackingUrl({ slug, utm_source: form.utm_source || "origem", utm_medium: form.utm_medium || "meio", landing_path: form.landing_path });
    } catch {
      return null;
    }
  })();

  const toggleProduct = (id: string) =>
    set("product_ids", form.product_ids.includes(id) ? form.product_ids.filter((p) => p !== id) : [...form.product_ids, id].slice(0, CAMPAIGN_LIMITS.products));

  const err = (key: string) => allErrors[key] || undefined;

  return (
    <Modal
      title={mode === "create" ? "Nova campanha" : "Editar campanha"}
      description={
        mode === "create"
          ? "Começa em Planejamento. Quando estiver pronta, use “Liberar campanha” e ela segue as datas."
          : "Cada alteração fica registrada no histórico da campanha."
      }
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
              {busy ? "Salvando..." : mode === "create" ? "Criar campanha" : "Salvar alterações"}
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
        <Field label="Nome da campanha" required error={err("name")} className="sm:col-span-2">
          {(p) => <TextInput {...p} autoFocus maxLength={CAMPAIGN_LIMITS.name} value={form.name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Black Friday 2026 – Sites" />}
        </Field>
        <Field label="Canal" required error={err("channel")} hint={campaignChannels.hint(form.channel)}>
          {(p) => <Select {...p} options={campaignChannels.options} value={form.channel} onChange={(e) => setChannel(e.target.value)} />}
        </Field>
        <Field label="Objetivo" required error={err("objective")} hint={campaignObjectives.hint(form.objective)}>
          {(p) => <Select {...p} options={campaignObjectives.options} value={form.objective} onChange={(e) => set("objective", e.target.value)} />}
        </Field>
        <Field label="Responsável" error={err("owner_uid")}>
          {(p) => <Select {...p} placeholder="Sem responsável" options={admins.map((a) => ({ value: a.uid, label: a.name }))} value={form.owner_uid} onChange={(e) => set("owner_uid", e.target.value)} />}
        </Field>
        <div className="flex flex-col gap-[3px]">
          <span className="pb-1 text-[11px] font-semibold uppercase leading-4 tracking-[0.06em] text-white/55">Cor</span>
          <div role="radiogroup" aria-label="Cor da campanha" className="flex h-11 items-center gap-2">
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

        <Field label="Público-alvo" error={err("audience")} className="sm:col-span-2">
          {(p) => <TextArea {...p} maxLength={CAMPAIGN_LIMITS.audience} value={form.audience} onChange={(e) => set("audience", e.target.value)} placeholder="Quem queremos alcançar (segmento, cargo, região, dor principal)" />}
        </Field>
        <Field label="Descrição / oferta" error={err("description")} className="sm:col-span-2">
          {(p) => <TextArea {...p} maxLength={CAMPAIGN_LIMITS.description} value={form.description} onChange={(e) => set("description", e.target.value)} placeholder="O que vamos comunicar, a oferta e a chamada para ação" />}
        </Field>

        {products.length > 0 && (
          <div className="flex flex-col gap-2 sm:col-span-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-white/55">Produtos em foco</span>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Produtos em foco">
              {products.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={form.product_ids.includes(p.id)}
                  onClick={() => toggleProduct(p.id)}
                  className="h-8 rounded-full px-3 text-xs font-semibold text-admin-text-label outline outline-1 -outline-offset-1 outline-admin-card-border hover:bg-admin-card aria-pressed:bg-white aria-pressed:text-background aria-pressed:outline-white"
                >
                  {p.name}
                </button>
              ))}
            </div>
            {err("product_ids") && <p className="text-xs font-medium text-admin-danger">{err("product_ids")}</p>}
          </div>
        )}

        <SectionTitle hint="Sem datas, a campanha fica em Planejamento. Sem data de fim, segue ativa até você encerrar.">Período e orçamento</SectionTitle>
        <Field label="Início" error={err("start_date")}>
          {(p) => <input {...p} type="date" value={form.start_date} onChange={(e) => set("start_date", e.target.value)} className={`${inputClass} h-11`} />}
        </Field>
        <Field label="Fim" error={err("end_date")}>
          {(p) => <input {...p} type="date" min={form.start_date || undefined} value={form.end_date} onChange={(e) => set("end_date", e.target.value)} className={`${inputClass} h-11`} />}
        </Field>
        <Field label="Orçamento planejado" error={err("budget")} hint="Os gastos reais são lançados na página da campanha.">
          {(p) => <TextInput {...p} inputMode="numeric" value={form.budget} onChange={(e) => set("budget", maskCurrencyBRL(e.target.value))} placeholder="R$ 0,00" />}
        </Field>

        <SectionTitle hint="Opcional. A página da campanha mostra o progresso de cada meta.">Metas</SectionTitle>
        <Field label="Leads" error={err("goal_leads")}>
          {(p) => <TextInput {...p} inputMode="numeric" value={form.goal_leads} onChange={(e) => set("goal_leads", e.target.value.replace(/\D/g, "").slice(0, 7))} placeholder="Ex.: 50" />}
        </Field>
        <Field label="Negociações" error={err("goal_deals")} hint="Leads que viram negociação.">
          {(p) => <TextInput {...p} inputMode="numeric" value={form.goal_deals} onChange={(e) => set("goal_deals", e.target.value.replace(/\D/g, "").slice(0, 7))} placeholder="Ex.: 10" />}
        </Field>
        <Field label="Vendas" error={err("goal_sales")}>
          {(p) => <TextInput {...p} inputMode="numeric" value={form.goal_sales} onChange={(e) => set("goal_sales", e.target.value.replace(/\D/g, "").slice(0, 7))} placeholder="Ex.: 3" />}
        </Field>
        <Field label="Valor contratado" error={err("goal_revenue")} hint="Implantação + único + mensalidade × fidelidade.">
          {(p) => <TextInput {...p} inputMode="numeric" value={form.goal_revenue} onChange={(e) => set("goal_revenue", maskCurrencyBRL(e.target.value))} placeholder="R$ 0,00" />}
        </Field>

        <SectionTitle hint="Quem preencher o formulário do site depois de entrar por este link cai nesta campanha (até 30 dias).">Link rastreável</SectionTitle>
        <Field label="Código (utm_campaign)" required error={err("slug")} hint="Letras minúsculas, números e hífen.">
          {(p) => (
            <TextInput
              {...p}
              maxLength={CAMPAIGN_LIMITS.slug}
              value={form.slug}
              onChange={(e) => {
                slugTouched.current = true;
                set("slug", e.target.value.toLowerCase().replace(/\s+/g, "-"));
              }}
              onBlur={() => form.slug && set("slug", slugify(form.slug))}
              placeholder="black-friday-2026"
            />
          )}
        </Field>
        <Field label="Página de destino" error={err("landing_path")}>
          {(p) => <Select {...p} options={CAMPAIGN_LANDINGS} value={form.landing_path} onChange={(e) => set("landing_path", e.target.value)} />}
        </Field>
        <Field label="Origem (utm_source)" error={err("utm_source")}>
          {(p) => <TextInput {...p} maxLength={CAMPAIGN_LIMITS.utm} value={form.utm_source} onChange={(e) => set("utm_source", e.target.value)} />}
        </Field>
        <Field label="Meio (utm_medium)" error={err("utm_medium")}>
          {(p) => <TextInput {...p} maxLength={CAMPAIGN_LIMITS.utm} value={form.utm_medium} onChange={(e) => set("utm_medium", e.target.value)} />}
        </Field>
        {preview && (
          <div className="rounded-lg bg-admin-drawer-card px-4 py-3 sm:col-span-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-admin-text-hint">Prévia do link</p>
            <p className="mt-1 break-all font-mono text-xs text-admin-text-label">{preview}</p>
          </div>
        )}
        {mode === "edit" && initial.slug && form.slug && slugify(form.slug) !== initial.slug && (
          <p className="rounded-lg bg-admin-qual-hot px-4 py-3 text-xs font-medium text-admin-qual-hot-text sm:col-span-2">
            O link antigo (código “{initial.slug}”) continua registrando leads nesta campanha.
          </p>
        )}
      </form>
    </Modal>
  );
}
