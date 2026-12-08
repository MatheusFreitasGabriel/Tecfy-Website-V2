/**
 * Rastreio de campanha no site (navegador). Quem chega por um link com `utm_*` (gerado na tela
 * Marketing → Campanhas) tem as UTMs guardadas por 30 dias; o formulário de contato envia junto e o
 * servidor liga o lead à campanha pelo `utm_campaign`. Só guarda os parâmetros do link, nenhum dado
 * pessoal. Última campanha vence (last touch).
 */

export const UTM_STORAGE_KEY = "tecfy_utm";
const TTL_MS = 30 * 86_400_000;
const KEYS = ["source", "medium", "campaign", "content", "term"] as const;

export type SiteUtm = Record<(typeof KEYS)[number], string | null>;

/** Lê as UTMs da URL atual e guarda (se houver `utm_campaign` ou `utm_source`). */
export function captureUtm(search: string): void {
  try {
    const params = new URLSearchParams(search);
    const utm = Object.fromEntries(KEYS.map((k) => [k, params.get(`utm_${k}`)?.trim().slice(0, 100) || null])) as SiteUtm;
    if (!utm.campaign && !utm.source) return;
    window.localStorage.setItem(UTM_STORAGE_KEY, JSON.stringify({ ...utm, at: Date.now() }));
  } catch {
    // Armazenamento bloqueado (modo privado, política do navegador): segue sem rastreio.
  }
}

/** UTMs guardadas há menos de 30 dias, ou null. */
export function readUtm(): SiteUtm | null {
  try {
    const raw = window.localStorage.getItem(UTM_STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<SiteUtm> & { at?: number };
    if (typeof data.at !== "number" || Date.now() - data.at > TTL_MS) {
      window.localStorage.removeItem(UTM_STORAGE_KEY);
      return null;
    }
    return Object.fromEntries(KEYS.map((k) => [k, typeof data[k] === "string" ? data[k] : null])) as SiteUtm;
  } catch {
    return null;
  }
}
