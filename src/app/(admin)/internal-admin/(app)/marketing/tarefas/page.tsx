import { redirect } from "next/navigation";
import MarketingTasksView from "@/app/components/admin/marketing/MarketingTasksView";
import { getAdminBasePath } from "@/lib/adminPath";
import { getAdminSession } from "@/lib/admin/session";
import { getCachedAdmins, getCachedMarketing } from "@/lib/admin/crm/cache";
import { brazilDayKey } from "@/lib/admin/crm/campaignMetrics";

/** Marketing → Tarefas do marketing: metas de frequência, Hoje, calendário de conteúdo e consistência. */
export default async function MarketingTasksPage() {
  const basePath = getAdminBasePath() ?? "";
  const data = Promise.all([getCachedMarketing(), getCachedAdmins()]);
  data.catch(() => undefined);
  const session = await getAdminSession();
  if (!session) redirect(`${basePath}/login`);
  const [{ channels, posts, dates }, admins] = await data;
  // eslint-disable-next-line react-hooks/purity -- dia da renderização (Hoje, metas e calendário)
  const today = brazilDayKey(Date.now());
  return (
    <div className="flex min-h-screen w-full flex-col p-8">
      <MarketingTasksView channels={channels} posts={posts} dates={dates} admins={admins} basePath={basePath} currentUid={session.uid} today={today} />
    </div>
  );
}
