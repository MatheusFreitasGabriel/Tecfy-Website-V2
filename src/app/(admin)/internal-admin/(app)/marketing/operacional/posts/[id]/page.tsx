import { notFound, redirect } from "next/navigation";
import PostDetailView from "@/app/components/admin/marketing/PostDetailView";
import { getAdminBasePath } from "@/lib/adminPath";
import { getAdminSession } from "@/lib/admin/session";
import { getCachedAdmins, getCachedCampaigns, getCachedMarketing } from "@/lib/admin/crm/cache";
import { brazilDayKey } from "@/lib/admin/crm/campaignMetrics";
import { listNotes } from "@/lib/admin/crm/notes";
import { getPost } from "@/lib/admin/marketing/posts";
import { MKT_POSTS_COLLECTION } from "@/lib/admin/marketing/types";

/** Página do post: conteúdo, análises e histórico (o post completo é lido direto, fora do cache). */
export default async function PostPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ aba?: string }> }) {
  const basePath = getAdminBasePath() ?? "";
  const [{ id }, { aba }] = await Promise.all([params, searchParams]);
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) notFound();
  const data = Promise.all([getPost(id), listNotes(MKT_POSTS_COLLECTION, id), getCachedMarketing(), getCachedCampaigns(), getCachedAdmins()]);
  data.catch(() => undefined);
  const session = await getAdminSession();
  if (!session) redirect(`${basePath}/login`);
  const [post, notes, { channels, posts }, campaigns, admins] = await data;
  if (!post) notFound();
  const channel = channels.find((c) => c.id === post.channel_id);
  if (!channel) notFound();
  const campaign = post.campaign_id ? campaigns.find((c) => c.id === post.campaign_id) : null;
  const pillars = [...new Set(posts.filter((p) => p.channel_id === channel.id).flatMap((p) => (p.pillar ? [p.pillar] : [])))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  // eslint-disable-next-line react-hooks/purity -- dia da renderização (situação da coleta de análises)
  const today = brazilDayKey(Date.now());
  return (
    <div className="flex min-h-screen w-full flex-col p-8">
      <PostDetailView
        post={post}
        channel={channel}
        channels={channels}
        campaign={campaign ? { id: campaign.id, name: campaign.name } : null}
        notes={notes}
        admins={admins}
        pillars={pillars}
        basePath={basePath}
        today={today}
        initialTab={aba ?? null}
      />
    </div>
  );
}
