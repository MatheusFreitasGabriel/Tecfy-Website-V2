"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FaBars, FaRobot, FaXmark } from "react-icons/fa6";
import type { ConversationSummary, DisplayBlock, DisplayMessage, StreamEvent, UsageLite } from "@/lib/admin/ai/chatTypes";
import type { Strength } from "@/lib/admin/ai/models";
import ConfirmDialog from "../form/ConfirmDialog";
import Composer from "./Composer";
import ConversationList from "./ConversationList";
import MessageView from "./MessageView";

const BRIEFING =
  "Me dê o briefing de hoje: minhas tarefas atrasadas e de hoje, negociações paradas, leads novos sem contato e o que eu deveria priorizar.";

const SUGGESTIONS = [
  "Me dê um resumo do mês",
  "O que precisa da minha atenção hoje?",
  "Quais negociações estão paradas há mais de 15 dias?",
  "Quantos leads chegaram por origem nos últimos 30 dias?",
];

const emptyAssistant = (): DisplayMessage => ({ id: "draft", role: "assistant", blocks: [], strength: null, cost_brl: null, created_at: null, interrupted: false });

function appendDelta(msg: DisplayMessage, type: "text" | "thinking", delta: string): DisplayMessage {
  const blocks = [...msg.blocks];
  const last = blocks[blocks.length - 1];
  if (last && last.type === type) blocks[blocks.length - 1] = { ...last, text: last.text + delta };
  else blocks.push({ type, text: delta } as DisplayBlock);
  return { ...msg, blocks };
}

interface AssistantShellProps {
  basePath: string;
  firstName: string | null;
  configured: boolean;
  defaultStrength: Strength;
  initialConversations: ConversationSummary[];
  initialConversation: { conversation: ConversationSummary; messages: DisplayMessage[] } | null;
  initialUsage: UsageLite | null;
  /** Pergunta pronta vinda de "Perguntar à IA" (lead/negociação). */
  initialText?: string;
}

const isSaved = (id: string) => /^\d{6}$/.test(id);

