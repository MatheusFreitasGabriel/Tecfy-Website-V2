import { notFound, redirect } from "next/navigation";
import CampaignDetailView from "@/app/components/admin/campaigns/CampaignDetailView";
import { getAdminBasePath } from "@/lib/adminPath";
import { getAdminSession } from "@/lib/admin/session";
import { getCachedAdmins, getCachedProductOptions } from "@/lib/admin/crm/cache";
import { loadCampaignDetail } from "@/lib/admin/crm/campaignViews";
import { brazilDayKey } from "@/lib/admin/crm/campaignMetrics";

/** Página da campanha: resultados, planejamento, leads e histórico. */
export default async function CampaignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ aba?: string }> }) {
  const basePath = getAdminBasePath() ?? "";
  const [{ id }, { aba }] = await Promise.all([params, searchParams]);
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) notFound();
  const data = Promise.all([loadCampaignDetail(id), getCachedAdmins(), getCachedProductOptions()]);
  data.catch(() => undefined);
  const session = await getAdminSession();
  if (!session) redirect(`${basePath}/login`);

  const [campaign, admins, products] = await data;
  if (!campaign) notFound();
  // eslint-disable-next-line react-hooks/purity -- dia da renderização (situação da campanha pelas datas)
  const today = brazilDayKey(Date.now());

  return (
    <div className="flex min-h-screen w-full flex-col p-8">
      <CampaignDetailView
        campaign={campaign}
        admins={admins}
        products={products.map((p) => ({ id: p.id, name: p.name }))}
        basePath={basePath}
        currentUid={session.uid}
        today={today}
        initialTab={aba ?? null}
      />
    </div>
  );
}
