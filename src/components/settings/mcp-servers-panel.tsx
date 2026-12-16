'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { KeyRound, Loader2, Pencil, Plug, Plus, ShieldCheck, Trash2 } from 'lucide-react';

import { useAuth } from '@/hooks/use-auth';
import { canEditSettings } from '@/lib/auth/roles';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { SettingsPanel } from './settings-panel';
import { McpLogo, imageToIcon } from './mcp-logo';

interface McpServer {
  id: string;
  name: string;
  url: string;
  header_name: string | null;
  has_secret: boolean;
  is_active: boolean;
  auth_type: 'header' | 'oauth';
  oauth_status: 'none' | 'pending' | 'connected';
  icon: string | null;
}

interface Draft {
  id: string | null;
  name: string;
  url: string;
  headerName: string;
  headerValue: string;
  hasSecret: boolean;
  isActive: boolean;
  authType: 'header' | 'oauth';
  oauthStatus: 'none' | 'pending' | 'connected';
  /** Custom logo; null = the site's own icon. */
  icon: string | null;
}

const EMPTY: Draft = {
  id: null,
  name: '',
  url: '',
  headerName: '',
  headerValue: '',
  hasSecret: false,
  isActive: true,
  authType: 'header',
  oauthStatus: 'none',
  icon: null,
};

/**
 * Account-wide MCP servers. Agents don't own servers: they are assigned
 * from the agent editor (and the default agent in Agents → Setup), so one
 * server can serve several agents and each agent only sees what it was given.
 */
