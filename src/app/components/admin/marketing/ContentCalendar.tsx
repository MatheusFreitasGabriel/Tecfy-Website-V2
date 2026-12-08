"use client";

import { useState } from "react";
import Link from "next/link";
import { FaCheck, FaPlus, FaStar } from "react-icons/fa6";
import { postContentTypes } from "@/lib/admin/crm/options";
import { addDays } from "@/lib/admin/marketing/marketingValidation";
import { weekStart } from "@/lib/admin/marketing/marketingMetrics";
import { WEEKDAY_SHORT, calendarDay, dayPlan } from "@/lib/admin/marketing/marketingSchedule";
import type { MarketingChannel, PostRow, SpecialDate } from "@/lib/admin/marketing/types";
import Tooltip from "../form/Tooltip";
import { FORMAT_ICON, colorVar } from "./marketingVisuals";

export const DRAG_TYPE = "application/x-tecfy-post";

interface ContentCalendarProps {
  view: "mes" | "semana";
  /** Mês ("AAAA-MM-01") ou segunda-feira da semana. */
  anchor: string;
  channels: MarketingChannel[];
  posts: PostRow[];
  dates: SpecialDate[];
  today: string;
  basePath: string;
  busy: boolean;
  onMove: (postId: string, day: string) => void;
  onCreate: (day: string, channelId?: string) => void;
}

/** Semanas (seg→dom) que cobrem o mês de `anchor`. */
function monthWeeks(anchor: string): string[][] {
  const first = `${anchor.slice(0, 7)}-01`;
  const month = anchor.slice(0, 7);
  const out: string[][] = [];
  for (let w = weekStart(first); w.slice(0, 7) <= month || out.length === 0; w = addDays(w, 7)) {
    out.push(Array.from({ length: 7 }, (_, i) => addDays(w, i)));
    if (out.length > 6) break;
  }
  return out;
}

function PostChip({ post, channel, today, basePath, compact }: { post: PostRow; channel: MarketingChannel | undefined; today: string; basePath: string; compact: boolean }) {
  const Icon = FORMAT_ICON[post.content_type];
  const done = post.status === "publicado";
  const overdue = !done && post.status !== "descartado" && post.planned_date !== null && post.planned_date < today;
  return (
    <Tooltip label={post.title} description={`${channel?.name ?? "Canal"} · ${postContentTypes.label(post.content_type)}${done ? " · publicado" : overdue ? " · atrasado" : ""}`}>
      <Link
        href={`${basePath}/marketing/operacional/posts/${post.id}`}
        draggable={!done}
        onDragStart={(e) => {
          e.dataTransfer.setData(DRAG_TYPE, post.id);
          e.dataTransfer.effectAllowed = "move";
        }}
        onClick={(e) => e.stopPropagation()}
        style={channel ? colorVar(channel.color) : undefined}
        className={`flex w-full min-w-0 items-center gap-1.5 rounded border-l-2 border-(--pc) px-1.5 text-[11px] font-semibold leading-5 hover:brightness-125 ${
          done ? "bg-(--pc)/25 text-white" : overdue ? "bg-admin-danger/15 text-admin-danger" : "bg-(--pc)/10 text-admin-text-label"
        } ${done ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"} ${compact ? "py-0" : "py-1"}`}
      >
        <Icon aria-hidden className="h-2.5 w-2.5 shrink-0 text-(--pc)" />
        <span className="min-w-0 flex-1 truncate">{post.title}</span>
        {done && <FaCheck aria-label="publicado" className="h-2.5 w-2.5 shrink-0 text-admin-success" />}
      </Link>
    </Tooltip>
  );
}

