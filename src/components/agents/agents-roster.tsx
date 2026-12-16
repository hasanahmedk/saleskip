'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { Loader2, Pencil, Play, Plus, Trash2 } from 'lucide-react';

import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { canEditSettings } from '@/lib/auth/roles';
import { isCompatibleProvider, type AiProvider } from '@/lib/ai/types';
import { AI_PROVIDER_DEFAULT_MODEL } from '@/lib/ai/defaults';
import {
  DEFAULT_LEAD_SETTINGS,
  sanitizeLeadSettings,
  type LeadCaptureSettings,
} from '@/lib/ai/lead';
import { McpAssign } from '@/components/agents/mcp-assign';
import { NumberAssign } from '@/components/agents/number-assign';
import { SpecialistAssign } from '@/components/agents/specialist-assign';
import { LeadCaptureFields } from '@/components/agents/lead-capture-fields';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface RosterAgent {
  id: string;
  name: string;
  description: string | null;
  provider: AiProvider;
  model: string;
  base_url: string | null;
  system_prompt: string | null;
  is_active: boolean;
  auto_reply_max_per_conversation: number;
  priority: number;
  rules: { keywords?: string[]; tag_ids?: string[] } | null;
  lead_capture?: unknown;
  mcp_server_ids?: string[];
  number_ids?: string[];
  role?: 'responder' | 'specialist';
  delegate_agent_ids?: string[];
  has_key: boolean;
}

interface TagOption {
  id: string;
  name: string;
}

interface Draft {
  id: string | null;
  name: string;
  description: string;
  provider: AiProvider;
  model: string;
  baseUrl: string;
  apiKey: string;
  systemPrompt: string;
  isActive: boolean;
  maxPer: number;
  priority: number;
  keywords: string;
  tagIds: string[];
  lead: LeadCaptureSettings;
  mcpIds: string[];
  numberIds: string[];
  role: 'responder' | 'specialist';
  delegateIds: string[];
  hasKey: boolean;
}

const EMPTY_DRAFT: Draft = {
  id: null,
  name: '',
  description: '',
  provider: 'openai',
  model: AI_PROVIDER_DEFAULT_MODEL.openai,
  baseUrl: '',
  apiKey: '',
  systemPrompt: '',
  isActive: true,
  maxPer: 3,
  priority: 100,
  keywords: '',
  tagIds: [],
  lead: DEFAULT_LEAD_SETTINGS,
  mcpIds: [],
  numberIds: [],
  role: 'responder',
  delegateIds: [],
  hasKey: false,
};

const PROVIDER_LABEL: Record<AiProvider, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic (Claude)',
  openai_compatible: 'OpenAI-compatible',
  anthropic_compatible: 'Anthropic-compatible',
};

function toDraft(a: RosterAgent): Draft {
  return {
    id: a.id,
    name: a.name,
    description: a.description ?? '',
    provider: a.provider,
    model: a.model,
    baseUrl: a.base_url ?? '',
    apiKey: '',
    systemPrompt: a.system_prompt ?? '',
    isActive: a.is_active,
    maxPer: a.auto_reply_max_per_conversation,
    priority: a.priority,
    keywords: (a.rules?.keywords ?? []).join(', '),
    tagIds: a.rules?.tag_ids ?? [],
    lead: sanitizeLeadSettings(a.lead_capture),
    mcpIds: a.mcp_server_ids ?? [],
    numberIds: a.number_ids ?? [],
    role: a.role ?? 'responder',
    delegateIds: a.delegate_agent_ids ?? [],
    hasKey: a.has_key,
  };
}

/**
 * The agent roster: extra agents beyond the default one in Setup. Each
 * has its own provider/model/key (including custom OpenAI- or
 * Anthropic-compatible endpoints), persona and routing rules. For every
 * inbound message the first active agent (lowest priority number) whose
 * rules match answers; the default agent is the fallback.
 */
