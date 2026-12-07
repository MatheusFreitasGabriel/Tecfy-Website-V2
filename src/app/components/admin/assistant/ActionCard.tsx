"use client";

import Link from "next/link";
import { useState } from "react";
import { FaCheck, FaCircleExclamation, FaCopy, FaTriangleExclamation, FaWhatsapp, FaXmark } from "react-icons/fa6";
import type { ActionView } from "@/lib/admin/ai/chatTypes";
import Button from "../form/Button";

const STATUS_TEXT: Record<ActionView["status"], string> = {
  pending: "Aguardando sua confirmação",
  ready: "Pronta",
  executing: "Gravando…",
  done: "Concluído",
  partial: "Concluído em parte",
  failed: "Falhou",
  rejected: "Cancelado",
  expired: "Expirado",
};

function MessagePreview({ message }: { message: NonNullable<ActionView["message"]> }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-2 border-b border-admin-card-border px-4 py-3 text-[13px]">
      {message.to && (
        <p className="text-admin-text-hint">
          Para: <span className="text-admin-text-description">{message.to}</span>
        </p>
      )}
      {message.subject && (
        <p className="text-admin-text-hint">
          Assunto: <span className="font-semibold text-white">{message.subject}</span>
        </p>
      )}
      <div className="max-h-72 overflow-auto whitespace-pre-wrap rounded-lg border border-admin-card-border/60 bg-black/30 px-3 py-2 leading-6 text-admin-text-description">
        {message.body}
      </div>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard.writeText(message.body).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
        }}
        className="flex w-fit items-center gap-1.5 text-[11.5px] font-medium text-admin-text-hint hover:text-white"
      >
        {copied ? <FaCheck aria-hidden className="h-3 w-3" /> : <FaCopy aria-hidden className="h-3 w-3" />}
        {copied ? "Copiado" : "Copiar mensagem"}
      </button>
    </div>
  );
}

/**
 * Cartão de confirmação de uma proposta da IA. Nada é gravado até clicar em Confirmar;
 * o servidor garante que só a primeira decisão vale (clique duplo não duplica).
 */
export default function ActionCard({ action: initial, basePath }: { action: ActionView; basePath: string }) {
  const [action, setAction] = useState(initial);
  const [busy, setBusy] = useState<"confirm" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(decision: "confirm" | "reject") {
    setBusy(decision);
    setError(null);
    if (decision === "confirm") setAction((a) => ({ ...a, status: "executing" }));
    try {
      const res = await fetch(`${basePath}/api/ai/actions/${action.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { action: ActionView };
      setAction(data.action);
    } catch {
      setAction((a) => ({
        ...a,
        status: a.status === "executing" ? "pending" : a.status,
      }));
      setError("Não foi possível concluir. Confira a conexão e tente de novo (não duplica).");
    } finally {
      setBusy(null);
    }
  }

  const pending = action.status === "pending" || action.status === "executing";
  const ok = action.status === "done";
  const bad = action.status === "failed" || action.status === "expired";
  const warnCount = action.warnings.filter(Boolean).length;

  return (
    <div className="overflow-hidden rounded-lg border border-admin-card-border bg-admin-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-admin-card-border px-4 py-3">
        <p className="text-sm font-semibold text-white">{action.title}</p>
        <span
          className={`flex items-center gap-1.5 text-[12px] font-medium ${
            ok ? "text-admin-success" : bad ? "text-admin-danger" : pending ? "text-admin-warning" : "text-admin-text-hint"
          }`}
        >
          {ok ? <FaCheck aria-hidden className="h-3 w-3" /> : bad ? <FaCircleExclamation aria-hidden className="h-3 w-3" /> : null}
          {STATUS_TEXT[action.status]}
        </span>
      </div>

      {action.message && <MessagePreview message={action.message} />}

      {action.columns.length > 0 && (
        <div className="max-h-80 overflow-auto">
          <table className="w-full border-collapse text-left text-[12.5px]">
            <thead className="sticky top-0 bg-admin-card">
              <tr>
                {action.columns.map((col) => (
                  <th key={col} className="whitespace-nowrap border-b border-admin-card-border px-3 py-2 font-semibold text-admin-text-label">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {action.rows.map((row, i) => (
                <tr key={i} className="align-top">
                  {row.map((cell, j) => (
                    <td key={j} className="border-b border-admin-card-border/60 px-3 py-2 text-admin-text-description">
                      {cell}
                      {j === 0 && action.warnings[i] && (
                        <span className="mt-1 flex items-start gap-1 text-[11.5px] text-admin-warning">
                          <FaTriangleExclamation aria-hidden className="mt-0.5 h-2.5 w-2.5 shrink-0" />
                          {action.warnings[i]}
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-col gap-3 px-4 py-3">
        {action.status === "ready" ? (
          <div className="flex flex-wrap gap-2">
            {action.message?.whatsapp_url ? (
              <a
                href={action.message.whatsapp_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-admin-primary px-6 text-sm font-semibold text-admin-primary-text transition-colors hover:bg-admin-primary-hover"
              >
                <FaWhatsapp aria-hidden className="h-4 w-4" />
                Abrir no WhatsApp
              </a>
            ) : (
              <p className="text-[12px] text-admin-text-hint">Sem telefone válido: copie a mensagem acima.</p>
            )}
          </div>
        ) : pending ? (
          <>
            {warnCount > 0 && (
              <p className="text-[12px] text-admin-warning">
                {warnCount === 1 ? "1 item tem aviso" : `${warnCount} itens têm aviso`}. Confira antes de confirmar.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button icon={FaCheck} onClick={() => decide("confirm")} disabled={busy !== null}>
                {busy === "confirm" ? "Gravando…" : action.kind === "email" ? "Enviar e-mail" : "Confirmar"}
              </Button>
              <Button variant="secondary" icon={FaXmark} onClick={() => decide("reject")} disabled={busy !== null}>
                Cancelar
              </Button>
            </div>
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12.5px]">
            {action.result && <span className="text-admin-text-description">{action.result}</span>}
            {action.links.map((link) => (
              <Link key={link.path} href={`${basePath}${link.path}`} className="font-semibold text-white underline underline-offset-2 hover:text-white/80">
                {link.label}
              </Link>
            ))}
          </div>
        )}
        {error && <p className="text-[12px] text-admin-danger">{error}</p>}
        {action.status === "pending" && <p className="text-[11.5px] text-admin-text-hint">A IA fica sabendo do resultado na sua próxima mensagem.</p>}
      </div>
    </div>
  );
}
