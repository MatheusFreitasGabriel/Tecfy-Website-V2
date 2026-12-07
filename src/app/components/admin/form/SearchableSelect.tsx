"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { FaCheck, FaChevronDown, FaMagnifyingGlass } from "react-icons/fa6";
import type { Option } from "@/lib/admin/crm/options";
import { inputClass } from "./Field";

/** Minúsculas e sem acentos. */
const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

interface SearchableSelectProps {
  options: readonly Option[];
  value: string;
  onChange: (value: string) => void;
  /** Opção vazia (ex.: "Não definido"). Sem ela, não dá para limpar a escolha. */
  placeholder?: string;
  searchPlaceholder?: string;
  /** Vêm do <Field> (acessibilidade). */
  id?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}

/**
 * Select com barra de busca, para listas longas (ex.: 50 segmentos). Mesmo visual do <Select> do painel.
 * Teclado: ↑/↓ navegam, Enter escolhe, Esc fecha só a lista (não o modal).
 */
export default function SearchableSelect({ options, value, onChange, placeholder, searchPlaceholder = "Buscar…", ...field }: SearchableSelectProps) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const items = useMemo(() => {
    const all = placeholder !== undefined ? [{ value: "", label: placeholder }, ...options] : [...options];
    const terms = normalize(query).split(/\s+/).filter(Boolean);
    return terms.length ? all.filter((o) => o.value && terms.every((t) => normalize(o.label).includes(t))) : all;
  }, [options, placeholder, query]);

  const selected = options.find((o) => o.value === value);

  const openList = () => {
    setQuery("");
    setActive(Math.max(0, (placeholder !== undefined ? [{ value: "" }, ...options] : options).findIndex((o) => o.value === value)));
    setOpen(true);
  };

  const choose = (next: string) => {
    onChange(next);
    setOpen(false);
  };

  // Foco na busca ao abrir; fecha ao clicar fora.
  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    const close = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  // Mantém o item ativo visível ao navegar pelo teclado.
  useEffect(() => {
    if (open) listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (items[active]) choose(items[active].value);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation(); // fecha só a lista, não o modal
      setOpen(false);
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        {...field}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            openList();
          }
        }}
        className={`${inputClass} flex h-11 cursor-pointer items-center pr-10 text-left`}
      >
        <span className={`truncate ${selected ? "" : "text-admin-text-hint"}`}>{selected?.label ?? placeholder ?? "Selecione"}</span>
      </button>
      <FaChevronDown aria-hidden className="pointer-events-none absolute right-4 top-1/2 h-3 w-3 -translate-y-1/2 text-admin-text-hint" />

      {open && (
        <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-20 flex flex-col gap-1.5 rounded-lg bg-admin-card p-1.5 shadow-2xl outline outline-1 -outline-offset-1 outline-admin-button-border">
          <label className="relative block">
            <FaMagnifyingGlass aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-3 w-3 -translate-y-1/2 text-admin-text-hint" />
            <input
              ref={searchRef}
              type="text"
              role="combobox"
              aria-label={searchPlaceholder}
              aria-expanded
              aria-controls={listId}
              aria-activedescendant={items[active] ? `${listId}-${active}` : undefined}
              value={query}
              placeholder={searchPlaceholder}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
              className="h-9 w-full rounded-md bg-admin-picker pl-8 pr-3 text-[13px] font-medium text-admin-text-input outline outline-1 -outline-offset-1 outline-admin-picker-border placeholder:text-admin-text-hint focus:outline-admin-primary"
            />
          </label>
          <ul ref={listRef} id={listId} role="listbox" className="max-h-60 overflow-y-auto">
            {items.length === 0 ? (
              <li className="px-3 py-3 text-center text-[13px] text-admin-text-hint">Nada encontrado.</li>
            ) : (
              items.map((option, index) => (
                <li
                  key={option.value || "__empty"}
                  id={`${listId}-${index}`}
                  data-index={index}
                  role="option"
                  aria-selected={option.value === value}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    choose(option.value);
                  }}
                  onMouseMove={() => setActive(index)}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-md px-3 py-2 text-[13px] font-medium ${index === active ? "bg-admin-badge" : ""} ${
                    option.value ? "text-text-primary" : "text-admin-text-hint"
                  }`}
                >
                  <span className="truncate">{option.label}</span>
                  {option.value === value && <FaCheck aria-hidden className="h-3 w-3 shrink-0" />}
                </li>
              ))
            )}
          </ul>
          {!query && <p className="px-3 pb-1 text-[11px] text-admin-text-hint">{options.length} opções · digite para filtrar</p>}
        </div>
      )}
    </div>
  );
}
