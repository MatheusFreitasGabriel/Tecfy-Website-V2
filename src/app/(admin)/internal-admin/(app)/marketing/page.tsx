import { redirect } from "next/navigation";
import MarketingDashboard from "@/app/components/admin/marketing/MarketingDashboard";
import { getAdminBasePath } from "@/lib/adminPath";
import { getAdminSession } from "@/lib/admin/session";
import { getCachedMarketing } from "@/lib/admin/crm/cache";
import { brazilDayKey } from "@/lib/admin/crm/campaignMetrics";

/** Dashboard de marketing (seguidores, posts, resultados), a partir do que é registrado no Operacional. */
export default async function MarketingPage() {
  const basePath = getAdminBasePath() ?? "";
  const data = getCachedMarketing();
  data.catch(() => undefined);
  const session = await getAdminSession();
  if (!session) redirect(`${basePath}/login`);
  const { channels, posts, followers } = await data;
  // eslint-disable-next-line react-hooks/purity -- dia da renderização (semanas e análises pendentes)
  const today = brazilDayKey(Date.now());
  return (
    <div className="flex min-h-screen w-full flex-col p-8">
      <MarketingDashboard channels={channels} posts={posts} followers={followers} basePath={basePath} today={today} />
    </div>
  );
}