export default function AssistantShell({ basePath, firstName, configured, defaultStrength, initialConversations, initialConversation, initialUsage, initialText }: AssistantShellProps) {
  const [conversations, setConversations] = useState(initialConversations);
  const [activeId, setActiveId] = useState<string | null>(initialConversation?.conversation.id ?? null);
  const [messages, setMessages] = useState<DisplayMessage[]>(initialConversation?.messages ?? []);
  const [draft, setDraft] = useState<DisplayMessage | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [strength, setStrength] = useState<Strength>(initialConversation?.conversation.strength ?? defaultStrength);
  const [usage, setUsage] = useState<UsageLite | null>(initialUsage);
  const [loading, setLoading] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [toDelete, setToDelete] = useState<ConversationSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const draftRef = useRef<DisplayMessage | null>(null);
  const startedRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const activeRef = useRef(activeId);
  useEffect(() => {
    activeRef.current = activeId;
  }, [activeId]);

  const api = (path: string) => `${basePath}/api/ai${path}`;
  const urlFor = useCallback((id: string | null) => `${basePath}/assistente${id ? `/${id}` : ""}`, [basePath]);

  const updateDraft = (fn: (d: DisplayMessage) => DisplayMessage) => {
    const next = fn(draftRef.current ?? emptyAssistant());
    draftRef.current = next;
    setDraft(next);
  };

  // Rolagem: acompanha a resposta enquanto o usuário estiver no fim da conversa.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages, draft, notice]);

  const openConversation = useCallback(
    async (id: string | null, push = true) => {
      if (abortRef.current) return;
      setDrawer(false);
      setNotice(null);
      if (push) window.history.pushState(null, "", urlFor(id));
      if (!id) {
        setActiveId(null);
        setMessages([]);
        setStrength(defaultStrength);
        return;
      }
      setActiveId(id);
      setLoading(true);
      try {
        const res = await fetch(api(`/conversations/${id}`));
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { conversation: ConversationSummary; messages: DisplayMessage[] };
        if (activeRef.current !== id) return;
        setMessages(data.messages);
        setStrength(data.conversation.strength);
        stickRef.current = true;
      } catch {
        setMessages([]);
        setNotice("Não foi possível abrir esta conversa.");
      } finally {
        setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- api() só depende de basePath
    [basePath, defaultStrength, urlFor],
  );

  // Voltar/avançar do navegador.
  useEffect(() => {
    const onPop = () => {
      const match = window.location.pathname.match(/\/assistente\/([A-Za-z0-9_-]+)$/);
      void openConversation(match ? match[1] : null, false);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [openConversation]);

  // Esc interrompe a resposta; Ctrl/Cmd+K abre uma conversa nova.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && abortRef.current) abortRef.current.abort();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !abortRef.current) {
        e.preventDefault();
        void openConversation(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openConversation]);

  const handleEvent = (ev: StreamEvent) => {
    switch (ev.t) {
      case "start": {
        startedRef.current = true;
        setMessages((prev) => prev.map((m) => (m.id === "pending-user" ? ev.user : m)));
        const conv = { ...ev.conversation, updated_at: new Date().toISOString() };
        // Sobe a conversa para o topo (mantendo título/fixação que a lista já conhece).
        setConversations((prev) => {
          const existing = prev.find((c) => c.id === conv.id);
          const merged = existing ? { ...existing, strength: conv.strength, updated_at: conv.updated_at } : conv;
          return [merged, ...prev.filter((c) => c.id !== conv.id)];
        });
        if (!activeRef.current) {
          activeRef.current = conv.id;
          setActiveId(conv.id);
          window.history.replaceState(null, "", urlFor(conv.id));
        }
        break;
      }
      case "text":
      case "thinking":
        updateDraft((d) => appendDelta(d, ev.t, ev.delta));
        break;
      case "tool_start":
        updateDraft((d) => ({ ...d, blocks: [...d.blocks, { type: "tool", id: ev.id, name: ev.name, label: ev.label, summary: null, error: false }] }));
        break;
      case "tool_end":
        updateDraft((d) => ({ ...d, blocks: d.blocks.map((b) => (b.type === "tool" && b.id === ev.id ? { ...b, summary: ev.summary, error: ev.error, action: ev.action ?? null } : b)) }));
        break;
      case "usage":
        setUsage(ev.usage);
        break;
      case "title":
        setConversations((prev) => prev.map((c) => (c.id === ev.conversation_id ? { ...c, title: ev.title } : c)));
        break;
      case "error":
        setNotice(ev.message);
        if (ev.code === "limit_reached") setUsage((u) => (u ? { ...u, remaining_brl: Math.min(u.remaining_brl, 0.01) } : u));
        break;
      case "done": {
        const final = ev.message ?? (draftRef.current && draftRef.current.blocks.length ? { ...draftRef.current, id: `local-${Date.now()}`, interrupted: true } : null);
        if (final) setMessages((prev) => [...prev, final]);
        draftRef.current = null;
        setDraft(null);
        break;
      }
    }
  };

  /** Envia uma mensagem. `replaceFrom` = id de uma mensagem do usuário a substituir (editar/regenerar). */
  const send = async (text: string, replaceFrom: string | null = null) => {
    if (abortRef.current || !configured) return;
    setNotice(null);
    setEditingId(null);
    stickRef.current = true;
    startedRef.current = false;
    const before = messages;
    const pending: DisplayMessage = { id: "pending-user", role: "user", blocks: [{ type: "text", text }], strength: null, cost_brl: null, created_at: new Date().toISOString(), interrupted: false };
    setMessages((prev) => {
      const cut = replaceFrom ? prev.findIndex((m) => m.id === replaceFrom) : -1;
      return [...(cut >= 0 ? prev.slice(0, cut) : prev), pending];
    });
    draftRef.current = emptyAssistant();
    setDraft(draftRef.current);
    setStreaming(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch(api("/chat"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation_id: activeRef.current, text, strength, ...(replaceFrom ? { replace_from: replaceFrom } : {}) }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const code = res.status === 429 ? "Muitas mensagens em pouco tempo. Aguarde alguns minutos." : res.status === 503 ? "A IA não está configurada no servidor (ANTHROPIC_API_KEY)." : "Não foi possível enviar. Tente de novo.";
        setNotice(code);
        setMessages((prev) => prev.filter((m) => m.id !== "pending-user"));
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (line) handleEvent(JSON.parse(line) as StreamEvent);
        }
      }
    } catch {
      if (!controller.signal.aborted) setNotice("A conexão caiu. A parte já respondida fica salva; tente de novo.");
    } finally {
      // Sem "done" (Parar ou conexão perdida): o que chegou fica na tela como interrompido.
      if (draftRef.current) handleEvent({ t: "done", message: null });
      // Se o servidor nem começou (limite, conversa ocupada…), nada mudou lá: volta como estava.
      if (!startedRef.current && replaceFrom) setMessages(before);
      else setMessages((prev) => prev.filter((m) => m.id !== "pending-user"));
      abortRef.current = null;
      setStreaming(false);
    }
  };

  const patchConversation = async (id: string, patch: { title?: string; pinned?: boolean }) => {
    setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    await fetch(api(`/conversations/${id}`), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) }).catch(() => undefined);
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    setDeleting(true);
    try {
      const res = await fetch(api(`/conversations/${toDelete.id}`), { method: "DELETE" });
      if (res.ok || res.status === 404) {
        setConversations((prev) => prev.filter((c) => c.id !== toDelete.id));
        if (activeRef.current === toDelete.id) void openConversation(null);
      }
    } finally {
      setDeleting(false);
      setToDelete(null);
    }
  };

  const lastUser = [...messages].reverse().find((m) => m.role === "user" && isSaved(m.id)) ?? null;
  const userText = (m: DisplayMessage) => m.blocks.map((b) => (b.type === "text" ? b.text : "")).join("");

  const regenerate = () => {
    if (lastUser) void send(userText(lastUser), lastUser.id);
  };

  const sendFeedback = (messageId: string, value: "up" | "down" | null) => {
    if (!activeId || !isSaved(messageId)) return;
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, feedback: value } : m)));
    void fetch(api(`/conversations/${activeId}/feedback`), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message_id: messageId, value }) }).catch(() => undefined);
  };

  const active = conversations.find((c) => c.id === activeId) ?? null;
  const empty = messages.length === 0 && !draft && !loading;

  const list = (
    <ConversationList
      conversations={conversations}
      activeId={activeId}
      onNew={() => void openConversation(null)}
      onSelect={(id) => void openConversation(id)}
      onRename={(id, title) => void patchConversation(id, { title })}
      onTogglePin={(id) => void patchConversation(id, { pinned: !conversations.find((c) => c.id === id)?.pinned })}
      onDelete={(id) => setToDelete(conversations.find((c) => c.id === id) ?? null)}
      basePath={basePath}
    />
  );

  return (
    <div className="flex h-screen w-full">
      {/* Conversas */}
      <aside className="hidden w-[272px] shrink-0 border-r border-border-primary p-4 lg:block">{list}</aside>
      {drawer && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="h-full w-[290px] border-r border-border-primary bg-background p-4">{list}</div>
          <button type="button" aria-label="Fechar conversas" className="flex-1 bg-black/60" onClick={() => setDrawer(false)} />
        </div>
      )}

      {/* Chat */}
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border-primary px-4 lg:px-8">
          <button type="button" onClick={() => setDrawer(true)} aria-label="Abrir conversas" className="flex h-8 w-8 items-center justify-center rounded-lg text-admin-text-hint hover:bg-white/5 hover:text-white lg:hidden">
            {drawer ? <FaXmark aria-hidden className="h-4 w-4" /> : <FaBars aria-hidden className="h-4 w-4" />}
          </button>
          <span className="flex items-center gap-2 text-[13px] font-medium uppercase tracking-[0.06em] text-secondary">
            <FaRobot aria-hidden className="h-3.5 w-3.5" /> Assistente
          </span>
          {active && <span className="truncate text-sm font-semibold text-white">· {active.title}</span>}
        </header>

        <div
          ref={scrollRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          }}
          className="min-h-0 flex-1 overflow-y-auto"
        >
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-8 lg:px-8">
            {!configured && (
              <p className="rounded-xl border border-admin-danger/40 px-4 py-3 text-sm text-admin-danger">
                A IA ainda não está configurada no servidor. Defina <code>ANTHROPIC_API_KEY</code> nas variáveis de ambiente.
              </p>
            )}
            {loading && <p className="text-sm text-admin-text-hint">Carregando conversa…</p>}
            {empty && (
              <div className="flex flex-col items-center gap-6 pt-[12vh] text-center">
                <h1 className="text-2xl font-semibold tracking-tight text-white">{firstName ? `Olá, ${firstName}. Como posso ajudar?` : "Como posso ajudar?"}</h1>
                <p className="max-w-md text-sm text-admin-text-description">Pergunte sobre leads, negociações, tarefas, receita e produtos. Eu consulto os dados do CRM e respondo.</p>
                <button
                  type="button"
                  disabled={!configured || streaming}
                  onClick={() => void send(BRIEFING)}
                  className="w-full max-w-xl rounded-xl border border-white/30 bg-admin-card px-4 py-3 text-left text-[13px] font-semibold text-white transition-colors hover:border-white/60 disabled:opacity-50"
                >
                  ☀ Briefing do dia
                  <span className="block text-[12px] font-medium text-admin-text-hint">Tarefas, negociações paradas, leads sem contato e prioridades de hoje.</span>
                </button>
                <div className="grid w-full max-w-xl gap-2 sm:grid-cols-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      disabled={!configured || streaming}
                      onClick={() => void send(s)}
                      className="rounded-xl border border-admin-card-border bg-admin-card px-4 py-3 text-left text-[13px] font-medium text-admin-text-label transition-colors hover:border-white/40 hover:text-white disabled:opacity-50"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m, i) => (
              <MessageView
                key={m.id}
                message={m}
                basePath={basePath}
                editing={editingId === m.id}
                onStartEdit={m.role === "user" && isSaved(m.id) && !streaming && activeId ? () => setEditingId(m.id) : undefined}
                onCancelEdit={() => setEditingId(null)}
                onSubmitEdit={(text) => void send(text, m.id)}
                onRegenerate={m.role === "assistant" && i === messages.length - 1 && lastUser && !streaming ? regenerate : undefined}
                onFeedback={m.role === "assistant" && isSaved(m.id) ? (v) => sendFeedback(m.id, v) : undefined}
              />
            ))}
            {draft && <MessageView message={draft} basePath={basePath} streaming />}
            {notice && <p className="rounded-xl border border-admin-danger/40 px-4 py-3 text-sm text-admin-danger">{notice}</p>}
          </div>
        </div>

        <div className="mx-auto w-full max-w-3xl shrink-0 px-4 pb-4 lg:px-8">
          <Composer
            strength={strength}
            onStrengthChange={setStrength}
            streaming={streaming}
            disabled={!configured || loading}
            usage={usage}
            onUsage={setUsage}
            basePath={basePath}
            onSend={(text) => void send(text)}
            onEditLast={lastUser && !streaming && activeId ? () => setEditingId(lastUser.id) : undefined}
            initialText={initialText}
            onStop={() => abortRef.current?.abort()}
            autoFocusKey={activeId ?? "new"}
          />
        </div>
      </section>

      {toDelete && (
        <ConfirmDialog
          title="Excluir conversa?"
          message={`"${toDelete.title}" e todas as mensagens serão excluídas. Isso não pode ser desfeito.`}
          confirmLabel="Excluir"
          tone="danger"
          busy={deleting}
          onConfirm={() => void confirmDelete()}
          onCancel={() => setToDelete(null)}
        />
      )}
    </div>
  );
}
