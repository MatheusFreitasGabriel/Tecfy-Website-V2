"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FaPlus } from "react-icons/fa6";
import { campaignStatus, emptyCampaignForm, type CampaignForm } from "@/lib/admin/crm/campaignValidation";
import { sumMetrics } from "@/lib/admin/crm/campaignMetrics";
import { campaignChannels, campaignStatuses, type CampaignStatus, type Option } from "@/lib/admin/crm/options";
import type { AdminUserOption, CampaignRow } from "@/lib/admin/crm/types";
import type { FieldErrors } from "@/lib/admin/crm/validation";
import Button from "../form/Button";
import FilterTabs from "../shared/FilterTabs";
import { FilterSelect, ReloadButton, SearchInput, matchesSearch } from "../shared/ListControls";
import { OpenLink } from "../shared/entityVisuals";
import CampaignFormModal from "./CampaignFormModal";
import CampaignsTimeline from "./CampaignsTimeline";
import { CampaignStatusBadge, ChannelLabel, Kpi, campaignErrorMessage, colorVar, integer, money, moneyCents, percent, periodLabel } from "./campaignVisuals";

interface CampaignsViewProps {
  campaigns: CampaignRow[];
  unlinked: { total: number; last30: number };
  truncated: boolean;
  admins: AdminUserOption[];
  products: { id: string; name: string }[];
  basePath: string;
  currentUid: string;
  /** "AAAA-MM-DD" de hoje (Brasília), calculado no servidor (mesma situação no servidor e no navegador). */
  today: string;
}

type Sort = "recent" | "start" | "leads" | "cpl" | "roi";
const sortOptions: Option<Sort>[] = [
  { value: "recent", label: "Mais recentes primeiro" },
  { value: "start", label: "Data de início" },
  { value: "leads", label: "Mais leads" },
  { value: "cpl", label: "Menor custo por lead" },
  { value: "roi", label: "Maior retorno (ROI)" },
];
const statusFilterOptions: Option[] = [...campaignStatuses.options, { value: "arquivada", label: "Arquivadas" }];
const STATUS_ORDER: Record<CampaignStatus, number> = { ativa: 0, agendada: 1, pausada: 2, planejamento: 3, encerrada: 4, cancelada: 5 };

const roiText = (roi: number | null) => (roi === null ? "—" : `${roi >= 0 ? "+" : ""}${percent.format(roi)}`);