export function AgentsRoster({
  onTry,
  testingId,
  editingId,
  onEditingChange,
}: {
  onTry: (agent: RosterAgent) => void;
  testingId: string | null;
  /** Agent being edited, 'new' for a fresh one, null for the list. */
  editingId: string | null;
  onEditingChange: (id: string | null) => void;
}) {
  const t = useTranslations('Agents.roster');
  const { accountId, accountRole } = useAuth();
  const canEdit = accountRole ? canEditSettings(accountRole) : false;

  const [agents, setAgents] = useState<RosterAgent[] | null>(null);
  const [tags, setTags] = useState<TagOption[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<RosterAgent | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/ai/agents', { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      setAgents(res.ok ? (json.agents ?? []) : []);
    } catch {
      setAgents([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, accountId]);

  useEffect(() => {
    if (!accountId) return;
    const supabase = createClient();
    void supabase
      .from('tags')
      .select('id, name')
      .eq('account_id', accountId)
      .order('name')
      .then(({ data }) => setTags((data as TagOption[] | null) ?? []));
  }, [accountId]);

  // The editor is addressable by URL, so the draft is rebuilt from
  // `editingId` rather than from whichever button happened to be clicked.
  // A refresh, a bookmark and the back button all land on the same editor.
  useEffect(() => {
    if (!editingId) {
      setDraft(null);
      return;
    }
    if (editingId === 'new') {
      setDraft({ ...EMPTY_DRAFT });
      return;
    }
    const agent = agents?.find((x) => x.id === editingId);
    if (agent) setDraft(toDraft(agent));
  }, [editingId, agents]);

  const tagName = (id: string) => tags.find((x) => x.id === id)?.name ?? id;

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((d) => (d ? { ...d, [key]: value } : d));

  const changeProvider = (next: AiProvider) =>
    setDraft((d) => {
      if (!d) return d;
      const wasDefault =
        !d.model.trim() ||
        Object.values(AI_PROVIDER_DEFAULT_MODEL).includes(d.model);
      return {
        ...d,
        provider: next,
        model: wasDefault
          ? isCompatibleProvider(next)
            ? ''
            : AI_PROVIDER_DEFAULT_MODEL[next]
          : d.model,
      };
    });

  const save = async () => {
    if (!draft) return;
    if (!draft.name.trim()) return toast.error(t('nameRequired'));
    if (!draft.model.trim()) return toast.error(t('modelRequired'));
    if (isCompatibleProvider(draft.provider) && !draft.baseUrl.trim())
      return toast.error(t('baseUrlRequired'));
    if (!draft.id && !draft.apiKey.trim()) return toast.error(t('keyRequired'));

    setSaving(true);
    try {
      const body = {
        name: draft.name,
        description: draft.description,
        provider: draft.provider,
        model: draft.model,
        base_url: isCompatibleProvider(draft.provider) ? draft.baseUrl : null,
        api_key: draft.apiKey.trim() || undefined,
        system_prompt: draft.systemPrompt,
        is_active: draft.isActive,
        auto_reply_max_per_conversation: draft.maxPer,
        priority: draft.priority,
        lead_capture: draft.lead,
        mcp_server_ids: draft.mcpIds,
        number_ids: draft.numberIds,
        role: draft.role,
        delegate_agent_ids:
          draft.role === 'specialist' ? [] : draft.delegateIds,
        rules: {
          keywords: draft.keywords
            .split(/[,\n]/)
            .map((k) => k.trim())
            .filter(Boolean),
          tag_ids: draft.tagIds,
        },
      };
      const res = await fetch(
        draft.id ? `/api/ai/agents/${draft.id}` : '/api/ai/agents',
        {
          method: draft.id ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error ?? t('saveFailed'));
        return;
      }
      toast.success(t('saved'));
      onEditingChange(null);
      await load();
    } catch {
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      const res = await fetch(`/api/ai/agents/${deleting.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error();
      toast.success(t('deleted'));
      setDeleting(null);
      await load();
    } catch {
      toast.error(t('deleteFailed'));
    }
  };

  const toggleTag = (id: string) =>
    setDraft((d) =>
      d
        ? {
            ...d,
            tagIds: d.tagIds.includes(id)
              ? d.tagIds.filter((x) => x !== id)
              : [...d.tagIds, id],
          }
        : d
    );

  return (
    <div className="space-y-4">
      {!draft && (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <p className="text-body-2-regular text-text-secondary max-w-[62ch]">
              {t('intro')}
            </p>
            {canEdit && (
              <Button onClick={() => onEditingChange('new')}>
                <Plus className="size-4" />
                {t('newAgent')}
              </Button>
            )}
          </div>

          {agents === null ? (
            <div className="text-text-secondary flex items-center gap-2 py-8 text-sm">
              <Loader2 className="size-4 animate-spin" />
              {t('loading')}
            </div>
          ) : agents.length === 0 ? (
            <div className="border-border-button-default rounded-2xl border border-dashed p-8 text-center">
              <p className="text-body-medium text-text-primary">
                {t('emptyTitle')}
              </p>
              <p className="text-body-2-regular text-text-secondary mx-auto mt-1 max-w-md">
                {t('emptyBody')}
              </p>
            </div>
          ) : (
            <div className="space-y-8">
              {(['responder', 'specialist'] as const).map((role) => {
                const group = agents.filter(
                  (a) => (a.role ?? 'responder') === role
                );
                if (group.length === 0) return null;
                return (
                  <section key={role} className="space-y-3">
                    <div>
                      <h3 className="text-headline-semibold text-text-primary">
                        {t(
                          role === 'responder'
                            ? 'groupResponders'
                            : 'groupSpecialists'
                        )}
                      </h3>
                      <p className="text-body-2-regular text-text-secondary">
                        {t(
                          role === 'responder'
                            ? 'groupRespondersHint'
                            : 'groupSpecialistsHint'
                        )}
                      </p>
                    </div>
                    <ul className="grid gap-4 @3xl:grid-cols-2 @[88rem]:grid-cols-3">
                      {group.map((a) => {
                        const keywords = a.rules?.keywords ?? [];
                        const tagIds = a.rules?.tag_ids ?? [];
                        return (
                          <li
                            key={a.id}
                            className="bg-background-secondary-default border-border-button-default flex flex-col overflow-hidden rounded-2xl border"
                          >
                            <div className="flex flex-1 flex-col gap-3 p-5">
                              <div className="flex items-start gap-3">
                                <span
                                  aria-hidden
                                  className="bg-primary-soft text-primary flex size-10 shrink-0 items-center justify-center rounded-xl text-base font-semibold"
                                >
                                  {a.name.charAt(0).toUpperCase()}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <h4 className="text-body-bold text-text-primary truncate">
                                    {a.name}
                                  </h4>
                                  <p className="text-caption-1-regular text-text-secondary flex items-center gap-1.5">
                                    <span
                                      className={
                                        a.is_active
                                          ? 'bg-status-good size-2 rounded-full'
                                          : 'bg-muted-foreground/40 size-2 rounded-full'
                                      }
                                    />
                                    {a.is_active ? t('active') : t('paused')}
                                    {role === 'responder' && (
                                      <span className="text-text-tertiary">
                                        ·{' '}
                                        {t('priorityShort', { n: a.priority })}
                                      </span>
                                    )}
                                  </p>
                                </div>
                              </div>

                              {a.description && (
                                <p className="text-body-2-regular text-text-secondary line-clamp-3">
                                  {a.description}
                                </p>
                              )}

                              <p className="text-caption-1-regular text-text-secondary font-mono break-all select-text">
                                {PROVIDER_LABEL[a.provider]} · {a.model}
                              </p>

                              {role === 'responder' && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {keywords.length === 0 &&
                                  tagIds.length === 0 ? (
                                    <span className="text-caption-1-regular text-text-tertiary">
                                      {t('catchAll')}
                                    </span>
                                  ) : (
                                    <>
                                      {keywords.map((k) => (
                                        <Badge key={`k-${k}`} variant="outline">
                                          “{k}”
                                        </Badge>
                                      ))}
                                      {tagIds.map((id) => (
                                        <Badge
                                          key={`t-${id}`}
                                          variant="outline"
                                        >
                                          #{tagName(id)}
                                        </Badge>
                                      ))}
                                    </>
                                  )}
                                  {sanitizeLeadSettings(a.lead_capture)
                                    .enabled && (
                                    <Badge variant="secondary">
                                      {t('capturesLeads')}
                                    </Badge>
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="border-border-button-default flex items-center gap-2 border-t px-5 py-3">
                              <Button
                                size="sm"
                                variant={
                                  testingId === a.id ? 'default' : 'outline'
                                }
                                onClick={() => onTry(a)}
                              >
                                <Play className="size-3.5" />
                                {t('try')}
                              </Button>
                              {canEdit && (
                                <>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => onEditingChange(a.id)}
                                  >
                                    <Pencil className="size-3.5" />
                                    {t('edit')}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="ms-auto"
                                    onClick={() => setDeleting(a)}
                                    aria-label={t('delete')}
                                  >
                                    <Trash2 className="size-3.5" />
                                  </Button>
                                </>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Editor. Addressable by URL, so it replaces the list instead of
          opening over it — a refresh, a bookmark and the back button all
          land back here. */}
      {draft && (
        <div className="space-y-6">
          <div className="flex flex-col gap-1">
            <h2 className="text-title-3-semibold text-foreground">
              {draft.id ? t('editTitle') : t('newTitle')}
            </h2>
            <p className="text-muted-foreground max-w-[62ch] text-sm">
              {t('editorDesc')}
            </p>
          </div>

          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="ag-name">{t('name')}</Label>
                <Input
                  id="ag-name"
                  value={draft.name}
                  maxLength={80}
                  placeholder={t('namePlaceholder')}
                  onChange={(e) => set('name', e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ag-prio">{t('priority')}</Label>
                <Input
                  id="ag-prio"
                  type="number"
                  min={0}
                  max={1000}
                  value={draft.priority}
                  onChange={(e) => set('priority', Number(e.target.value))}
                />
                <p className="text-muted-foreground text-xs">
                  {t('priorityHint')}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="ag-desc">{t('description')}</Label>
              <Input
                id="ag-desc"
                value={draft.description}
                maxLength={300}
                placeholder={t('descriptionPlaceholder')}
                onChange={(e) => set('description', e.target.value)}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>{t('provider')}</Label>
                <Select
                  value={draft.provider}
                  onValueChange={(v) => changeProvider(v as AiProvider)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="openai">OpenAI</SelectItem>
                    <SelectItem value="anthropic">
                      Anthropic (Claude)
                    </SelectItem>
                    <SelectItem value="openai_compatible">
                      {t('openaiCompatible')}
                    </SelectItem>
                    <SelectItem value="anthropic_compatible">
                      {t('anthropicCompatible')}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="ag-model">{t('model')}</Label>
                <Input
                  id="ag-model"
                  value={draft.model}
                  placeholder={AI_PROVIDER_DEFAULT_MODEL[draft.provider]}
                  onChange={(e) => set('model', e.target.value)}
                />
              </div>
            </div>

            {isCompatibleProvider(draft.provider) && (
              <div className="space-y-2">
                <Label htmlFor="ag-url">{t('baseUrl')}</Label>
                <Input
                  id="ag-url"
                  value={draft.baseUrl}
                  autoComplete="off"
                  placeholder="https://gateway.example.com/v1"
                  onChange={(e) => set('baseUrl', e.target.value)}
                />
                <p className="text-muted-foreground text-xs">
                  {draft.provider === 'anthropic_compatible'
                    ? t('baseUrlHintAnthropic')
                    : t('baseUrlHintOpenai')}
                </p>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="ag-key">{t('apiKey')}</Label>
              <Input
                id="ag-key"
                type="password"
                autoComplete="off"
                value={draft.apiKey}
                placeholder={draft.hasKey ? t('keySaved') : t('keyPlaceholder')}
                onChange={(e) => set('apiKey', e.target.value)}
              />
              <p className="text-muted-foreground text-xs">
                {draft.hasKey ? t('keySavedHint') : t('keyHint')}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="ag-prompt">{t('systemPrompt')}</Label>
              <Textarea
                id="ag-prompt"
                rows={5}
                value={draft.systemPrompt}
                placeholder={t('systemPromptPlaceholder')}
                onChange={(e) => set('systemPrompt', e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label>{t('roleLabel')}</Label>
              <div className="grid gap-2 sm:grid-cols-2">
                {(['responder', 'specialist'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={draft.role === r}
                    onClick={() => set('role', r)}
                    className={
                      draft.role === r
                        ? 'border-primary bg-background-secondary-hover rounded-xl border p-3 text-start'
                        : 'border-border-button-default hover:bg-background-secondary-hover rounded-xl border p-3 text-start'
                    }
                  >
                    <span className="text-body-medium text-text-primary block">
                      {t(
                        r === 'responder' ? 'roleResponder' : 'roleSpecialist'
                      )}
                    </span>
                    <span className="text-muted-foreground block text-xs">
                      {t(
                        r === 'responder'
                          ? 'roleResponderHint'
                          : 'roleSpecialistHint'
                      )}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {draft.role === 'responder' && (
              <div className="border-border-button-default space-y-3 rounded-xl border p-3">
                <div>
                  <p className="text-body-medium text-text-primary">
                    {t('rulesTitle')}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {t('rulesHint')}
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ag-kw">{t('keywords')}</Label>
                  <Input
                    id="ag-kw"
                    value={draft.keywords}
                    placeholder={t('keywordsPlaceholder')}
                    onChange={(e) => set('keywords', e.target.value)}
                  />
                </div>
                {tags.length > 0 && (
                  <div className="space-y-2">
                    <Label>{t('tags')}</Label>
                    <div className="flex flex-wrap gap-1.5">
                      {tags.map((tag) => {
                        const on = draft.tagIds.includes(tag.id);
                        return (
                          <button
                            key={tag.id}
                            type="button"
                            aria-pressed={on}
                            onClick={() => toggleTag(tag.id)}
                            className={
                              on
                                ? 'bg-primary text-primary-foreground rounded-full px-2.5 py-1 text-xs'
                                : 'border-border-button-default text-text-secondary hover:bg-background-secondary-hover rounded-full border px-2.5 py-1 text-xs'
                            }
                          >
                            #{tag.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {draft.role === 'responder' && (
              <NumberAssign
                value={draft.numberIds}
                onChange={(ids) => set('numberIds', ids)}
              />
            )}

            <McpAssign
              value={draft.mcpIds}
              onChange={(ids) => set('mcpIds', ids)}
            />

            {draft.role === 'responder' && (
              <>
                <SpecialistAssign
                  value={draft.delegateIds}
                  onChange={(ids) => set('delegateIds', ids)}
                  excludeId={draft.id ?? undefined}
                />
                <LeadCaptureFields
                  value={draft.lead}
                  onChange={(lead) => set('lead', lead)}
                />
              </>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              {draft.role === 'responder' && (
                <div className="space-y-2">
                  <Label htmlFor="ag-max">{t('maxReplies')}</Label>
                  <Input
                    id="ag-max"
                    type="number"
                    min={1}
                    max={20}
                    value={draft.maxPer}
                    onChange={(e) => set('maxPer', Number(e.target.value))}
                  />
                </div>
              )}
              <div className="flex items-end justify-between gap-3 pb-1.5">
                <Label htmlFor="ag-active">{t('activeLabel')}</Label>
                <Switch
                  id="ag-active"
                  checked={draft.isActive}
                  onCheckedChange={(v) => set('isActive', v)}
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => onEditingChange(null)}
              disabled={saving}
            >
              {t('cancel')}
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" />}
              {saving ? t('saving') : t('save')}
            </Button>
          </div>
        </div>
      )}

      {/* Delete confirm */}
      <Dialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t('deleteTitle', { name: deleting?.name ?? '' })}
            </DialogTitle>
            <DialogDescription>{t('deleteDesc')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              {t('cancel')}
            </Button>
            <Button onClick={remove}>{t('delete')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
