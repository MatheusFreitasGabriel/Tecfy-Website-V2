import "server-only";
import Anthropic from "@anthropic-ai/sdk";

let client: Anthropic | null = null;

/** A chave só existe no servidor (ANTHROPIC_API_KEY, nunca NEXT_PUBLIC). */
export const isAiConfigured = () => Boolean(process.env.ANTHROPIC_API_KEY);

/** Cliente criado na primeira chamada (o `next build` não precisa da chave). */
export function getAnthropic(): Anthropic {
  if (!client) client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 2 });
  return client;
}
