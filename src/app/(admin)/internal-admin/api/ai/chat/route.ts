import { MAX_USER_MESSAGE, type StreamEvent } from "@/lib/admin/ai/chatTypes";
import { isAiConfigured } from "@/lib/admin/ai/client";
import { ConversationBusyError, ConversationNotFoundError, runChat } from "@/lib/admin/ai/loop";
import { isStrength } from "@/lib/admin/ai/models";
import { actorOf, crmResponses, isDocId } from "@/lib/admin/crm/routeHelpers";
import { aiUserKey, hitKey } from "@/lib/admin/rateLimit";
import { readGuardedJson } from "@/lib/admin/requestContext";
import { getAdminSession } from "@/lib/admin/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Respostas com várias consultas podem levar mais de um minuto. */
export const maxDuration = 300;

/** Anti-abuso por usuário (o controle de custo de verdade é o limite diário em R$). */
const AI_BURST = { max: 30, windowMs: 10 * 60_000 };

/**
 * Envia uma mensagem ao assistente: `{ conversation_id: string | null, text, strength, replace_from? }`.
 * Resposta em NDJSON (uma linha JSON por evento — ver `StreamEvent`). O histórico fica no servidor:
 * o cliente manda só a mensagem nova. Fechar a conexão (botão Parar) interrompe a resposta.
 * Ordem: gate/origem/JSON → validação → sessão → rate limit → IA.
 */
export async function POST(request: Request) {
  const body = await readGuardedJson(request, 40 * 1024);
  if (body instanceof Response) return body;
  const { conversation_id: conversationId, text, strength, replace_from: replaceFrom } = body;
  // Editar/regenerar: id (seq) de uma mensagem do usuário desta conversa.
  if (replaceFrom !== undefined && replaceFrom !== null && (typeof replaceFrom !== "string" || !/^\d{6}$/.test(replaceFrom) || conversationId === null)) return crmResponses.invalid();
  if (conversationId !== null && !isDocId(conversationId)) return crmResponses.invalid();
  if (typeof text !== "string" || !text.trim() || text.length > MAX_USER_MESSAGE) return crmResponses.invalid();
  if (!isStrength(strength)) return crmResponses.invalid();

  const session = await getAdminSession();
  if (!session) return crmResponses.unauthorized();
  if (!isAiConfigured()) return Response.json({ error: "not_configured" }, { status: 503 });
  if (!(await hitKey(aiUserKey(session.uid), AI_BURST))) return Response.json({ error: "rate_limited" }, { status: 429 });
  const actor = await actorOf(session);

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const emit = (event: StreamEvent) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          open = false; // o navegador fechou a conexão
        }
      };
      try {
        await runChat({ uid: session.uid, userName: actor.name, conversationId, text: text.trim(), strength, replaceFrom: typeof replaceFrom === "string" ? replaceFrom : null, signal: request.signal, emit });
      } catch (error) {
        if (error instanceof ConversationNotFoundError) emit({ t: "error", code: "internal", message: "Conversa não encontrada." });
        else if (error instanceof ConversationBusyError) emit({ t: "error", code: "busy", message: "Esta conversa ainda está respondendo em outra aba. Aguarde e tente de novo." });
        else {
          console.error("ai chat error", error instanceof Error ? error.message : "unknown");
          emit({ t: "error", code: "internal", message: "Algo deu errado. Tente de novo." });
        }
        emit({ t: "done", message: null });
      } finally {
        open = false;
        try {
          controller.close();
        } catch {
          // já fechado
        }
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
}
