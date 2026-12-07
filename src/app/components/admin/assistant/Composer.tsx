"use client";

import { useEffect, useRef, useState } from "react";
import { FaArrowUp, FaChevronDown, FaStop } from "react-icons/fa6";
import { MAX_USER_MESSAGE, type UsageLite } from "@/lib/admin/ai/chatTypes";
import { STRENGTHS, STRENGTH_ORDER, type Strength } from "@/lib/admin/ai/models";
import UsagePopover from "./UsagePopover";

function StrengthPicker({ value, onChange, disabled }: { value: Strength; onChange: (s: Strength) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-semibold text-admin-text-label transition-colors hover:bg-white/5 hover:text-white disabled:opacity-50"
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        {STRENGTHS[value].label}
        <FaChevronDown aria-hidden className="h-2.5 w-2.5" />
      </button>
      {open && (
        <div role="listbox" className="absolute bottom-10 right-0 z-20 w-64 rounded-xl border border-admin-card-border bg-admin-card p-1.5 shadow-2xl">
          {STRENGTH_ORDER.map((s) => (
            <button
              key={s}
              type="button"
              role="option"
              aria-selected={s === value}
              onClick={() => {
                onChange(s);
                setOpen(false);
              }}
              className={`flex w-full flex-col items-start rounded-lg px-3 py-2 text-left transition-colors hover:bg-white/5 ${s === value ? "bg-white/5" : ""}`}
            >
              <span className="text-[13px] font-semibold text-white">{STRENGTHS[s].label}</span>
              <span className="text-xs text-admin-text-hint">{STRENGTHS[s].hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface ComposerProps {
  strength: Strength;
  onStrengthChange: (s: Strength) => void;
  streaming: boolean;
  disabled?: boolean;
  usage: UsageLite | null;
  onUsage: (u: UsageLite) => void;
  basePath: string;
  onSend: (text: string) => void;
  onStop: () => void;
  autoFocusKey: string;
  /** ↑ com a caixa vazia edita a última mensagem. */
  onEditLast?: () => void;
  initialText?: string;
}

export default function Composer({ strength, onStrengthChange, streaming, disabled, usage, onUsage, basePath, onSend, onStop, autoFocusKey, onEditLast, initialText }: ComposerProps) {
  const [text, setText] = useState(initialText ?? "");
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    ref.current?.focus();
  }, [autoFocusKey]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  const limitReached = usage !== null && usage.remaining_brl <= 0;
  const canSend = !streaming && !disabled && !limitReached && text.trim().length > 0 && text.length <= MAX_USER_MESSAGE;

  const send = () => {
    if (!canSend) return;
    onSend(text.trim());
    setText("");
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="rounded-2xl border border-admin-input-border bg-admin-input px-4 pb-2 pt-3 transition-colors focus-within:border-white/50">
        <textarea
          ref={ref}
          rows={1}
          value={text}
          maxLength={MAX_USER_MESSAGE}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" && !text && onEditLast) {
              e.preventDefault();
              onEditLast();
              return;
            }
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          placeholder={limitReached ? "Limite de gasto da IA atingido. Clique no ícone de uso para ver quando volta." : "Pergunte sobre leads, negociações, tarefas, receita…"}
          disabled={disabled || limitReached}
          aria-label="Mensagem para o assistente"
          className="max-h-60 w-full resize-none bg-transparent text-sm leading-6 text-white outline-none placeholder:text-admin-text-hint disabled:cursor-not-allowed"
        />
        <div className="mt-1 flex items-center justify-between gap-2">
          <UsagePopover usage={usage} basePath={basePath} onUsage={onUsage} />
          <div className="flex items-center gap-1">
            <StrengthPicker value={strength} onChange={onStrengthChange} disabled={streaming} />
            {streaming ? (
              <button type="button" onClick={onStop} aria-label="Parar resposta" className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-black transition-colors hover:bg-admin-primary-hover">
                <FaStop aria-hidden className="h-3 w-3" />
              </button>
            ) : (
              <button type="button" onClick={send} disabled={!canSend} aria-label="Enviar" className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-black transition-colors hover:bg-admin-primary-hover disabled:opacity-30">
                <FaArrowUp aria-hidden className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
      <p className="text-center text-[11px] text-admin-text-hint">A IA pode errar. Confira números importantes nas telas do painel. Enter envia · Shift+Enter quebra linha · Esc para · ↑ edita a última · Ctrl+K nova conversa.</p>
    </div>
  );
}
