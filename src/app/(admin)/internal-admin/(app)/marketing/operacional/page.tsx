import { redirect } from "next/navigation";
import ChannelsView from "@/app/components/admin/marketing/ChannelsView";
import { getAdminBasePath } from "@/lib/adminPath";
import { getAdminSession } from "@/lib/admin/session";
import { getCachedMarketing } from "@/lib/admin/crm/cache";
import { brazilDayKey } from "@/lib/admin/crm/campaignMetrics";

/** Marketing → Operacional: os canais (pastas) e as análises pendentes. */
export default async function OperationalPage() {
  const basePath = getAdminBasePath() ?? "";
  const data = getCachedMarketing();
  data.catch(() => undefined);
  const session = await getAdminSession();
  if (!session) redirect(`${basePath}/login`);
  const { channels, posts, followers } = await data;
  // eslint-disable-next-line react-hooks/purity -- dia da renderização (análises pendentes)
  const today = brazilDayKey(Date.now());
  return (
    <div className="flex min-h-screen w-full flex-col p-8">
      <ChannelsView channels={channels} posts={posts} followers={followers} basePath={basePath} today={today} />
    </div>
  );
}
