"use client";

import { useState } from "react";
import Link from "next/link";
import { FaArrowUpRightFromSquare, FaCircleCheck, FaClipboardList, FaPlus, FaRegCircle, FaTrash } from "react-icons/fa6";
import { campaignExpenseCategories, campaignLinkKinds } from "@/lib/admin/crm/options";
import type { AdminUserOption, CampaignDetail, TaskRow } from "@/lib/admin/crm/types";
import { validateExpense, validateLink, type ExpenseForm, type LinkForm } from "@/lib/admin/crm/campaignValidation";
import type { FieldErrors } from "@/lib/admin/crm/validation";
import { maskCurrencyBRL } from "@/utils/masks";
import Button from "../form/Button";
import ConfirmDialog from "../form/ConfirmDialog";
import { Field, Select, TextInput, inputClass } from "../form/Field";
import TaskModal from "../deals/TaskModal";
import { useNow } from "../deals/dealVisuals";
import { taskDay, taskStatus, taskTime } from "../tasks/taskVisuals";
import { Card, InfoItem, SectionHeader } from "../shared/entityVisuals";
import { GoalProgress, money, moneyCents } from "./campaignVisuals";

interface CampaignPlanningProps {
  campaign: CampaignDetail;
  basePath: string;
  admins: AdminUserOption[];
  currentUid: string;
  today: string;
  /** PATCH na campanha; devolve true se deu certo (a página recarrega os dados). */
  patch: (body: Record<string, unknown>, success: string) => Promise<{ ok: boolean; fields?: FieldErrors }>;
  /** Recarrega a página (tarefa criada/concluída). */
  refresh: () => void;
  busy: boolean;
}

const dateBr = (d: string) => d.split("-").reverse().join("/");

