'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { RotateCcw, Send, Loader2, UserCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

interface Turn {
  role: 'user' | 'assistant';
  content: string;
  /** assistant-only: the agent signalled a human handoff on this turn. */
  handoff?: boolean;
}

/**
 * A rehearsal for the inbox.
 *
 * The framing matters more than the chrome: the person typing here is
 * playing the *customer*, and the reply they get back is exactly what a
 * customer would receive. Making that explicit is the difference between
 * someone testing the agent like an operator ("does this API work") and
 * testing it like a customer ("would I be happy with this answer").
 *
 * Stays mounted while the Setup tab is open — the page passes
 * `keepMounted` — so the loop of change a setting, come back and retry
 * doesn't throw the transcript away.
 */
export function AiPlayground({
  onGoToSetup,
  agent = null,
  onClearAgent,
}: {
  onGoToSetup?: () => void;
  /** A routed agent under test; null = the default agent. */
  agent?: { id: string; name: string } | null;
  onClearAgent?: () => void;
}) {
  const t = useTranslations('Agents.playground');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // A different agent is a different conversation.
  const agentId = agent?.id ?? null;
  useEffect(() => {
    setTurns([]);
  }, [agentId]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight });
  }, [turns, sending]);

  const send = async () => {
    const text = input.trim();
    if (!text || sending) return;

    const next: Turn[] = [...turns, { role: 'user', content: text }];
    setTurns(next);
    setInput('');
    setSending(true);
    try {
      const res = await fetch('/api/ai/playground', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Send only role+content — the server ignores anything else.
        body: JSON.stringify({
          agent_id: agent?.id,
          messages: next.map((turn) => ({
            role: turn.role,
            content: turn.content,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.code === 'ai_not_configured') {
          toast.error(t('notConfigured'));
        } else {
          toast.error(data.error ?? t('noReply'));
        }
        // Roll the unsent user turn back so the transcript stays clean.
        setTurns(turns);
        setInput(text);
        return;
      }
      setTurns([
        ...next,
        {
          role: 'assistant',
          content:
            typeof data.reply === 'string' && data.reply.trim()
              ? data.reply
              : '',
          handoff: Boolean(data.handoff),
        },
      ]);
    } catch {
      toast.error(t('unreachable'));
      setTurns(turns);
      setInput(text);
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <div className="flex h-[60vh] min-h-[420px] flex-col overflow-hidden rounded-2xl border border-border bg-card">
      {agent && (
        <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-5 py-2 text-sm">
          <span className="min-w-0 truncate">
            {t('testingAgent', { name: agent.name })}
          </span>
          <Button variant="ghost" size="sm" onClick={onClearAgent}>
            {t('useDefaultAgent')}
          </Button>
        </div>
      )}
      {/* Says who you are and what to type, then gets out of the way. */}
      <div className="flex items-center justify-between gap-4 border-b border-border px-5 py-3">
        <p className="min-w-0 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{t('youAre')}</span>{' '}
          {t('framing')}
        </p>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setTurns([])}
          disabled={turns.length === 0 || sending}
        >
          <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
          {t('reset')}
        </Button>
      </div>

      <div
        ref={scrollRef}
        role="log"
        aria-live="polite"
        aria-label={t('transcriptLabel')}
        className="flex-1 space-y-3 overflow-y-auto px-5 py-4"
      >
        {turns.length === 0 && !sending && (
          <div className="flex h-full max-w-[46ch] flex-col justify-center">
            <p className="text-base text-foreground">{t('emptyTitle')}</p>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {t('emptyDesc')}
            </p>
            {onGoToSetup && (
              <Button
                variant="link"
                size="sm"
                onClick={onGoToSetup}
                className="mt-2 h-auto self-start p-0 text-sm"
              >
                {t('goToSetup')}
              </Button>
            )}
          </div>
        )}

        {turns.map((turn, i) => (
          <div key={i} className="space-y-3">
            {turn.content && (
              <div
                className={cn(
                  'flex',
                  turn.role === 'user' ? 'justify-end' : 'justify-start',
                )}
              >
                <div
                  className={cn(
                    'max-w-[78%] whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-sm',
                    turn.role === 'user'
                      ? 'rounded-br-sm bg-primary text-primary-foreground'
                      : 'rounded-bl-sm bg-muted text-foreground',
                  )}
                >
                  {turn.content}
                </div>
              </div>
            )}

            {/* A handoff is a change of who owns the conversation, not a
                property of the reply — so it sits in the transcript flow as
                its own beat rather than as a footnote on the bubble. */}
            {turn.role === 'assistant' && turn.handoff && (
              <div className="flex items-center gap-3 py-1">
                <span className="h-px flex-1 bg-border" />
                <span className="flex items-center gap-1.5 text-xs text-status-warning">
                  <UserCheck className="h-3.5 w-3.5" />
                  {t('handoff')}
                </span>
                <span className="h-px flex-1 bg-border" />
              </div>
            )}
          </div>
        ))}

        {sending && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t('thinking')}
          </div>
        )}
      </div>

      <div className="flex items-end gap-2 border-t border-border px-4 py-3">
        <Textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={t('placeholder')}
          rows={1}
          aria-label={t('composerLabel')}
          className="min-h-0 flex-1 resize-none rounded-xl"
        />
        <Button
          size="icon"
          onClick={send}
          disabled={!input.trim() || sending}
          aria-label={t('sendLabel')}
        >
          {sending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4" />
          )}
        </Button>
      </div>
    </div>
  );
}