/** Calendário de conteúdo: posts (planejados e publicados), vagas da meta e datas especiais. Arraste para reagendar. */
export default function ContentCalendar({ view, anchor, channels, posts, dates, today, basePath, busy, onMove, onCreate }: ContentCalendarProps) {
  const [over, setOver] = useState<string | null>(null);
  const byChannel = new Map(channels.map((c) => [c.id, c]));
  const weeks = view === "mes" ? monthWeeks(anchor) : [Array.from({ length: 7 }, (_, i) => addDays(anchor, i))];
  const month = anchor.slice(0, 7);
  const datesByDay = new Map<string, SpecialDate[]>();
  for (const d of dates) datesByDay.set(d.date, [...(datesByDay.get(d.date) ?? []), d]);
  const postsByDay = new Map<string, PostRow[]>();
  for (const p of posts) {
    const day = calendarDay(p);
    if (day && p.status !== "descartado") postsByDay.set(day, [...(postsByDay.get(day) ?? []), p]);
  }
  const limit = view === "mes" ? 4 : 30;

  return (
    <div className="overflow-x-auto rounded-xl outline outline-1 -outline-offset-1 outline-admin-table-border">
      <div className="min-w-[860px]">
        <div className="grid grid-cols-7 bg-admin-table-head">
          {WEEKDAY_SHORT.map((d) => (
            <div key={d} className="px-3 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-admin-table-head-text">
              {d}
            </div>
          ))}
        </div>
        {weeks.map((week) => (
          <div key={week[0]} className="grid grid-cols-7">
            {week.map((day) => {
              const list = (postsByDay.get(day) ?? []).sort((a, b) => Number(b.status === "publicado") - Number(a.status === "publicado"));
              const special = datesByDay.get(day) ?? [];
              const outside = view === "mes" && day.slice(0, 7) !== month;
              const isToday = day === today;
              const open = dayPlan(channels, posts, day).flatMap((c) => {
                const missing = c.slots - c.published.length - c.planned.length;
                return missing > 0 ? [{ channel: byChannel.get(c.channel_id)!, missing }] : [];
              });
              return (
                <div
                  key={day}
                  role="gridcell"
                  aria-label={day}
                  onDragOver={(e) => {
                    if (!e.dataTransfer.types.includes(DRAG_TYPE) || busy) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (over !== day) setOver(day);
                  }}
                  onDragLeave={() => over === day && setOver(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setOver(null);
                    const id = e.dataTransfer.getData(DRAG_TYPE);
                    if (id) onMove(id, day);
                  }}
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest("a, button")) return;
                    onCreate(day);
                  }}
                  className={`group relative flex cursor-pointer flex-col gap-1 border-b border-r border-admin-table-divider p-1.5 transition-colors ${view === "mes" ? "min-h-[128px]" : "min-h-[360px]"} ${
                    over === day ? "bg-white/10" : outside ? "bg-black/40" : isToday ? "bg-admin-card" : "bg-admin-table hover:bg-admin-table-alt"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 px-0.5">
                    <span className={`text-xs font-semibold ${isToday ? "rounded bg-white px-1.5 text-background" : outside ? "text-admin-text-hint/50" : "text-admin-text-description"}`}>
                      {Number(day.slice(8))}
                      {view === "semana" && <span className="font-medium"> /{day.slice(5, 7)}</span>}
                    </span>
                    <FaPlus aria-hidden className="h-2.5 w-2.5 text-admin-text-hint opacity-0 group-hover:opacity-100" />
                  </div>
                  {special.map((s) => (
                    <p key={s.id} title={s.notes ?? s.title} className="flex items-center gap-1 truncate px-0.5 text-[10px] font-semibold uppercase tracking-[0.04em] text-secondary">
                      <FaStar aria-hidden className="h-2 w-2 shrink-0" />
                      <span className="truncate">{s.title}</span>
                    </p>
                  ))}
                  {list.slice(0, limit).map((p) => (
                    <PostChip key={p.id} post={p} channel={byChannel.get(p.channel_id)} today={today} basePath={basePath} compact={view === "mes"} />
                  ))}
                  {list.length > limit && <p className="px-1 text-[10px] font-semibold text-admin-text-hint">+{list.length - limit}</p>}
                  {open.map(({ channel, missing }) =>
                    day < today ? (
                      <p key={channel.id} style={colorVar(channel.color)} className="truncate rounded border border-dashed border-admin-danger/40 px-1.5 text-[10px] font-semibold leading-5 text-admin-danger/80">
                        Faltou {missing} · {channel.name}
                      </p>
                    ) : (
                      <button
                        key={channel.id}
                        type="button"
                        onClick={() => onCreate(day, channel.id)}
                        style={colorVar(channel.color)}
                        className="truncate rounded border border-dashed border-(--pc)/50 px-1.5 text-left text-[10px] font-semibold leading-5 text-(--pc) hover:bg-(--pc)/10"
                      >
                        {missing > 1 ? `${missing} vagas` : "Vaga"} · {channel.name}
                      </button>
                    ),
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