/** Aba Planejamento: checklist (tarefas), orçamento e gastos, criativos/links e o briefing. */
export default function CampaignPlanning({ campaign, basePath, admins, currentUid, today, patch, refresh, busy }: CampaignPlanningProps) {
  const [taskModal, setTaskModal] = useState(false);
  const [confirmChecklist, setConfirmChecklist] = useState(false);
  const [toggling, setToggling] = useState<string | null>(null);
  const [taskError, setTaskError] = useState<string | null>(null);
  const [expense, setExpense] = useState<ExpenseForm>({ date: today, amount: "", category: "midia", description: "" });
  const [expenseErrors, setExpenseErrors] = useState<FieldErrors>({});
  const [link, setLink] = useState<LinkForm>({ kind: "criativo", label: "", url: "" });
  const [linkErrors, setLinkErrors] = useState<FieldErrors>({});
  const now = useNow();

  const tasks = campaign.tasks;
  const doneCount = tasks.filter((t) => t.done_at).length;
  const spent = campaign.metrics.spent;
  const expenses = [...campaign.expenses].sort((a, b) => b.date.localeCompare(a.date));

  const toggleTask = async (task: TaskRow) => {
    setToggling(task.id);
    setTaskError(null);
    try {
      const response = await fetch(`${basePath}/api/crm/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ done: !task.done_at }),
        credentials: "same-origin",
      });
      if (!response.ok) setTaskError(response.status === 404 ? "Esta tarefa não existe mais." : "Não foi possível atualizar a tarefa.");
      else refresh();
    } catch {
      setTaskError("Sem conexão com o servidor. Tente de novo.");
    } finally {
      setToggling(null);
    }
  };

  const addExpense = async () => {
    const parsed = validateExpense(expense);
    if (!parsed.ok) {
      setExpenseErrors(parsed.errors);
      return;
    }
    const result = await patch({ expense }, "Gasto lançado.");
    if (result.ok) {
      setExpense({ date: expense.date, amount: "", category: expense.category, description: "" });
      setExpenseErrors({});
    } else if (result.fields) setExpenseErrors(result.fields);
  };

  const addLink = async () => {
    const parsed = validateLink(link);
    if (!parsed.ok) {
      setLinkErrors(parsed.errors);
      return;
    }
    const result = await patch({ link }, "Link adicionado.");
    if (result.ok) {
      setLink({ kind: link.kind, label: "", url: "" });
      setLinkErrors({});
    } else if (result.fields) setLinkErrors(result.fields);
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
      <div className="flex min-w-0 flex-col gap-6">
        {/* Checklist */}
        <Card>
          <SectionHeader
            title="Checklist e cronograma"
            count={tasks.length}
            action={
              <div className="flex flex-wrap gap-2">
                {tasks.length === 0 && (
                  <Button variant="secondary" icon={FaClipboardList} onClick={() => setConfirmChecklist(true)} disabled={busy} className="h-9 px-4 text-[13px]">
                    Usar checklist padrão
                  </Button>
                )}
                <Button icon={FaPlus} onClick={() => setTaskModal(true)} className="h-9 px-4 text-[13px]">
                  Nova tarefa
                </Button>
              </div>
            }
          />
          {tasks.length > 0 && (
            <div className="mt-4">
              <GoalProgress label="Concluídas" value={doneCount} goal={tasks.length} />
            </div>
          )}
          {taskError && (
            <p role="alert" className="mt-3 text-sm font-medium text-admin-danger">
              {taskError}
            </p>
          )}
          {tasks.length === 0 ? (
            <p className="mt-4 text-sm text-admin-text-hint">
              Nenhuma tarefa ainda. O checklist padrão cria 7 passos (briefing, criativos, aprovação, configuração, lançamento, acompanhamento e relatório) com datas a partir do início da campanha.
            </p>
          ) : (
            <ul className="mt-4 flex flex-col divide-y divide-admin-table-divider">
              {tasks.map((t) => {
                const status = taskStatus(t, now);
                return (
                  <li key={t.id} className="flex items-center gap-3 py-3">
                    <button
                      type="button"
                      onClick={() => toggleTask(t)}
                      disabled={toggling === t.id}
                      aria-label={t.done_at ? `Reabrir: ${t.title}` : `Concluir: ${t.title}`}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-admin-text-hint hover:bg-admin-card hover:text-text-primary disabled:opacity-50"
                    >
                      {t.done_at ? <FaCircleCheck aria-hidden className="h-4 w-4 text-admin-success" /> : <FaRegCircle aria-hidden className="h-4 w-4" />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className={`truncate text-sm font-medium ${t.done_at ? "text-admin-text-hint line-through" : "text-text-primary"}`}>{t.title}</p>
                      <p className="mt-0.5 text-xs font-medium text-admin-text-description">
                        <span className={status === "overdue" ? "text-admin-danger" : status === "today" ? "text-admin-stage-amber" : ""}>
                          {taskDay(t.due_at)} · {taskTime(t.due_at)}
                          {status === "overdue" && " · atrasada"}
                          {status === "today" && " · hoje"}
                        </span>
                        {t.assignee_name && ` · ${t.assignee_name}`}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {tasks.length > 0 && (
            <Link href={`${basePath}/tarefas`} className="mt-3 inline-block text-xs font-semibold text-admin-accent hover:underline">
              Editar ou reagendar na tela Tarefas →
            </Link>
          )}
        </Card>

        {/* Orçamento e gastos */}
        <Card>
          <SectionHeader title="Orçamento e gastos" count={campaign.expenses.length} />
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <InfoItem label="Orçamento planejado" value={campaign.budget ? money(campaign.budget) : "Não definido"} />
            <InfoItem label="Gasto lançado" value={money(spent)} />
            <InfoItem
              label={campaign.budget && spent > campaign.budget ? "Acima do orçamento" : "Disponível"}
              value={campaign.budget ? money(Math.abs(campaign.budget - spent)) : "—"}
            />
          </div>
          {campaign.budget ? (
            <div className="mt-4">
              <GoalProgress label="Uso do orçamento" value={spent} goal={campaign.budget} format={money} />
            </div>
          ) : null}

          <div className="mt-6 grid grid-cols-1 gap-3 rounded-lg bg-admin-drawer-card p-4 sm:grid-cols-[140px_140px_1fr]">
            <Field label="Data" error={expenseErrors.date}>
              {(p) => <input {...p} type="date" value={expense.date} onChange={(e) => setExpense((x) => ({ ...x, date: e.target.value }))} className={`${inputClass} h-11`} />}
            </Field>
            <Field label="Valor" error={expenseErrors.amount}>
              {(p) => <TextInput {...p} inputMode="numeric" value={expense.amount} onChange={(e) => setExpense((x) => ({ ...x, amount: maskCurrencyBRL(e.target.value) }))} placeholder="R$ 0,00" />}
            </Field>
            <Field label="Categoria" error={expenseErrors.category}>
              {(p) => <Select {...p} options={campaignExpenseCategories.options} value={expense.category} onChange={(e) => setExpense((x) => ({ ...x, category: e.target.value }))} />}
            </Field>
            <Field label="Descrição" error={expenseErrors.description} className="sm:col-span-2">
              {(p) => <TextInput {...p} maxLength={120} value={expense.description} onChange={(e) => setExpense((x) => ({ ...x, description: e.target.value }))} placeholder="Ex.: Recarga Meta Ads – semana 1" />}
            </Field>
            <div className="flex items-end">
              <Button icon={FaPlus} onClick={addExpense} disabled={busy} block>
                Lançar gasto
              </Button>
            </div>
          </div>

          {expenses.length > 0 && (
            <ul className="mt-4 flex flex-col divide-y divide-admin-table-divider">
              {expenses.map((e) => (
                <li key={e.id} className="flex items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-text-primary">{e.description || campaignExpenseCategories.label(e.category)}</p>
                    <p className="mt-0.5 text-xs font-medium text-admin-text-description">
                      {dateBr(e.date)} · {campaignExpenseCategories.label(e.category)}
                      {e.created_by_name && ` · ${e.created_by_name}`}
                    </p>
                  </div>
                  <span className="text-sm font-semibold text-text-primary">{moneyCents(e.amount)}</span>
                  <button
                    type="button"
                    onClick={() => patch({ remove_expense: e.id }, "Gasto removido.")}
                    disabled={busy}
                    aria-label={`Remover gasto de ${moneyCents(e.amount)}`}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-admin-text-hint hover:bg-admin-card hover:text-admin-danger disabled:opacity-50"
                  >
                    <FaTrash aria-hidden className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <aside className="flex flex-col gap-6">
        {/* Briefing */}
        <Card>
          <SectionHeader title="Briefing" />
          <dl className="mt-4 flex flex-col gap-4">
            <InfoItem label="Público-alvo" value={campaign.audience ? <span className="whitespace-pre-line">{campaign.audience}</span> : null} />
            <InfoItem label="Descrição / oferta" value={campaign.description ? <span className="whitespace-pre-line">{campaign.description}</span> : null} />
            <InfoItem label="Produtos em foco" value={campaign.product_names.length ? campaign.product_names.map((p) => p.name).join(", ") : null} />
          </dl>
        </Card>

        {/* Criativos e links */}
        <Card>
          <SectionHeader title="Criativos e links" count={campaign.links.length} />
          {campaign.links.length === 0 ? (
            <p className="mt-3 text-sm text-admin-text-hint">Guarde aqui os links das artes, vídeos, anúncios no ar, briefing e relatórios (Drive, Canva, Meta…).</p>
          ) : (
            <ul className="mt-4 flex flex-col divide-y divide-admin-table-divider">
              {campaign.links.map((l) => (
                <li key={l.id} className="flex items-center gap-2 py-2.5">
                  <a href={l.url} target="_blank" rel="noopener noreferrer" className="group flex min-w-0 flex-1 flex-col">
                    <span className="flex items-center gap-1.5 truncate text-sm font-medium text-text-primary group-hover:underline">
                      <span className="truncate">{l.label}</span>
                      <FaArrowUpRightFromSquare aria-hidden className="h-2.5 w-2.5 shrink-0 text-admin-text-hint" />
                    </span>
                    <span className="text-xs font-medium text-admin-text-description">{campaignLinkKinds.label(l.kind)}</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => patch({ remove_link: l.id }, "Link removido.")}
                    disabled={busy}
                    aria-label={`Remover ${l.label}`}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-admin-text-hint hover:bg-admin-card hover:text-admin-danger disabled:opacity-50"
                  >
                    <FaTrash aria-hidden className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex flex-col gap-3 rounded-lg bg-admin-drawer-card p-4">
            <div className="grid grid-cols-[130px_1fr] gap-3">
              <Field label="Tipo" error={linkErrors.kind}>
                {(p) => <Select {...p} options={campaignLinkKinds.options} value={link.kind} onChange={(e) => setLink((x) => ({ ...x, kind: e.target.value }))} />}
              </Field>
              <Field label="Nome" error={linkErrors.label}>
                {(p) => <TextInput {...p} maxLength={80} value={link.label} onChange={(e) => setLink((x) => ({ ...x, label: e.target.value }))} placeholder="Vídeo 15s – versão A" />}
              </Field>
            </div>
            <Field label="Link" error={linkErrors.url}>
              {(p) => <TextInput {...p} type="url" value={link.url} onChange={(e) => setLink((x) => ({ ...x, url: e.target.value }))} placeholder="https://..." />}
            </Field>
            <Button variant="secondary" icon={FaPlus} onClick={addLink} disabled={busy}>
              Adicionar link
            </Button>
          </div>
        </Card>
      </aside>

      {taskModal && (
        <TaskModal
          basePath={basePath}
          deal={null}
          parent={{ type: "campaign", id: campaign.id, label: campaign.name }}
          admins={admins}
          currentUid={currentUid}
          onClose={() => setTaskModal(false)}
          onCreated={() => {
            setTaskModal(false);
            refresh();
          }}
        />
      )}

      {confirmChecklist && (
        <ConfirmDialog
          title="Usar checklist padrão"
          confirmLabel="Criar tarefas"
          busy={busy}
          onCancel={() => setConfirmChecklist(false)}
          onConfirm={async () => {
            await patch({ checklist: { assignee_uid: admins.some((a) => a.uid === currentUid) ? currentUid : (campaign.owner_uid ?? admins[0]?.uid ?? "") } }, "Checklist criado. As tarefas também aparecem na tela Tarefas.");
            setConfirmChecklist(false);
          }}
          message={
            <>
              Cria 7 tarefas ligadas a esta campanha, com datas a partir do início{campaign.start_date ? ` (${dateBr(campaign.start_date)})` : " (sem data de início: a partir de hoje)"}, para você. Dá para editar,
              reagendar ou passar para outra pessoa na tela Tarefas.
            </>
          }
        />
      )}
    </div>
  );
}
