import { notFound, redirect } from "next/navigation";
import ChannelView from "@/app/components/admin/marketing/ChannelView";
import { getAdminBasePath } from "@/lib/adminPath";
import { getAdminSession } from "@/lib/admin/session";
import { getCachedAdmins, getCachedCampaigns, getCachedMarketing } from "@/lib/admin/crm/cache";
import { brazilDayKey } from "@/lib/admin/crm/campaignMetrics";

/** Pasta do canal: posts, ideias e produção, seguidores e análise. */
export default async function ChannelPage({ params, searchParams }: { params: Promise<{ canal: string }>; searchParams: Promise<{ aba?: string }> }) {
  const basePath = getAdminBasePath() ?? "";
  const [{ canal }, { aba }] = await Promise.all([params, searchParams]);
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(canal)) notFound();
  const data = Promise.all([getCachedMarketing(), getCachedCampaigns(), getCachedAdmins()]);
  data.catch(() => undefined);
  const session = await getAdminSession();
  if (!session) redirect(`${basePath}/login`);
  const [{ channels, posts, followers }, campaigns, admins] = await data;
  const channel = channels.find((c) => c.id === canal);
  if (!channel) notFound();
  // eslint-disable-next-line react-hooks/purity -- dia da renderização (semanas e análises pendentes)
  const today = brazilDayKey(Date.now());
  return (
    <div className="flex min-h-screen w-full flex-col p-8">
      <ChannelView
        channel={channel}
        posts={posts.filter((p) => p.channel_id === canal)}
        followers={followers.filter((f) => f.channel_id === canal)}
        campaignNames={Object.fromEntries(campaigns.map((c) => [c.id, c.name]))}
        admins={admins}
        basePath={basePath}
        currentUid={session.uid}
        today={today}
        initialTab={aba ?? null}
      />
    </div>
  );
}
