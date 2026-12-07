import { redirect } from "next/navigation";
import AssistantSettings from "@/app/components/admin/assistant/AssistantSettings";
import { getAdminBasePath } from "@/lib/adminPath";
import { listMemories } from "@/lib/admin/ai/memories";
import { getAiSettings } from "@/lib/admin/ai/settings";
import { getUsage, serverLimits } from "@/lib/admin/ai/usage";
import { getAdminSession } from "@/lib/admin/session";

/** Configurações do assistente (comportamento, mensagens, limites, memórias e uso). Tudo por usuário. */
export default async function AssistenteConfiguracoesPage() {
  const basePath = getAdminBasePath() ?? "";
  const session = await getAdminSession();
  if (!session) redirect(`${basePath}/login`);
  const settings = await getAiSettings(session.uid);
  const [memories, usage] = await Promise.all([listMemories(session.uid).catch(() => []), getUsage(session.uid, settings).catch(() => null)]);
  return <AssistantSettings basePath={basePath} initialSettings={settings} serverLimits={serverLimits()} initialMemories={memories} usage={usage} />;
}
