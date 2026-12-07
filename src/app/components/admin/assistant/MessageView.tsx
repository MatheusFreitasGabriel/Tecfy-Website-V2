"use client";

import { useState } from "react";
import { FaArrowsRotate, FaCheck, FaChevronRight, FaCircleExclamation, FaCopy, FaMagnifyingGlass, FaPen, FaRegThumbsDown, FaRegThumbsUp, FaThumbsDown, FaThumbsUp } from "react-icons/fa6";
import type { DisplayBlock, DisplayMessage } from "@/lib/admin/ai/chatTypes";
import { STRENGTHS, formatBrl } from "@/lib/admin/ai/models";
import ActionCard from "./ActionCard";
import Markdown from "./Markdown";

function ToolLine({ block }: { block: Extract<DisplayBlock, { type: "tool" }> }) {
  const running = block.summary === null && !block.error;
  return (
    <div className="flex items-center gap-2 text-[12.5px] leading-5 text-admin-text-hint">
      {running ? (
        <span aria-hidden className="h-3 w-3 shrink-0 animate-spin rounded-full border border-white/30 border-t-white" />
      ) : block.error ? (
        <FaCircleExclamation aria-hidden className="h-3 w-3 shrink-0 text-admin-danger" />
      ) : (
        <FaMagnifyingGlass aria-hidden className="h-3 w-3 shrink-0" />
      )}
      <span className="font-semibold text-admin-text-label">{block.label}</span>
      {block.summary && <span className="truncate">· {block.summary}</span>}
      {running && <span>· {/^(criar|atualizar|converter|registrar|vincular|salvar|preparar|enviar|sugerir)_/.test(block.name) ? "preparando…" : "consultando…"}</span>}
    </div>
  );
}

function ThinkingLine({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="text-[12.5px] leading-5 text-admin-text-hint">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex items-center gap-1.5 hover:text-white" aria-expanded={open}>
        <FaChevronRight aria-hidden className={`h-2.5 w-2.5 transition-transform ${open ? "rotate-90" : ""}`} />
        Raciocínio
      </button>
      {open && <p className="mt-1 whitespace-pre-wrap border-l border-white/15 pl-3">{text}</p>}
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
      className="flex items-center gap-1.5 text-admin-text-hint transition-colors hover:text-white"
      aria-label="Copiar resposta"
    >
      {copied ? <FaCheck aria-hidden className="h-3 w-3" /> : <FaCopy aria-hidden className="h-3 w-3" />}
      {copied ? "Copiado" : "Copiar"}
    </button>
  );
}

function UserEditor({ initial, onSubmit, onCancel }: { initial: string; onSubmit: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = useState(initial);
  return (
    <div className="flex w-full max-w-[85%] flex-col gap-2 self-end rounded-2xl border border-white/40 bg-admin-card p-3">
      <textarea
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && text.trim()) {
            e.preventDefault();
            onSubmit(text.trim());
          }
          if (e.key === "Escape") onCancel();
        }}
        rows={Math.min(8, Math.max(2, text.split("\n").length))}
        aria-label="Editar mensagem"
        className="w-full resize-y bg-transparent text-sm leading-6 text-white outline-none"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-admin-text-hint">A resposta a partir daqui será refeita.</span>
        <div className="flex gap-2">
          <button type="button" onClick={onCancel} className="h-8 rounded-lg px-3 text-[12.5px] font-semibold text-admin-text-label hover:bg-white/5 hover:text-white">
            Cancelar
          </button>
          <button type="button" disabled={!text.trim()} onClick={() => onSubmit(text.trim())} className="h-8 rounded-lg bg-white px-3 text-[12.5px] font-semibold text-black hover:bg-admin-primary-hover disabled:opacity-40">
            Enviar
          </button>
        </div>
      </div>
    </div>
  );
}

interface MessageViewProps {
  message: DisplayMessage;
  basePath: string;
  /** Resposta ainda chegando. */
  streaming?: boolean;
  /** Mensagem do usuário: editar (só as salvas e fora de uma resposta em andamento). */
  editing?: boolean;
  onStartEdit?: () => void;
  onCancelEdit?: () => void;
  onSubmitEdit?: (text: string) => void;
  /** Última resposta: refazer. */
  onRegenerate?: () => void;
  onFeedback?: (value: "up" | "down" | null) => void;
}

