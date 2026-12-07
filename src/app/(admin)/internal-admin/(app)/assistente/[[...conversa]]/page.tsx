import { notFound, redirect } from "next/navigation";
import AssistantShell from "@/app/components/admin/assistant/AssistantShell";
import { getAdminBasePath } from "@/lib/adminPath";
import { isAiConfigured } from "@/lib/admin/ai/client";
import { getConversationView, listConversations } from "@/lib/admin/ai/conversations";
import { getAiSettings } from "@/lib/admin/ai/settings";
import { getUsage } from "@/lib/admin/ai/usage";
import { getAdminProfile, getAdminSession } from "@/lib/admin/session";

/**
 * Assistente de IA. `/assistente` = conversa nova; `/assistente/{id}` = conversa salva.
 * Conversas, memórias e gasto são por usuário (ai_users/{uid}); a troca de conversa é feita na tela,
 * sem recarregar a página.
 */
export default async function AssistentePage({
  params,
  searchParams,
}: {
  params: Promise<{ conversa?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const basePath = getAdminBasePath() ?? "";
  const session = await getAdminSession();
  if (!session) redirect(`${basePath}/login`);

  const [{ conversa }, query] = await Promise.all([params, searchParams]);
  // "Perguntar à IA" (lead/negociação): pergunta pronta na caixa de mensagem, sem enviar.
  const initialText = typeof query.pergunta === "string" ? query.pergunta.slice(0, 2000) : undefined;
  if (conversa && (conversa.length > 1 || !/^[A-Za-z0-9_-]{1,128}$/.test(conversa[0]))) notFound();
  const id = conversa?.[0] ?? null;

  const settings = await getAiSettings(session.uid);
  const [profile, conversations, current, usage] = await Promise.all([
    getAdminProfile(session),
    listConversations(session.uid),
    id ? getConversationView(session.uid, id) : Promise.resolve(null),
    getUsage(session.uid, settings).catch(() => null),
  ]);
  if (id && !current) notFound();

  const firstName = profile.name?.trim().split(/\s+/)[0] ?? null;

  return (
    <AssistantShell
      basePath={basePath}
      firstName={firstName}
      configured={isAiConfigured()}
      defaultStrength={settings.default_strength}
      initialConversations={conversations}
      initialConversation={current}
      initialUsage={usage}
      initialText={initialText}
    />
  );
}
