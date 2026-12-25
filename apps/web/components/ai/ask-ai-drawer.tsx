"use client";

/**
 * The CRM assistant panel.
 *
 * Talks to `POST /api/v1/ai/chat` on the FastAPI backend, not to a model provider. Two things
 * changed from the previous version and both matter:
 *
 *  - It no longer sends CRM data. The old drawer posted a `contextData` blob that the server
 *    pasted into the system prompt, which let the client choose what the model saw. The backend
 *    now reads the CRM itself through the caller's own RLS-scoped connection.
 *  - It no longer uses the Vercel AI SDK. The app had `@ai-sdk/react@4` talking to a route built
 *    on `ai@3`, a mismatch papered over with `// @ts-nocheck`. Parsing the stream directly is a
 *    few more lines and removes three dependencies plus the version coupling.
 */

import { Bot, Send, Sparkles } from "lucide-react";
import { Button, Input, Sheet, SheetContent, SheetDescription, SheetTitle, cn, enter } from "@dracara/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, apiStream } from "@/lib/api";

type Message = { id: string; role: "user" | "assistant"; content: string };
type ChatFrame = { delta?: string; error?: string };

const SUGGESTIONS = [
  "Which deals are stalling?",
  "What should I follow up on today?",
  "Summarise my pipeline by stage",
];

export function AskAiDrawer({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isLoading]);

  // Abandon an in-flight answer when the drawer closes, so a long reply does not keep streaming
  // into a panel nobody is looking at.
  useEffect(() => {
    if (!open) abortRef.current?.abort();
  }, [open]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const send = useCallback(
    async (question: string) => {
      const trimmed = question.trim();
      if (!trimmed || isLoading) return;

      const history = [...messages, { id: crypto.randomUUID(), role: "user" as const, content: trimmed }];
      const replyId = crypto.randomUUID();
      setMessages([...history, { id: replyId, role: "assistant", content: "" }]);
      setInput("");
      setIsLoading(true);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const stream = apiStream<ChatFrame>("/ai/chat", {
          method: "POST",
          signal: controller.signal,
          body: JSON.stringify({
            messages: history.map(({ role, content }) => ({ role, content })),
          }),
        });

        for await (const frame of stream) {
          if (frame.error) {
            setMessages((current) =>
              current.map((m) => (m.id === replyId ? { ...m, content: frame.error! } : m)),
            );
            break;
          }
          if (frame.delta) {
            setMessages((current) =>
              current.map((m) =>
                m.id === replyId ? { ...m, content: m.content + frame.delta } : m,
              ),
            );
          }
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        // ApiError carries the backend's problem-details `detail`, which is written for a human --
        // a 501 here says exactly which environment variables are missing, for instance.
        const detail =
          err instanceof ApiError
            ? err.message
            : "The assistant is unavailable right now. Please try again.";
        setMessages((current) =>
          current.map((m) => (m.id === replyId ? { ...m, content: detail } : m)),
        );
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        setIsLoading(false);
      }
    },
    [isLoading, messages],
  );

  // The same panel as everywhere else. The one that stood here was drawn by hand: Escape did not
  // close it, the Tab key walked off into the page behind it, and it went away without moving.
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-[420px]">
        <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
          <div className="grid h-9 w-9 place-items-center rounded-full bg-[#0B7FB3]/10 text-[#0B7FB3]">
            <Sparkles className="h-4 w-4" aria-hidden />
          </div>
          <div>
            <SheetTitle className="text-sm font-semibold">Ask AI</SheetTitle>
            <SheetDescription className="text-xs">Reads only what you can see</SheetDescription>
          </div>
        </div>

        {/* Messages */}
        <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto p-4" aria-live="polite">
          {messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center space-y-4 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted/50">
                <Sparkles className="h-6 w-6 text-muted-foreground" />
              </div>
              <p className="max-w-[250px] text-sm text-muted-foreground">
                Ask about your pipeline, leads or deals.
              </p>
              <div className="flex flex-col gap-2 pt-2">
                {SUGGESTIONS.map((suggestion) => (
                  <Button key={suggestion} type="button" variant="outline" size="sm" onClick={() => void send(suggestion)}>
                    {suggestion}
                  </Button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={cn("flex gap-2.5", enter, m.role === "user" && "flex-row-reverse")}
              >
                {m.role === "user" ? null : (
                  <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                    <Bot className="h-4 w-4" aria-hidden />
                  </div>
                )}
                <div
                  className={cn(
                    "max-w-[82%] break-words rounded-2xl px-3.5 py-2.5 text-sm",
                    m.role === "user"
                      ? "rounded-br-md bg-primary text-primary-foreground"
                      : "rounded-bl-md bg-muted/60 text-foreground",
                  )}
                >
                  {m.content ? (
                    <p className="whitespace-pre-wrap leading-relaxed">{m.content}</p>
                  ) : (
                    <div className="flex gap-1 py-1" aria-label="Thinking">
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/40" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/40 [animation-delay:0.2s]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/40 [animation-delay:0.4s]" />
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Input */}
        <div className="border-t border-border bg-card/50 p-4 backdrop-blur">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send(input);
            }}
            className="relative flex items-center"
          >
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about your deals…"
              aria-label="Your question"
              className="h-11 rounded-full bg-card pr-12"
            />
            <Button
              type="submit"
              size="icon"
              aria-label="Send"
              disabled={!input.trim() || isLoading}
              className="absolute right-1.5 h-8 w-8"
            >
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </div>
      </SheetContent>
    </Sheet>
  );
}
