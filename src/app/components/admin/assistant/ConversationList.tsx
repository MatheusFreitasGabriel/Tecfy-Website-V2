"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { FaEllipsis, FaGear, FaMagnifyingGlass, FaPen, FaPlus, FaThumbtack, FaTrash } from "react-icons/fa6";
import type { ConversationSummary } from "@/lib/admin/ai/chatTypes";

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
const DAY = 86_400_000;
const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

function groupOf(updatedAt: string | null, now: number): string {
  if (!updatedAt) return "Mais antigas";
  const day = dayFmt.format(new Date(updatedAt));
  if (day === dayFmt.format(new Date(now))) return "Hoje";
  if (day === dayFmt.format(new Date(now - DAY))) return "Ontem";
  const age = now - Date.parse(updatedAt);
  if (age < 7 * DAY) return "Últimos 7 dias";
  if (age < 30 * DAY) return "Últimos 30 dias";
  return "Mais antigas";
}

interface ItemProps {
  conversation: ConversationSummary;
  active: boolean;
  onSelect: () => void;
  onRename: (title: string) => void;
  onTogglePin: () => void;
  onDelete: () => void;
}

function Item({ conversation: c, active, onSelect, onRename, onTogglePin, onDelete }: ItemProps) {
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(c.title);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);

  const save = () => {
    setEditing(false);
    const next = title.trim();
    if (next && next !== c.title) onRename(next);
    else setTitle(c.title);
  };

  if (editing) {
    return (
      <input
        autoFocus
        value={title}
        maxLength={120}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
          if (e.key === "Escape") {
            setTitle(c.title);
            setEditing(false);
          }
        }}
        aria-label="Novo título da conversa"
        className="h-9 w-full rounded-lg bg-admin-input px-2.5 text-[13px] text-white outline outline-1 outline-white/50"
      />
    );
  }

  return (
    <div ref={ref} className={`group relative flex items-center rounded-lg transition-colors ${active ? "bg-white/10" : "hover:bg-white/5"}`}>
      <button type="button" onClick={onSelect} className="flex h-9 min-w-0 flex-1 items-center gap-2 px-2.5 text-left text-[13px] font-medium text-admin-text-input">
        {c.pinned && <FaThumbtack aria-hidden className="h-2.5 w-2.5 shrink-0 text-admin-text-hint" />}
        <span className="truncate">{c.title}</span>
      </button>
      <button
        type="button"
        onClick={() => setMenu((v) => !v)}
        aria-label="Opções da conversa"
        className={`mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-admin-text-hint hover:bg-white/10 hover:text-white ${menu || active ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus:opacity-100"}`}
      >
        <FaEllipsis aria-hidden className="h-3 w-3" />
      </button>
      {menu && (
        <div className="absolute right-0 top-9 z-20 w-44 rounded-xl border border-admin-card-border bg-admin-card p-1.5 shadow-2xl">
          {[
            { label: "Renomear", icon: FaPen, action: () => { setTitle(c.title); setEditing(true); } },
            { label: c.pinned ? "Desafixar" : "Fixar", icon: FaThumbtack, action: onTogglePin },
            { label: "Excluir", icon: FaTrash, action: onDelete, danger: true },
          ].map((opt) => (
            <button
              key={opt.label}
              type="button"
              onClick={() => {
                setMenu(false);
                opt.action();
              }}
              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium hover:bg-white/5 ${opt.danger ? "text-admin-danger" : "text-admin-text-input"}`}
            >
              <opt.icon aria-hidden className="h-3 w-3" />
              {opt.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface ConversationListProps {
  conversations: ConversationSummary[];
  activeId: string | null;
  onNew: () => void;
  onSelect: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onTogglePin: (id: string) => void;
  onDelete: (id: string) => void;
  basePath: string;
}

export default function ConversationList({ conversations, activeId, onNew, onSelect, onRename, onTogglePin, onDelete, basePath }: ConversationListProps) {
  const [query, setQuery] = useState("");
  // eslint-disable-next-line react-hooks/purity -- agrupamento por data relativo ao momento da renderização
  const now = Date.now();

  const groups = useMemo(() => {
    const q = norm(query.trim());
    const list = q ? conversations.filter((c) => norm(c.title).includes(q)) : conversations;
    const out: { title: string; items: ConversationSummary[] }[] = [];
    const pinned = list.filter((c) => c.pinned);
    if (pinned.length) out.push({ title: "Fixadas", items: pinned });
    for (const c of list.filter((x) => !x.pinned)) {
      const title = groupOf(c.updated_at, now);
      const group = out.find((g) => g.title === title);
      if (group) group.items.push(c);
      else out.push({ title, items: [c] });
    }
    return out;
  }, [conversations, query, now]);

  return (
    <div className="flex h-full flex-col gap-3">
      <button
        type="button"
        onClick={onNew}
        className="flex h-10 items-center justify-center gap-2 rounded-lg border border-admin-button-border text-[13px] font-semibold text-white transition-colors hover:border-white/60 hover:bg-white/5"
      >
        <FaPlus aria-hidden className="h-3 w-3" /> Nova conversa
      </button>
      <label className="flex h-9 items-center gap-2 rounded-lg bg-admin-input px-2.5 outline outline-1 -outline-offset-1 outline-admin-input-border focus-within:outline-white/50">
        <FaMagnifyingGlass aria-hidden className="h-3 w-3 text-admin-text-hint" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar conversas" aria-label="Buscar conversas" className="min-w-0 flex-1 bg-transparent text-[13px] text-white outline-none placeholder:text-admin-text-hint" />
      </label>
      <nav className="-mr-2 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-2" aria-label="Conversas">
        {groups.length === 0 && <p className="px-2.5 text-[13px] text-admin-text-hint">{query ? "Nenhuma conversa encontrada." : "Suas conversas aparecem aqui."}</p>}
        {groups.map((g) => (
          <div key={g.title} className="flex flex-col gap-0.5">
            <p className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-admin-text-hint">{g.title}</p>
            {g.items.map((c) => (
              <Item
                key={c.id}
                conversation={c}
                active={c.id === activeId}
                onSelect={() => onSelect(c.id)}
                onRename={(title) => onRename(c.id, title)}
                onTogglePin={() => onTogglePin(c.id)}
                onDelete={() => onDelete(c.id)}
              />
            ))}
          </div>
        ))}
      </nav>
      <Link
        href={`${basePath}/assistente/configuracoes`}
        className="flex h-9 items-center gap-2 rounded-lg px-2.5 text-[13px] font-semibold text-admin-text-label transition-colors hover:bg-white/5 hover:text-white"
      >
        <FaGear aria-hidden className="h-3.5 w-3.5" /> Configurações e memórias
      </Link>
    </div>
  );
}