export function McpServersPanel() {
  const t = useTranslations('Settings.mcp');
  const { accountRole } = useAuth();
  const canEdit = !!accountRole && canEditSettings(accountRole);

  const [servers, setServers] = useState<McpServer[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const logoInput = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [tools, setTools] = useState<string[] | null>(null);
  const [removing, setRemoving] = useState<McpServer | null>(null);
  const [connecting, setConnecting] = useState<string | null>(null);
  const searchParams = useSearchParams();

  // Back from the server's sign-in page.
  const oauthResult = searchParams.get('oauth');
  useEffect(() => {
    if (oauthResult === 'ok') toast.success(t('oauthConnected'));
    else if (oauthResult === 'error') toast.error(t('oauthFailed'));
  }, [oauthResult, t]);

  async function connect(id: string) {
    setConnecting(id);
    try {
      const res = await fetch(`/api/ai/mcp-servers/${id}/oauth/start`, {
        method: 'POST',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.url) {
        toast.error(json.error ?? t('oauthFailed'));
        return;
      }
      window.location.href = json.url;
    } finally {
      setConnecting(null);
    }
  }

  const load = useCallback(async () => {
    const res = await fetch('/api/ai/mcp-servers', { cache: 'no-store' });
    const json = await res.json().catch(() => ({}));
    setServers(res.ok ? (json.servers ?? []) : []);
  }, []);

  useEffect(() => {
    if (canEdit) void load();
    else setServers([]);
  }, [canEdit, load]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) =>
    setDraft((d) => (d ? { ...d, [k]: v } : d));

  const open = (s?: McpServer) => {
    setTools(null);
    setDraft(
      s
        ? {
            id: s.id,
            name: s.name,
            url: s.url,
            headerName: s.header_name ?? '',
            headerValue: '',
            hasSecret: s.has_secret,
            isActive: s.is_active,
            authType: s.auth_type,
            oauthStatus: s.oauth_status,
            icon: s.icon,
          }
        : EMPTY,
    );
  };

  async function test() {
    if (!draft) return;
    if (!draft.url.trim()) return toast.error(t('urlRequired'));
    if (draft.authType === 'oauth' && draft.oauthStatus !== 'connected')
      return toast.error(t('connectFirst'));
    setTesting(true);
    setTools(null);
    try {
      const res = await fetch('/api/ai/mcp-servers/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: draft.url,
          header_name: draft.headerName,
          header_value: draft.headerValue,
          server_id: draft.id,
          auth_type: draft.authType,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(json.error ?? t('testFailed'));
      const names = (json.tools as { name: string }[]).map((x) => x.name);
      setTools(names);
      toast.success(t('testOk', { count: names.length }));
    } catch {
      toast.error(t('testFailed'));
    } finally {
      setTesting(false);
    }
  }

  async function save() {
    if (!draft) return;
    if (!draft.url.trim()) return toast.error(t('urlRequired'));
    setSaving(true);
    try {
      const res = await fetch(
        draft.id ? `/api/ai/mcp-servers/${draft.id}` : '/api/ai/mcp-servers',
        {
          method: draft.id ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: draft.name,
            url: draft.url,
            header_name: draft.headerName,
            header_value: draft.headerValue || undefined,
            is_active: draft.isActive,
            auth_type: draft.authType,
            icon: draft.icon,
          }),
        },
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(json.error ?? t('saveFailed'));
      toast.success(t('saved'));
      setDraft(null);
      await load();
      // New OAuth servers (or a changed address) still need signing in.
      const id = (draft.id ?? json.id) as string | undefined;
      if (
        draft.authType === 'oauth' &&
        id &&
        (!draft.id || draft.oauthStatus !== 'connected')
      ) {
        await connect(id);
      }
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!removing) return;
    const res = await fetch(`/api/ai/mcp-servers/${removing.id}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      toast.error(t('deleteFailed'));
      return;
    }
    toast.success(t('deleted'));
    setRemoving(null);
    await load();
  }

  return (
    <SettingsPanel
      title={t('title')}
      description={t('description')}
      layout="stack"
      action={
        canEdit ? (
          <Button onClick={() => open()}>
            <Plus className="size-4" />
            {t('add')}
          </Button>
        ) : undefined
      }
    >
      {!canEdit ? (
        <p className="text-sm text-muted-foreground">{t('adminOnly')}</p>
      ) : servers === null ? (
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      ) : servers.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border-button-default p-8 text-center">
          <Plug className="mx-auto mb-3 size-5 text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">{t('emptyTitle')}</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            {t('emptyBody')}
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-border-button-default overflow-hidden rounded-2xl border border-border-button-default bg-background-secondary-default">
          {servers.map((s) => (
            <li key={s.id} className="flex items-center gap-3 p-4">
              <McpLogo icon={s.icon} url={s.url} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">
                  {s.name}
                  {!s.is_active && (
                    <span className="ms-2 text-xs font-normal text-muted-foreground">
                      {t('paused')}
                    </span>
                  )}
                </p>
                <p className="truncate text-xs text-muted-foreground">{s.url}</p>
              </div>
              {s.auth_type === 'oauth' &&
                (s.oauth_status === 'connected' ? (
                  <span className="inline-flex items-center gap-1 text-xs text-status-good">
                    <ShieldCheck className="size-3.5" />
                    {t('signedIn')}
                  </span>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={connecting === s.id}
                    onClick={() => void connect(s.id)}
                  >
                    {connecting === s.id ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <KeyRound className="size-4" />
                    )}
                    {t('signIn')}
                  </Button>
                ))}
              <Button variant="ghost" size="sm" onClick={() => open(s)}>
                <Pencil className="size-4" />
                {t('edit')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setRemoving(s)}
                aria-label={t('delete')}
              >
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={!!draft} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent className="sm:max-w-lg">
          {draft && (
            <>
              <DialogHeader>
                <DialogTitle>{draft.id ? t('editTitle') : t('newTitle')}</DialogTitle>
                <DialogDescription>{t('editorDesc')}</DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label>{t('logo')}</Label>
                  <div className="flex items-center gap-3">
                    <McpLogo icon={draft.icon} url={draft.url} className="size-12" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => logoInput.current?.click()}
                        >
                          {t('logoChange')}
                        </Button>
                        {draft.icon && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => set('icon', null)}
                          >
                            {t('logoReset')}
                          </Button>
                        )}
                      </div>
                      {!draft.icon && (
                        <p className="text-muted-foreground mt-1 text-xs">
                          {t('logoHint')}
                        </p>
                      )}
                    </div>
                    <input
                      ref={logoInput}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (!f) return;
                        try {
                          set('icon', await imageToIcon(f));
                        } catch {
                          toast.error(t('logoReadFailed'));
                        }
                      }}
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="mcp-name">{t('name')}</Label>
                  <Input
                    id="mcp-name"
                    value={draft.name}
                    placeholder={t('namePlaceholder')}
                    onChange={(e) => set('name', e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="mcp-url">{t('url')}</Label>
                  <Input
                    id="mcp-url"
                    value={draft.url}
                    placeholder="https://mcp.example.com/mcp"
                    onChange={(e) => set('url', e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>{t('authMethod')}</Label>
                  <div
                    role="radiogroup"
                    aria-label={t('authMethod')}
                    className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1"
                  >
                    {(['header', 'oauth'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        role="radio"
                        aria-checked={draft.authType === m}
                        onClick={() => set('authType', m)}
                        className={
                          draft.authType === m
                            ? 'rounded-lg bg-background px-3 py-1.5 text-sm font-medium text-foreground shadow-sm'
                            : 'rounded-lg px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground'
                        }
                      >
                        {t(m === 'header' ? 'methodHeader' : 'methodOauth')}
                      </button>
                    ))}
                  </div>
                  {draft.authType === 'oauth' && (
                    <p className="text-xs text-muted-foreground">{t('oauthHint')}</p>
                  )}
                </div>
                {draft.authType === 'header' && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="mcp-hn">{t('headerName')}</Label>
                    <Input
                      id="mcp-hn"
                      value={draft.headerName}
                      placeholder="Authorization"
                      onChange={(e) => set('headerName', e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="mcp-hv">{t('headerValue')}</Label>
                    <Input
                      id="mcp-hv"
                      type="password"
                      autoComplete="off"
                      value={draft.headerValue}
                      placeholder={draft.hasSecret ? t('secretKept') : 'Bearer …'}
                      onChange={(e) => set('headerValue', e.target.value)}
                    />
                  </div>
                </div>
                )}
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="mcp-active">{t('activeLabel')}</Label>
                  <Switch
                    id="mcp-active"
                    checked={draft.isActive}
                    onCheckedChange={(v) => set('isActive', v)}
                  />
                </div>
                {tools && (
                  <p className="text-xs text-muted-foreground">
                    {tools.length > 0 ? tools.join(', ') : t('noTools')}
                  </p>
                )}
              </div>
              <DialogFooter className="sm:justify-between">
                <Button variant="outline" onClick={() => void test()} disabled={testing}>
                  {testing ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Plug className="size-4" />
                  )}
                  {t('test')}
                </Button>
                <div className="flex gap-2">
                  <Button variant="ghost" onClick={() => setDraft(null)}>
                    {t('cancel')}
                  </Button>
                  <Button onClick={() => void save()} disabled={saving}>
                    {saving && <Loader2 className="size-4 animate-spin" />}
                    {t('save')}
                  </Button>
                </div>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('deleteTitle', { name: removing?.name ?? '' })}</DialogTitle>
            <DialogDescription>{t('deleteBody')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRemoving(null)}>
              {t('cancel')}
            </Button>
            <Button variant="destructive" onClick={() => void remove()}>
              {t('delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SettingsPanel>
  );
}