/** Campanhas: indicadores, lista com filtros (ou linha do tempo do mês) e cadastro. */
export default function CampaignsView({ campaigns, unlinked, truncated, admins, products, basePath, currentUid, today }: CampaignsViewProps) {
  const router = useRouter();
  const [view, setView] = useState<"lista" | "calendario">("lista");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [channel, setChannel] = useState("");
  const [sort, setSort] = useState<Sort>("recent");
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [serverFields, setServerFields] = useState<FieldErrors>({});
  const [reloading, startReload] = useTransition();

  const withStatus = useMemo(() => campaigns.map((c) => ({ ...c, status: campaignStatus(c, today) })), [campaigns, today]);
  const live = withStatus.filter((c) => !c.archived);

  const filtered = useMemo(() => {
    const list = withStatus.filter((c) => {
      if (status === "arquivada") {
        if (!c.archived) return false;
      } else if (c.archived) return false;
      else if (status && c.status !== status) return false;
      if (channel && c.channel !== channel) return false;
      return matchesSearch(query, c.name, c.slug, c.audience, c.owner_name, campaignChannels.label(c.channel));
    });
    const byRecent = (a: CampaignRow, b: CampaignRow) => (b.created_at ?? "").localeCompare(a.created_at ?? "");
    if (sort === "start") return list.sort((a, b) => (b.start_date ?? "").localeCompare(a.start_date ?? "") || byRecent(a, b));
    if (sort === "leads") return list.sort((a, b) => b.metrics.leads - a.metrics.leads || byRecent(a, b));
    if (sort === "cpl") return list.sort((a, b) => (a.metrics.cpl ?? Infinity) - (b.metrics.cpl ?? Infinity) || byRecent(a, b));
    if (sort === "roi") return list.sort((a, b) => (b.metrics.roi ?? -Infinity) - (a.metrics.roi ?? -Infinity) || byRecent(a, b));
    return list.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || byRecent(a, b));
  }, [withStatus, status, channel, query, sort]);

  const totals = sumMetrics(live.map((c) => c.metrics));
  const since = useMemo(() => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 29);
    return d.toISOString().slice(0, 10);
  }, [today]);
  const leads30 = live.reduce((sum, c) => sum + Object.entries(c.metrics.by_day).reduce((s, [day, n]) => (day >= since ? s + n : s), 0), 0);
  const counts = { ativa: live.filter((c) => c.status === "ativa").length, planned: live.filter((c) => c.status === "planejamento" || c.status === "agendada").length };

  const create = async (form: CampaignForm) => {
    setSaving(true);
    setServerError(null);
    setServerFields({});
    try {
      const response = await fetch(`${basePath}/api/crm/campaigns`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request_id: crypto.randomUUID(), campaign: form }),
        credentials: "same-origin",
      });
      if (!response.ok) {
        const message = await campaignErrorMessage(response);
        setServerError(message.text);
        setServerFields(message.fields ?? {});
        return;
      }
      const { id } = (await response.json()) as { id: string };
      router.push(`${basePath}/marketing/campanhas/${id}`);
    } catch {
      setServerError("Sem conexão com o servidor. Tente de novo.");
    } finally {
      setSaving(false);
    }
  };

  const href = (id: string) => `${basePath}/marketing/campanhas/${id}`;

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
        <div className="flex min-w-0 flex-col gap-2.5">
          <p className="text-[13px] font-medium uppercase tracking-[0.06em] text-secondary">Marketing</p>
          <div className="flex items-center gap-4">
            <h1 className="text-[32px] font-semibold leading-[38px] text-text-primary">Campanhas</h1>
            <span className="flex h-7 min-w-[38px] items-center justify-center rounded-lg bg-admin-badge px-2.5 text-sm font-semibold text-admin-badge-text">{integer.format(live.length)}</span>
          </div>
          <p className="text-sm font-medium leading-5 text-admin-text-description">Planeje cada campanha, divulgue o link rastreável e veja quantos leads e vendas ela trouxe.</p>
        </div>
        <Button
          icon={FaPlus}
          onClick={() => {
            setServerError(null);
            setServerFields({});
            setCreating(true);
          }}
        >
          Nova campanha
        </Button>
      </header>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi label="Ativas agora" value={integer.format(counts.ativa)} hint={`${integer.format(counts.planned)} em planejamento ou agendadas`} />
        <Kpi label="Leads (30 dias)" value={integer.format(leads30)} hint={`${integer.format(totals.leads)} no total das campanhas`} tip="Leads ligados a uma campanha nos últimos 30 dias." />
        <Kpi label="Gasto" value={money(totals.spent)} hint={totals.cpl === null ? "Sem custo por lead ainda" : `${moneyCents(totals.cpl)} por lead`} tip="Soma dos gastos lançados nas campanhas (não arquivadas)." />
        <Kpi
          label="Valor contratado"
          value={money(totals.contracted)}
          hint={`${integer.format(totals.sales)} vendas · ROI ${roiText(totals.roi)}`}
          tip="Vendas de leads das campanhas: implantação + pagamento único + mensalidade × fidelidade. ROI = (valor contratado − gasto) ÷ gasto."
        />
        <Kpi
          label="Leads sem campanha"
          value={integer.format(unlinked.last30)}
          hint={`nos últimos 30 dias · ${integer.format(unlinked.total)} no total`}
          tip="Chegaram sem link de campanha nem campanha escolhida no cadastro. Use o link rastreável nas divulgações."
        />
      </div>

      <section aria-label="Campanhas" className="flex flex-col gap-6">
        <div className="flex flex-col gap-[18px]">
          <div className="flex flex-col gap-3 lg:flex-row">
            <SearchInput value={query} onChange={setQuery} placeholder="Buscar por nome, código do link, público ou responsável" />
            <div className="flex gap-3">
              <FilterTabs
                label="Visualização"
                value={view}
                onChange={setView}
                options={[
                  { value: "lista", label: "Lista" },
                  { value: "calendario", label: "Calendário" },
                ]}
              />
              <ReloadButton onClick={() => startReload(() => router.refresh())} reloading={reloading} />
            </div>
          </div>
          {view === "lista" && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 xl:gap-5">
              <FilterSelect label="Situação" value={status} options={statusFilterOptions} allLabel="Todas (menos arquivadas)" onChange={setStatus} />
              <FilterSelect label="Canal" value={channel} options={campaignChannels.options} allLabel="Todos os canais" onChange={setChannel} />
              <FilterSelect label="Ordenar por" value={sort} options={sortOptions} onChange={(v) => setSort(v as Sort)} />
            </div>
          )}
        </div>

        {truncated && (
          <p role="status" className="rounded-lg bg-admin-qual-hot px-4 py-3 text-sm font-medium text-admin-qual-hot-text">
            Os números consideram só os leads mais recentes carregados no painel.
          </p>
        )}

        {view === "calendario" ? (
          <CampaignsTimeline campaigns={withStatus.filter((c) => !c.archived)} basePath={basePath} today={today} />
        ) : (
          <div className="overflow-hidden rounded-xl bg-admin-table outline outline-1 -outline-offset-1 outline-admin-table-border">
            {campaigns.length === 0 ? (
              <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
                <p className="text-base font-semibold text-text-primary">Nenhuma campanha ainda</p>
                <p className="max-w-[520px] text-sm text-admin-text-description">
                  Crie a primeira campanha: ela ganha um link rastreável, e todo lead que chegar por ele (ou que você escolher no cadastro) aparece aqui com o custo e o retorno.
                </p>
                <Button icon={FaPlus} onClick={() => setCreating(true)}>
                  Nova campanha
                </Button>
              </div>
            ) : filtered.length === 0 ? (
              <div className="flex flex-col items-center gap-4 px-6 py-16 text-center">
                <p className="text-sm text-admin-text-description">Nenhuma campanha encontrada com essa busca e filtros.</p>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setQuery("");
                    setStatus("");
                    setChannel("");
                  }}
                >
                  Limpar busca e filtros
                </Button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1080px] border-collapse">
                  <thead className="bg-admin-table-head">
                    <tr className="text-left text-xs font-medium leading-[18px] text-admin-table-head-text">
                      <th scope="col" className="px-3 py-[13px] pl-6 font-medium">Campanha</th>
                      <th scope="col" className="w-[130px] px-3 py-[13px] font-medium">Situação</th>
                      <th scope="col" className="px-3 py-[13px] font-medium">Período</th>
                      <th scope="col" className="px-3 py-[13px] text-right font-medium">Leads</th>
                      <th scope="col" className="px-3 py-[13px] text-right font-medium">Vendas</th>
                      <th scope="col" className="px-3 py-[13px] text-right font-medium">Gasto</th>
                      <th scope="col" className="px-3 py-[13px] text-right font-medium">Custo/lead</th>
                      <th scope="col" className="px-3 py-[13px] text-right font-medium">ROI</th>
                      <th scope="col" className="w-[88px] px-3 py-[13px] pr-6 text-center font-medium">Abrir</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((c, i) => (
                      <tr
                        key={c.id}
                        onClick={(e) => {
                          if ((e.target as HTMLElement).closest("a, button")) return;
                          router.push(href(c.id));
                        }}
                        className={`h-[64px] cursor-pointer border-b border-admin-table-divider transition-colors last:border-0 hover:bg-admin-card ${i % 2 ? "bg-admin-table-alt" : "bg-admin-table"}`}
                      >
                        <td className="max-w-[320px] px-3 pl-6">
                          <div className="flex items-center gap-3">
                            <span aria-hidden style={colorVar(c.color)} className="h-8 w-1 shrink-0 rounded-full bg-(--pc)" />
                            <div className="min-w-0">
                              <Link href={href(c.id)} className="block truncate text-sm font-semibold leading-5 text-text-primary hover:underline">
                                {c.name}
                              </Link>
                              <ChannelLabel channel={c.channel} className="mt-[3px] text-xs font-medium text-admin-table-subtext" />
                            </div>
                          </div>
                        </td>
                        <td className="px-3">
                          <CampaignStatusBadge status={c.status} archived={c.archived} />
                        </td>
                        <td className="px-3 text-[13px] font-medium text-admin-text-label">{periodLabel(c)}</td>
                        <td className="px-3 text-right text-[13px] font-semibold text-text-primary">
                          {integer.format(c.metrics.leads)}
                          {c.goals.leads ? <span className="font-medium text-admin-text-hint"> / {integer.format(c.goals.leads)}</span> : null}
                        </td>
                        <td className="px-3 text-right text-[13px] font-medium text-text-primary">{integer.format(c.metrics.sales)}</td>
                        <td className="px-3 text-right text-[13px] font-medium text-text-primary">{c.metrics.spent ? money(c.metrics.spent) : "—"}</td>
                        <td className="px-3 text-right text-[13px] font-medium text-text-primary">{c.metrics.cpl === null ? "—" : moneyCents(c.metrics.cpl)}</td>
                        <td className={`px-3 text-right text-[13px] font-semibold ${c.metrics.roi === null ? "text-admin-text-hint" : c.metrics.roi >= 0 ? "text-admin-success" : "text-admin-danger"}`}>{roiText(c.metrics.roi)}</td>
                        <td className="px-3 pr-6 text-center">
                          <OpenLink href={href(c.id)} label={`Abrir ${c.name}`} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {creating && (
        <CampaignFormModal
          mode="create"
          initial={emptyCampaignForm(admins.some((a) => a.uid === currentUid) ? currentUid : "")}
          admins={admins}
          products={products}
          busy={saving}
          serverError={serverError}
          serverFields={serverFields}
          onClose={() => setCreating(false)}
          onSubmit={create}
        />
      )}
    </div>
  );
}
