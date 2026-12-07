"use client";

import Link from "next/link";
import { Fragment, useState, type ReactNode } from "react";
import { FaCheck, FaCopy, FaDownload } from "react-icons/fa6";

/**
 * Markdown simples e SEGURO das respostas da IA: monta elementos React (nunca HTML cru).
 * Suporta títulos, parágrafos, listas, tabelas, citações, blocos de código, **negrito**, *itálico*,
 * `código` e links. Só links internos do painel ("/leads", "/negociacoes/ID") viram clicáveis —
 * qualquer outro endereço aparece como texto (a IA lê dados de terceiros).
 */

const INTERNAL = /^\/[A-Za-z0-9/_?=&%.-]*$/;

/** Texto da célula sem a marcação (links viram só o rótulo). */
const plainCell = (cell: string) =>
  cell
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();

/** CSV no formato que o Excel em pt-BR abre direto (separador ";", BOM UTF-8). */
function toCsv(head: string[], rows: string[][]): string {
  const esc = (v: string) => (/[";\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [head, ...rows].map((r) => head.map((_, c) => esc(plainCell(r[c] ?? ""))).join(";")).join("\r\n");
}

/** Copiar como CSV / baixar .csv — para levar uma tabela da resposta para a planilha. */
function TableActions({ head, rows }: { head: string[]; rows: string[][] }) {
  const [copied, setCopied] = useState(false);
  const csv = () => toCsv(head, rows);
  return (
    <div className="flex items-center gap-3 border-t border-admin-table-border px-3 py-1.5 text-[11.5px] font-medium text-admin-text-hint">
      <button
        type="button"
        onClick={() =>
          void navigator.clipboard.writeText(csv()).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          })
        }
        className="flex items-center gap-1.5 hover:text-white"
      >
        {copied ? <FaCheck aria-hidden className="h-3 w-3" /> : <FaCopy aria-hidden className="h-3 w-3" />}
        {copied ? "Copiado" : "Copiar CSV"}
      </button>
      <button
        type="button"
        onClick={() => {
          const url = URL.createObjectURL(new Blob(["﻿", csv()], { type: "text/csv;charset=utf-8" }));
          const a = document.createElement("a");
          a.href = url;
          a.download = `tabela-${new Date().toISOString().slice(0, 10)}.csv`;
          a.click();
          URL.revokeObjectURL(url);
        }}
        className="flex items-center gap-1.5 hover:text-white"
      >
        <FaDownload aria-hidden className="h-3 w-3" /> Baixar CSV
      </button>
    </div>
  );
}

