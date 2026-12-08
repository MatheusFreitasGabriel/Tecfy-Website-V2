import { redirect } from "next/navigation";
import CampaignsView from "@/app/components/admin/campaigns/CampaignsView";
import { getAdminBasePath } from "@/lib/adminPath";
import { getAdminSession } from "@/lib/admin/session";
import { getCachedAdmins, getCachedProductOptions } from "@/lib/admin/crm/cache";
import { loadCampaignsList } from "@/lib/admin/crm/campaignViews";
import { brazilDayKey } from "@/lib/admin/crm/campaignMetrics";

/** Marketing → Campanhas: indicadores, lista/calendário e cadastro (dados dos caches do painel). */
export default async function CampaignsPage() {
  const basePath = getAdminBasePath() ?? "";
  // Dados carregam junto com a checagem de sessão; sem sessão, são descartados.
  const data = Promise.all([loadCampaignsList(), getCachedAdmins(), getCachedProductOptions()]);
  data.catch(() => undefined);
  const session = await getAdminSession();
  if (!session) redirect(`${basePath}/login`);

  const [list, admins, products] = await data;
  // eslint-disable-next-line react-hooks/purity -- dia da renderização (situação das campanhas pelas datas)
  const today = brazilDayKey(Date.now());

  return (
    <div className="flex min-h-screen w-full flex-col p-8">
      <CampaignsView
        campaigns={list.campaigns}
        unlinked={list.unlinked}
        truncated={list.truncated}
        admins={admins}
        products={products.map((p) => ({ id: p.id, name: p.name }))}
        basePath={basePath}
        currentUid={session.uid}
        today={today}
      />
    </div>
  );
}