export default function MessageView({ message, basePath, streaming, editing, onStartEdit, onCancelEdit, onSubmitEdit, onRegenerate, onFeedback }: MessageViewProps) {
  if (message.role === "user") {
    const text = message.blocks.map((b) => (b.type === "text" ? b.text : "")).join("");
    if (editing && onSubmitEdit && onCancelEdit) return <UserEditor initial={text} onSubmit={onSubmitEdit} onCancel={onCancelEdit} />;
    return (
      <div className="group flex flex-col items-end gap-1">
        <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md border border-admin-card-border bg-admin-card px-4 py-3 text-sm leading-6 text-white">{text}</div>
        {onStartEdit && (
          <button
            type="button"
            onClick={onStartEdit}
            className="flex items-center gap-1.5 px-1 text-[11.5px] font-medium text-admin-text-hint opacity-0 transition-opacity hover:text-white focus-visible:opacity-100 group-hover:opacity-100"
          >
            <FaPen aria-hidden className="h-2.5 w-2.5" /> Editar
          </button>
        )}
      </div>
    );
  }

  const text = message.blocks
    .filter((b): b is Extract<DisplayBlock, { type: "text" }> => b.type === "text")
    .map((b) => b.text)
    .join("\n\n");
  const empty = message.blocks.length === 0;

  return (
    <div className="flex flex-col gap-3">
      {message.blocks.map((block, i) =>
        block.type === "text" ? (
          <Markdown key={i} text={block.text} basePath={basePath} />
        ) : block.type === "thinking" ? (
          <ThinkingLine key={i} text={block.text} />
        ) : (
          <div key={block.id} className="flex flex-col gap-2">
            <ToolLine block={block} />
            {block.action && <ActionCard action={block.action} basePath={basePath} />}
          </div>
        ),
      )}
      {streaming && empty && (
        <div className="flex items-center gap-1.5 py-1" aria-label="Pensando">
          {[0, 1, 2].map((d) => (
            <span key={d} className="h-1.5 w-1.5 animate-pulse rounded-full bg-white/50" style={{ animationDelay: `${d * 150}ms` }} />
          ))}
        </div>
      )}
      {!streaming && !empty && (
        <div className="flex flex-wrap items-center gap-4 text-[11.5px] font-medium text-admin-text-hint">
          {text && <CopyButton text={text} />}
          {onRegenerate && (
            <button type="button" onClick={onRegenerate} className="flex items-center gap-1.5 hover:text-white" title="Refazer a resposta (com a força selecionada)">
              <FaArrowsRotate aria-hidden className="h-3 w-3" /> Regenerar
            </button>
          )}
          {onFeedback && (
            <span className="flex items-center gap-2">
              <button type="button" aria-label="Boa resposta" aria-pressed={message.feedback === "up"} onClick={() => onFeedback(message.feedback === "up" ? null : "up")} className="hover:text-white">
                {message.feedback === "up" ? <FaThumbsUp aria-hidden className="h-3 w-3 text-white" /> : <FaRegThumbsUp aria-hidden className="h-3 w-3" />}
              </button>
              <button type="button" aria-label="Resposta ruim" aria-pressed={message.feedback === "down"} onClick={() => onFeedback(message.feedback === "down" ? null : "down")} className="hover:text-white">
                {message.feedback === "down" ? <FaThumbsDown aria-hidden className="h-3 w-3 text-white" /> : <FaRegThumbsDown aria-hidden className="h-3 w-3" />}
              </button>
            </span>
          )}
          {message.strength && <span>{STRENGTHS[message.strength].label}</span>}
          {typeof message.cost_brl === "number" && message.cost_brl > 0 && <span>{formatBrl(message.cost_brl)}</span>}
          {message.interrupted && <span className="text-admin-danger/80">Interrompida</span>}
        </div>
      )}
    </div>
  );
}
