export interface LeadRequest {
  lead_name: string;
  lead_email: string;
  lead_phone: string;
  interest_plan: string;
  turnstile_token: string;
  /** UTMs do link de campanha com que o visitante chegou (Marketing → Campanhas). */
  utm?: { source: string | null; medium: string | null; campaign: string | null; content: string | null; term: string | null } | null;
}

export interface ApiResponse<T> {
  data: T;
  message: string;
  status: number;
}

export type LeadInsertResponseData = Record<string, unknown>;