function inline(text: string, basePath: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  // Ordem importa: código, link, negrito, itálico.
  const pattern = /(`[^`]+`)|(\[([^\]]+)\]\(([^)\s]+)\))|(\*\*([^*]+)\*\*)|(\*([^*\s][^*]*)\*)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let i = 0;
  while ((match = pattern.exec(text))) {
    if (match.index > last) out.push(text.slice(last, match.index));
    const key = `${keyBase}-${i++}`;
    if (match[1]) {
      out.push(
        <code key={key} className="rounded bg-white/10 px-1 py-0.5 font-mono text-[12.5px] text-white">
          {match[1].slice(1, -1)}
        </code>,
      );
    } else if (match[2]) {
      const label = match[3];
      const href = match[4];
      out.push(
        INTERNAL.test(href) ? (
          <Link key={key} href={`${basePath}${href === "/" ? "" : href}` || "/"} className="font-semibold text-white underline decoration-white/40 underline-offset-2 hover:decoration-white">
            {label}
          </Link>
        ) : (
          <span key={key}>
            {label} <span className="text-admin-text-hint">({href})</span>
          </span>
        ),
      );
    } else if (match[5]) {
      out.push(
        <strong key={key} className="font-semibold text-white">
          {inline(match[6], basePath, key)}
        </strong>,
      );
    } else if (match[7]) {
      out.push(<em key={key}>{inline(match[8], basePath, key)}</em>);
    }
    last = pattern.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const splitRow = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());

const isTableSeparator = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);

export default function Markdown({ text, basePath }: { text: string; basePath: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let k = 0;
  const key = () => `b${k++}`;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i++;
      continue;
    }

    // Bloco de código
    if (line.trim().startsWith("```")) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) code.push(lines[i++]);
      i++;
      blocks.push(
        <pre key={key()} className="overflow-x-auto rounded-lg border border-admin-card-border bg-admin-input p-3 font-mono text-[12.5px] leading-5 text-admin-text-input">
          {code.join("\n")}
        </pre>,
      );
      continue;
    }

    // Título
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const cls = level <= 2 ? "text-base font-semibold text-white" : "text-sm font-semibold text-white";
      blocks.push(
        <p key={key()} className={`${cls} mt-1`}>
          {inline(heading[2], basePath, `h${k}`)}
        </p>,
      );
      i++;
      continue;
    }

    // Tabela
    if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const head = splitRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) rows.push(splitRow(lines[i++]));
      const tk = key();
      blocks.push(
        <div key={tk} className="overflow-hidden rounded-lg border border-admin-table-border">
          <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="bg-admin-table-head">
              <tr>
                {head.map((cell, c) => (
                  <th key={c} className="whitespace-nowrap border-b border-admin-table-border px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.05em] text-admin-table-head-text">
                    {inline(cell, basePath, `${tk}h${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, r) => (
                <tr key={r} className="border-b border-admin-table-divider last:border-0 odd:bg-admin-table even:bg-admin-table-alt">
                  {head.map((_, c) => (
                    <td key={c} className="px-3 py-2 align-top text-admin-text-input">
                      {inline(row[c] ?? "", basePath, `${tk}r${r}c${c}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          <TableActions head={head} rows={rows} />
        </div>,
      );
      continue;
    }

    // Listas
    const bullet = /^\s*[-*•]\s+(.*)$/;
    const numbered = /^\s*\d+[.)]\s+(.*)$/;
    if (bullet.test(line) || numbered.test(line)) {
      const ordered = numbered.test(line);
      const re = ordered ? numbered : bullet;
      const items: string[] = [];
      while (i < lines.length && re.test(lines[i])) items.push(re.exec(lines[i++])![1]);
      const lk = key();
      const List = ordered ? "ol" : "ul";
      blocks.push(
        <List key={lk} className={`flex flex-col gap-1 pl-5 ${ordered ? "list-decimal" : "list-disc"} marker:text-white/40`}>
          {items.map((item, j) => (
            <li key={j}>{inline(item, basePath, `${lk}-${j}`)}</li>
          ))}
        </List>,
      );
      continue;
    }

    // Citação
    if (line.startsWith(">")) {
      const quote: string[] = [];
      while (i < lines.length && lines[i].startsWith(">")) quote.push(lines[i++].replace(/^>\s?/, ""));
      const qk = key();
      blocks.push(
        <blockquote key={qk} className="border-l-2 border-white/30 pl-3 text-admin-text-label">
          {quote.map((q, j) => (
            <Fragment key={j}>
              {j > 0 && <br />}
              {inline(q, basePath, `${qk}-${j}`)}
            </Fragment>
          ))}
        </blockquote>,
      );
      continue;
    }

    // Parágrafo (linhas seguidas)
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|>|\s*[-*•]\s|\s*\d+[.)]\s)/.test(lines[i]) && !(lines[i].includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]))) {
      para.push(lines[i++]);
    }
    if (!para.length) {
      // Linha que não casou com nada (ex.: "|" solto): mostra como texto.
      para.push(lines[i++]);
    }
    const pk = key();
    blocks.push(
      <p key={pk}>
        {para.map((p, j) => (
          <Fragment key={j}>
            {j > 0 && <br />}
            {inline(p, basePath, `${pk}-${j}`)}
          </Fragment>
        ))}
      </p>,
    );
  }

  return <div className="flex flex-col gap-3 text-sm leading-6 text-admin-text-input">{blocks}</div>;
}
