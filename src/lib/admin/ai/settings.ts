import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { DEFAULT_STRENGTH, isStrength, type Strength } from "./models";

/** Tudo do assistente fica por usuário: `ai_users/{uid}` (+ subcoleções conversations, usage, memories, actions). */
export const AI_USERS = "ai_users";

export const aiUserRef = (uid: string) => getAdminDb().collection(AI_USERS).doc(uid);

export interface AiSettings {
  default_strength: Strength;
  /** Limite diário escolhido pelo usuário (R$). null = o teto do servidor. Nunca acima do teto. */
  daily_limit_brl: number | null;
  /** Limites semanal/mensal escolhidos pelo usuário (R$). null = o teto do servidor. */
  weekly_limit_brl: number | null;
  monthly_limit_brl: number | null;
  /** "Como você quer que a IA responda". Entra nas conversas NOVAS. */
  custom_instructions: string;
  /** Tom dos follow-ups (ex.: "informal, direto"). */
  message_tone: string;
  /** Assinatura das mensagens. */
  signature: string;
  /** Mostra o resumo do raciocínio ("Pensando…"). */
  show_thinking: boolean;
  /** Usa as memórias nas conversas novas. */
  use_memories: boolean;
}

export const SETTINGS_LIMITS = { custom_instructions: 1500, message_tone: 300, signature: 300 } as const;

export const DEFAULT_SETTINGS: AiSettings = {
  default_strength: DEFAULT_STRENGTH,
  daily_limit_brl: null,
  weekly_limit_brl: null,
  monthly_limit_brl: null,
  custom_instructions: "",
  message_tone: "",
  signature: "",
  show_thinking: false,
  use_memories: true,
};

const str = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

function toSettings(raw: Record<string, unknown> | undefined): AiSettings {
  const s = (raw ?? {}) as Record<string, unknown>;
  const money = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
  return {
    default_strength: isStrength(s.default_strength) ? s.default_strength : DEFAULT_SETTINGS.default_strength,
    daily_limit_brl: money(s.daily_limit_brl),
    weekly_limit_brl: money(s.weekly_limit_brl),
    monthly_limit_brl: money(s.monthly_limit_brl),
    custom_instructions: str(s.custom_instructions, SETTINGS_LIMITS.custom_instructions),
    message_tone: str(s.message_tone, SETTINGS_LIMITS.message_tone),
    signature: str(s.signature, SETTINGS_LIMITS.signature),
    show_thinking: typeof s.show_thinking === "boolean" ? s.show_thinking : DEFAULT_SETTINGS.show_thinking,
    use_memories: typeof s.use_memories === "boolean" ? s.use_memories : DEFAULT_SETTINGS.use_memories,
  };
}

export async function getAiSettings(uid: string): Promise<AiSettings> {
  const snap = await aiUserRef(uid).get();
  return toSettings(snap.get("settings") as Record<string, unknown> | undefined);
}

/**
 * Valida um PATCH das configurações. Só campos conhecidos; o limite diário é validado contra o teto
 * do servidor na rota (aqui só formato). Retorna null se algo estiver inválido.
 */
export function parseSettingsPatch(body: Record<string, unknown>): Partial<AiSettings> | null {
  const patch: Partial<AiSettings> = {};
  for (const [key, value] of Object.entries(body)) {
    switch (key) {
      case "default_strength":
        if (!isStrength(value)) return null;
        patch.default_strength = value;
        break;
      case "daily_limit_brl":
      case "weekly_limit_brl":
      case "monthly_limit_brl":
        if (value === null) patch[key] = null;
        else if (typeof value === "number" && Number.isFinite(value) && value >= 0.1 && value <= 100_000) patch[key] = Math.round(value * 100) / 100;
        else return null;
        break;
      case "custom_instructions":
      case "message_tone":
      case "signature":
        if (typeof value !== "string" || value.length > SETTINGS_LIMITS[key]) return null;
        patch[key] = value.trim();
        break;
      case "show_thinking":
      case "use_memories":
        if (typeof value !== "boolean") return null;
        patch[key] = value;
        break;
      default:
        return null;
    }
  }
  return patch;
}

export async function updateAiSettings(uid: string, patch: Partial<AiSettings>): Promise<AiSettings> {
  const current = await getAiSettings(uid);
  const next = { ...current, ...patch };
  await aiUserRef(uid).set({ settings: next, updated_at: FieldValue.serverTimestamp() }, { merge: true });
  return next;
}
