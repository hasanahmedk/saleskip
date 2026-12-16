'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { toast } from 'sonner';
import {
  Eye,
  EyeOff,
  Copy,
  CheckCircle2,
  XCircle,
  Loader2,
  ExternalLink,
  Zap,
  AlertTriangle,
  RotateCcw,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Switch } from '@/components/ui/switch';
import { SettingsPanel } from './settings-panel';
import { WhatsAppTestGuide } from './whatsapp-test-guide';
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from '@/components/ui/accordion';
import type { WhatsAppConfig as WhatsAppConfigType } from '@/types';

const MASKED_TOKEN = '••••••••••••••••';

type ConnectionStatus = 'connected' | 'disconnected' | 'unknown';
type ResetReason = 'token_corrupted' | 'meta_api_error' | null;

// Meta ids are decimal digit strings — mirrors the server-side check in
// POST /api/whatsapp/config so the obvious paste mistakes get a named
// field before a round-trip.
const META_ID_RE = /^\d+$/;

// `meta` object the config route attaches to every failed Meta call
// (issue #505): what a user quotes to Meta support.
type MetaErrorMeta = {
  code: number | null;
  subcode: number | null;
  fbtrace_id: string | null;
  step: string;
  field?: string | null;
  message?: string | null;
};
type MetaFailure = { message: string; meta: MetaErrorMeta | null };
type WabaSubscription = {
  checked: boolean;
  subscribed: boolean | null;
  app_id_match: boolean | null;
  error?: string;
};

type NumberRow = {
  id: string;
  label: string | null;
  is_default: boolean;
  phone_number_id: string;
  status: 'connected' | 'disconnected';
};

const MAX_NUMBERS = 10;

export function WhatsAppConfig() {
  const t = useTranslations('Settings.whatsapp');
  const supabase = createClient();
  // After multi-user, whatsapp_config is one-row-per-account, not
  // one-row-per-user. We pull `accountId` straight off the auth
  // context and key every read off it — so a teammate who just
  // joined an account sees the inviter's saved config without
  // having to re-enter anything.
  const {
    user,
    accountId,
    loading: authLoading,
    profileLoading,
    canEditSettings,
  } = useAuth();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [config, setConfig] = useState<WhatsAppConfigType | null>(null);
  // Every number on the account; `config` is the one being edited.
  const [numbers, setNumbers] = useState<NumberRow[]>([]);
  const [numberLabel, setNumberLabel] = useState('');
  const [busyNumber, setBusyNumber] = useState(false);
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>('unknown');
  const [resetReason, setResetReason] = useState<ResetReason>(null);
  const [statusMessage, setStatusMessage] = useState<string>('');
  // Structured details of the last failed Meta call (health check or
  // save) — rendered as small muted text under the actionable message.
  const [statusMeta, setStatusMeta] = useState<MetaErrorMeta | null>(null);
  const [saveFailure, setSaveFailure] = useState<MetaFailure | null>(null);
  const [wabaSubscription, setWabaSubscription] =
    useState<WabaSubscription | null>(null);
  // Guards against re-hydrating the form when the load effect below
  // re-runs for reasons unrelated to actually switching accounts —
  // e.g. Supabase's onAuthStateChange fires a token refresh (new
  // `user` object, profileLoading flips true/false) when the browser
  // tab regains focus. Without this, that churn calls fetchConfig()
  // again and overwrites whatever the user typed but hadn't saved yet.
  const loadedAccountIdRef = useRef<string | null>(null);

  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [wabaId, setWabaId] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [verifyToken, setVerifyToken] = useState('');
  const [appId, setAppId] = useState('');
  const [appSecret, setAppSecret] = useState('');
  const [appSecretEdited, setAppSecretEdited] = useState(false);
  const [pin, setPin] = useState('');
  const [tokenEdited, setTokenEdited] = useState(false);
  const [verifyEdited, setVerifyEdited] = useState(false);

  // Inbound-media mirror (issue #466). Unlike everything else on this
  // page it is NOT part of handleSave: that path insists on re-entering
  // the access token so it can re-verify with Meta, which is a silly
  // toll to pay for flipping a boolean. The switch writes straight to
  // the row instead — RLS (migration 017) restricts whatsapp_config
  // UPDATE to admins, hence the canEditSettings gate below; without it
  // a viewer's toggle would match zero rows and appear to work.
  const [mirrorMedia, setMirrorMedia] = useState(true);
  const [savingMirror, setSavingMirror] = useState(false);

  // True once /register has succeeded on Meta's side (timestamp set
  // in the row). When false, the saved config is metadata-only and
  // Meta will silently drop every inbound event — that's the
  // multi-number bug that prompted this work.
  const isRegistered = Boolean(config?.registered_at);
  const lastRegistrationError = config?.last_registration_error ?? null;

  const [verifyingRegistration, setVerifyingRegistration] = useState(false);
  type RegistrationProbe = {
    live: boolean;
    checks: Record<string, boolean | null>;
    errors?: string[];
    last_registration_error?: string | null;
    registered_at?: string | null;
    subscribed_apps_at?: string | null;
  };
  const [registrationProbe, setRegistrationProbe] =
    useState<RegistrationProbe | null>(null);

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/whatsapp/webhook`
      : '';

  const fetchConfig = useCallback(
    // `pick`: a number id, `phone:<phone_number_id>`, or `new` for a blank
    // form. Without it the default number is shown.
    async (acctId: string, pick?: string) => {
      setLoading(true);
      try {
        // Load form values from Supabase (shows what's in DB).
        // Switched from `user_id` (which would only match the row's
        // original author) to `account_id` so every member of the
        // account sees the same saved configuration. UNIQUE(account_id)
        // on the table guarantees the .maybeSingle() return type
        // remains accurate.
        const { data: rows, error } = await supabase
          .from('whatsapp_config')
          .select('*')
          .eq('account_id', acctId)
          .order('is_default', { ascending: false })
          .order('created_at', { ascending: true });

        if (error) {
          console.error('Failed to load config row:', error);
        }
        const list = rows ?? [];
        setNumbers(
          list.map((r) => ({
            id: r.id,
            label: r.label ?? null,
            is_default: !!r.is_default,
            phone_number_id: r.phone_number_id,
            status: r.status,
          }))
        );
        const data =
          pick === 'new'
            ? null
            : pick?.startsWith('phone:')
              ? (list.find((r) => r.phone_number_id === pick.slice(6)) ?? null)
              : pick
                ? (list.find((r) => r.id === pick) ?? list[0] ?? null)
                : (list[0] ?? null);
        setNumberLabel(data?.label ?? '');

        if (data) {
          setConfig(data);
          setPhoneNumberId(data.phone_number_id || '');
          setWabaId(data.waba_id || '');
          setAccessToken(MASKED_TOKEN);
          // Same treatment as the access token: the row carries the encrypted
          // value, which is enough to know one exists. Show a mask instead of
          // an empty box so nobody concludes the token was never saved.
          setVerifyToken(data.verify_token ? MASKED_TOKEN : '');
          setVerifyEdited(false);
          setAppId(data.app_id || '');
          setAppSecret(data.app_secret ? MASKED_TOKEN : '');
          setAppSecretEdited(false);
          setPin('');
          setTokenEdited(false);
          // Undefined on a row read before migration 039 — treat that as
          // on, matching the webhook's own default.
          setMirrorMedia(data.mirror_inbound_media !== false);
        } else {
          setConfig(null);
          setPhoneNumberId('');
          setWabaId('');
          setAccessToken('');
          setVerifyToken('');
          setAppId('');
          setAppSecret('');
          setAppSecretEdited(false);
          setPin('');
          setTokenEdited(false);
          setVerifyEdited(false);
          setMirrorMedia(true);
        }
        // Clear any stale probe result when reloading the row.
        setRegistrationProbe(null);

        // Then verify health via the API (decrypts token + pings Meta)
        if (data) {
          try {
            const res = await fetch(
              `/api/whatsapp/config?number=${encodeURIComponent(data.id)}`,
              { method: 'GET' }
            );
            const payload = await res.json();

            if (payload.connected) {
              setConnectionStatus('connected');
              setResetReason(null);
              setStatusMessage('');
              setStatusMeta(null);
              setWabaSubscription(payload.waba_subscription ?? null);
              // The server names an unnamed number after Meta's verified name.
              const verified = payload.phone_info?.verified_name as string | undefined;
              if (verified && !data.label) {
                setNumbers((prev) =>
                  prev.map((n) => (n.id === data.id ? { ...n, label: verified } : n))
                );
                setNumberLabel(verified);
              }
            } else {
              setConnectionStatus('disconnected');
              setResetReason(
                payload.needs_reset
                  ? 'token_corrupted'
                  : payload.reason === 'meta_api_error'
                    ? 'meta_api_error'
                    : null
              );
              setStatusMessage(payload.message || '');
              setStatusMeta(payload.meta ?? null);
              setWabaSubscription(null);
            }
          } catch (err) {
            console.error('Health check failed:', err);
            setConnectionStatus('disconnected');
          }
        } else {
          setConnectionStatus('disconnected');
          setResetReason(null);
          setStatusMessage('');
          setStatusMeta(null);
          setWabaSubscription(null);
        }
      } catch (err) {
        console.error('fetchConfig error:', err);
        toast.error(t('loadFailed'));
      } finally {
        setLoading(false);
      }
    },
    [supabase, t]
  );

  useEffect(() => {
    // Need both the auth session (`!authLoading`) AND the profile
    // (`!profileLoading`, which carries `accountId`). Without the
    // second guard, the effect would fire with `accountId === null`
    // for the first render window and bail without ever retrying
    // once the profile arrives.
    if (authLoading || profileLoading) return;
    if (!user || !accountId) {
      loadedAccountIdRef.current = null;
      setLoading(false);
      return;
    }
    if (loadedAccountIdRef.current === accountId) return;
    loadedAccountIdRef.current = accountId;
    fetchConfig(accountId);
  }, [authLoading, profileLoading, user?.id, accountId, fetchConfig]);

  async function handleToggleMirrorMedia(next: boolean) {
    if (!config || !accountId || savingMirror) return;
    // Optimistic — the switch should feel instant; a failure rolls it
    // back rather than leaving the UI ahead of the row.
    const previous = mirrorMedia;
    setMirrorMedia(next);
    setSavingMirror(true);
    try {
      const { error } = await supabase
        .from('whatsapp_config')
        .update({ mirror_inbound_media: next })
        .eq('account_id', accountId);
      if (error) throw new Error(error.message);
      setConfig({ ...config, mirror_inbound_media: next });
    } catch (error) {
      console.error('Failed to update media retention setting:', error);
      setMirrorMedia(previous);
      toast.error(t('mirrorInboundSaveFailed'));
    } finally {
      setSavingMirror(false);
    }
  }

  // The verify token is a shared secret between this app and Meta's webhook
  // handshake — not a Meta credential — so the app can mint it. Generating
  // it here means nobody has to invent one and then discover, after saving,
  // that it is masked and can never be read back to paste into Meta.
  function handleGenerateVerifyToken() {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    // base64url: no +, / or = to trip up a paste into Meta's field.
    const token = btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    setVerifyToken(token);
    setVerifyEdited(true);
  }

  async function handleCopyVerifyToken() {
    if (!verifyToken || verifyToken === MASKED_TOKEN) return;
    await navigator.clipboard.writeText(verifyToken);
    toast.success(t('webhookVerifyTokenCopied'));
  }

  async function handleSave() {
    if (!phoneNumberId.trim()) {
      toast.error(t('phoneNumberIdRequired'));
      return;
    }
    if (!META_ID_RE.test(phoneNumberId.trim())) {
      toast.error(t('phoneNumberIdNotNumeric'));
      return;
    }
    if (wabaId.trim() && !META_ID_RE.test(wabaId.trim())) {
      toast.error(t('wabaIdNotNumeric'));
      return;
    }
    if (appId.trim() && !/^\d{5,32}$/.test(appId.trim())) {
      toast.error(t('appIdNotNumeric'));
      return;
    }
    if (
      appSecretEdited &&
      appSecret.trim() &&
      appSecret.trim() !== MASKED_TOKEN &&
      !/^[0-9a-fA-F]{32}$/.test(appSecret.trim())
    ) {
      toast.error(t('appSecretInvalid'));
      return;
    }
    if (!config && (!accessToken.trim() || !tokenEdited)) {
      toast.error(t('accessTokenRequired'));
      return;
    }

    try {
      setSaving(true);

      // Always POST through the API — it verifies with Meta and encrypts
      // the access_token server-side with ENCRYPTION_KEY. Skipping this
      // and writing direct to Supabase stores the token in plaintext,
      // which then fails decryption on every subsequent health check.
      const payload: Record<string, unknown> = {
        phone_number_id: phoneNumberId.trim(),
        waba_id: wabaId.trim() || null,
        // Only sent when the user actually typed one. Left out otherwise
        // (undefined is dropped from the JSON body) so the server keeps the
        // stored token instead of nulling it — see resolveVerifyTokenForSave.
        ...(verifyEdited &&
        verifyToken.trim() &&
        verifyToken.trim() !== MASKED_TOKEN
          ? { verify_token: verifyToken.trim() }
          : {}),
        // Meta App credentials are optional (the server env is the
        // fallback). A blank App ID is dropped so it keeps the stored one;
        // the secret is only sent when typed, never re-sent as the mask.
        ...(appId.trim() ? { app_id: appId.trim() } : {}),
        ...(appSecretEdited &&
        appSecret.trim() &&
        appSecret.trim() !== MASKED_TOKEN
          ? { app_secret: appSecret.trim() }
          : {}),
        // Optional — only sent when the user filled it in. The server
        // requires it on first save or when changing numbers; for a
        // simple token rotation, leaving it blank skips re-register.
        pin: pin.trim() || null,
        ...(config ? { id: config.id } : {}),
      };

      if (tokenEdited && accessToken !== MASKED_TOKEN && accessToken.trim()) {
        payload.access_token = accessToken.trim();
      }
      // else: existing config — the server reuses the stored token.

      const res = await fetch('/api/whatsapp/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok) {
        // The route names the failing step and which field to check
        // (issue #505). Keep the details on screen — a toast is too
        // short-lived to copy a trace id out of.
        setSaveFailure({
          message: data.error || t('saveFailed'),
          meta: data.meta ?? null,
        });
        toast.error(data.error || t('saveFailed'), { duration: 10000 });
        setSaving(false);
        return;
      }
      setSaveFailure(null);

      // The route now returns a structured outcome:
      //   * registered=true   → number is live, events will flow
      //   * registered=false  → credentials saved but /register
      //                         failed; UI shows the specific error
      //                         and a retry path. registration_error
      //                         is human-readable from Meta.
      if (data.registered === false && data.registration_error) {
        setSaveFailure({
          message: t('savedButRegistrationFailed', {
            error: data.registration_error,
          }),
          meta: data.meta ?? null,
        });
        toast.error(
          t('savedButRegistrationFailed', { error: data.registration_error }),
          { duration: 12000 }
        );
      } else if (data.registration_skipped) {
        // Credentials saved + verified, but /register was skipped
        // because no PIN was supplied (e.g. a Meta test number).
        // Don't claim the number is "Live" — point at the
        // Registration status banner instead.
        toast.success(t('savedRegistrationSkipped'), { duration: 10000 });
        setPin('');
      } else {
        toast.success(
          data.phone_info?.verified_name
            ? t('liveWithName', { name: data.phone_info.verified_name })
            : t('connectedGeneric')
        );
        // Clear the PIN so subsequent saves don't accidentally
        // re-register (which would void the active subscription if
        // the PIN became stale).
        setPin('');
      }

      if (accountId) await fetchConfig(accountId, `phone:${phoneNumberId.trim()}`);
    } catch (err) {
      console.error('Save error:', err);
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function handleTestConnection() {
    try {
      setTesting(true);
      const res = await fetch(
        `/api/whatsapp/config${config ? `?number=${encodeURIComponent(config.id)}` : ''}`,
        { method: 'GET' }
      );
      const payload = await res.json();

      if (payload.connected) {
        setConnectionStatus('connected');
        setResetReason(null);
        setStatusMessage('');
        setStatusMeta(null);
        setWabaSubscription(payload.waba_subscription ?? null);
        toast.success(
          payload.phone_info?.verified_name
            ? t('connectedTo', { name: payload.phone_info.verified_name })
            : t('apiConnectionOk')
        );
      } else {
        setConnectionStatus('disconnected');
        setResetReason(
          payload.needs_reset
            ? 'token_corrupted'
            : payload.reason === 'meta_api_error'
              ? 'meta_api_error'
              : null
        );
        setStatusMessage(payload.message || '');
        setStatusMeta(payload.meta ?? null);
        setWabaSubscription(null);
        toast.error(payload.message || t('apiConnectionFailed'), {
          duration: 10000,
        });
      }
    } catch (err) {
      console.error('Test connection error:', err);
      setConnectionStatus('disconnected');
      toast.error(t('connectionTestFailed'));
    } finally {
      setTesting(false);
    }
  }

  async function handleVerifyRegistration() {
    setVerifyingRegistration(true);
    setRegistrationProbe(null);
    try {
      const res = await fetch(
        `/api/whatsapp/config/verify-registration${config ? `?number=${encodeURIComponent(config.id)}` : ''}`,
        { method: 'GET' }
      );
      const data = (await res.json()) as RegistrationProbe;
      setRegistrationProbe(data);
      if (data.live) {
        toast.success(t('fullyWired'));
      } else {
        toast.error(t('notFullyRegistered'), { duration: 8000 });
      }
      if (accountId) await fetchConfig(accountId, config?.id);
    } catch (err) {
      console.error('verify-registration failed:', err);
      toast.error(t('verifyEndpointUnreachable'));
    } finally {
      setVerifyingRegistration(false);
    }
  }

  async function handleReset() {
    if (!confirm(t('resetConfirm'))) {
      return;
    }

    try {
      setResetting(true);
      const res = await fetch(
        `/api/whatsapp/config${config ? `?id=${encodeURIComponent(config.id)}` : ''}`,
        { method: 'DELETE' }
      );
      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || t('resetFailed'));
        return;
      }

      toast.success(t('resetDone'));
      setConfig(null);
      setPhoneNumberId('');
      setWabaId('');
      setAccessToken('');
      setVerifyToken('');
      setTokenEdited(false);
      setVerifyEdited(false);
      setConnectionStatus('disconnected');
      setResetReason(null);
      setStatusMessage('');
      setStatusMeta(null);
      setSaveFailure(null);
      setWabaSubscription(null);
      if (accountId) await fetchConfig(accountId);
    } catch (err) {
      console.error('Reset error:', err);
      toast.error(t('resetFailed'));
    } finally {
      setResetting(false);
    }
  }

  async function patchNumber(body: Record<string, unknown>) {
    if (!config) return;
    setBusyNumber(true);
    try {
      const res = await fetch('/api/whatsapp/numbers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: config.id, ...body }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || t('numberUpdateFailed'));
        return;
      }
      if (accountId) await fetchConfig(accountId, config.id);
    } catch (err) {
      console.error('Number update failed:', err);
      toast.error(t('numberUpdateFailed'));
    } finally {
      setBusyNumber(false);
    }
  }

  function handleCopyWebhookUrl() {
    navigator.clipboard.writeText(webhookUrl);
    toast.success(t('webhookCopied'));
  }

  if (loading) {
    return (
      <SettingsPanel
        title={t('title')}
        description={t('description')}
        layout="stack"
      >
        <div className="flex items-center justify-center py-12">
          <Loader2 className="text-primary size-6 animate-spin" />
        </div>
      </SettingsPanel>
    );
  }

  const showResetBanner = resetReason === 'token_corrupted';

  // Step + code + trace id in small muted text, so a user can quote
  // them to Meta support (issue #505). The step names are wire values
  // from the route, shown verbatim.
  const renderMetaDetails = (meta: MetaErrorMeta) => (
    <div className="text-muted-foreground mt-2 space-y-0.5 text-[11px] leading-relaxed break-all">
      <p>
        {t('metaErrorStep')}: <code>{meta.step}</code>
        {meta.code !== null && meta.code !== undefined && (
          <>
            {' · '}
            {t('metaErrorCode')}:{' '}
            <code>
              {meta.code}
              {meta.subcode !== null && meta.subcode !== undefined
                ? `/${meta.subcode}`
                : ''}
            </code>
          </>
        )}
        {meta.fbtrace_id && (
          <>
            {' · '}
            {t('metaErrorTrace')}: <code>{meta.fbtrace_id}</code>
          </>
        )}
      </p>
      {meta.message && (
        <p>
          {t('metaErrorMessage')}: {meta.message}
        </p>
      )}
      <p>{t('metaErrorDetailsHint')}</p>
    </div>
  );

  return (
    <SettingsPanel
      title={t('title')}
      description={t('description')}
      layout="stack"
    >
      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        {/* Main config form */}
        <div className="space-y-6">
          {/* Numbers on this account */}
          <div className="bg-card border-border rounded-xl border p-4">
            <div className="flex flex-wrap items-center gap-2">
              {numbers.map((n) => {
                const active = config?.id === n.id;
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => accountId && fetchConfig(accountId, n.id)}
                    aria-pressed={active}
                    className={`focus-visible:ring-ring flex h-9 items-center gap-2 rounded-lg border px-3 text-sm outline-none focus-visible:ring-2 ${
                      active
                        ? 'border-primary bg-primary/5 text-foreground'
                        : 'border-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <span
                      className={`size-1.5 rounded-full ${
                        n.status === 'connected'
                          ? 'bg-primary'
                          : 'bg-status-critical'
                      }`}
                    />
                    <span className="max-w-40 truncate">
                      {n.label || n.phone_number_id}
                    </span>
                    {n.is_default && (
                      <span className="text-muted-foreground text-xs">
                        {t('numberDefault')}
                      </span>
                    )}
                  </button>
                );
              })}
              {canEditSettings && numbers.length < MAX_NUMBERS && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => accountId && fetchConfig(accountId, 'new')}
                >
                  {t('numberAdd')}
                </Button>
              )}
            </div>
            {numbers.length > 1 && (
              <p className="text-muted-foreground mt-3 text-xs">
                {t('numbersHint')}
              </p>
            )}
            {config && canEditSettings && (
              <div className="mt-3 flex flex-wrap items-end gap-3">
                <div className="min-w-48 flex-1 space-y-1.5">
                  <Label htmlFor="number-label">{t('numberLabel')}</Label>
                  <Input
                    id="number-label"
                    value={numberLabel}
                    maxLength={60}
                    placeholder={t('numberLabelPlaceholder')}
                    onChange={(e) => setNumberLabel(e.target.value)}
                    onBlur={() => {
                      if (numberLabel.trim() !== ((config as { label?: string | null }).label ?? '')) {
                        patchNumber({ label: numberLabel });
                      }
                    }}
                  />
                </div>
                {!numbers.find((n) => n.id === config.id)?.is_default && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busyNumber}
                    onClick={() => patchNumber({ is_default: true })}
                  >
                    {t('numberMakeDefault')}
                  </Button>
                )}
                {numbers.length > 1 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={resetting}
                    onClick={handleReset}
                  >
                    {t('numberRemove')}
                  </Button>
                )}
              </div>
            )}
          </div>

          {/* Corrupted-token reset banner */}
          {showResetBanner && (
            <Alert className="bg-status-warning/40 border-status-warning/40">
              <div className="flex items-start gap-3">
                <AlertTriangle className="text-status-warning mt-0.5 size-5 shrink-0" />
                <div className="flex-1">
                  <AlertTitle className="text-status-warning mb-1">
                    {t('tokenCorrupted')}
                  </AlertTitle>
                  <AlertDescription className="text-status-warning/80 text-sm">
                    {statusMessage}
                  </AlertDescription>
                  <Button
                    onClick={handleReset}
                    disabled={resetting}
                    size="sm"
                    className="bg-status-warning hover:bg-status-warning mt-3 text-white"
                  >
                    {resetting ? (
                      <>
                        <Loader2 className="size-4 animate-spin" />
                        {t('resetting')}
                      </>
                    ) : (
                      <>
                        <RotateCcw className="size-4" />
                        {t('resetConfig')}
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </Alert>
          )}

          {/* Last save failed — why, which field, and what to quote to Meta */}
          {saveFailure && (
            <Alert className="bg-status-critical/30 border-status-critical/50">
              <div className="flex items-start gap-3">
                <XCircle className="text-status-critical mt-0.5 size-5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <AlertTitle className="text-status-critical mb-1">
                    {t('lastSaveFailed')}
                  </AlertTitle>
                  <AlertDescription className="text-status-critical/80 text-sm">
                    {saveFailure.message}
                  </AlertDescription>
                  {saveFailure.meta && renderMetaDetails(saveFailure.meta)}
                </div>
              </div>
            </Alert>
          )}

          {/* Connection Status */}
          <Alert className="bg-card border-border">
            <div className="flex items-center gap-2">
              {connectionStatus === 'connected' ? (
                <CheckCircle2 className="text-primary size-4" />
              ) : (
                <XCircle className="text-status-critical size-4" />
              )}
              <AlertTitle className="text-foreground mb-0">
                {connectionStatus === 'connected'
                  ? t('credentialsValid')
                  : t('notConnected')}
              </AlertTitle>
            </div>
            <AlertDescription className="text-muted-foreground">
              {connectionStatus === 'connected'
                ? t('connectedDesc')
                : statusMessage || t('notConnectedDesc')}
            </AlertDescription>
            {connectionStatus === 'connected' && wabaSubscription?.checked && (
              <p
                className={
                  'mt-1 text-xs ' +
                  (wabaSubscription.subscribed === false
                    ? 'text-status-warning'
                    : 'text-muted-foreground')
                }
              >
                {wabaSubscription.subscribed === false
                  ? t('wabaNotSubscribed')
                  : wabaSubscription.subscribed === true
                    ? t('wabaSubscribed')
                    : wabaSubscription.error}
              </p>
            )}
            {connectionStatus !== 'connected' &&
              statusMeta &&
              renderMetaDetails(statusMeta)}
          </Alert>

          {/* Registration Status — the "is it actually live?" check.
            Credentials being valid is necessary but not sufficient;
            without a successful /register call the number won't
            receive inbound events. Surface this dimension separately
            so users don't trust a misleading green banner. */}
          {config && (
            <Alert
              className={
                isRegistered
                  ? 'bg-status-good/30 border-status-good/50'
                  : 'bg-status-warning/30 border-status-warning/50'
              }
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {isRegistered ? (
                    <CheckCircle2 className="text-status-good size-4" />
                  ) : (
                    <AlertTriangle className="text-status-warning size-4" />
                  )}
                  <AlertTitle
                    className={
                      'mb-0 ' +
                      (isRegistered
                        ? 'text-status-good'
                        : 'text-status-warning')
                    }
                  >
                    {isRegistered ? t('registered') : t('notRegistered')}
                  </AlertTitle>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleVerifyRegistration}
                  disabled={verifyingRegistration}
                  className="border-border text-foreground hover:bg-muted h-7 bg-transparent"
                >
                  {verifyingRegistration ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Zap className="size-3.5" />
                  )}
                  {t('verifyWithMeta')}
                </Button>
              </div>
              <AlertDescription className="text-muted-foreground mt-2 text-xs leading-relaxed">
                {isRegistered ? (
                  <span
                    dangerouslySetInnerHTML={{
                      __html: t('subscribedSince', {
                        date: config.registered_at
                          ? new Date(config.registered_at).toLocaleString()
                          : t('unknownDate'),
                      }),
                    }}
                  />
                ) : lastRegistrationError ? (
                  <>
                    {t('lastAttemptFailed')}
                    <span className="text-status-critical">
                      &quot;{lastRegistrationError}&quot;
                    </span>
                    . {t('retryHint')}
                  </>
                ) : (
                  <>{t('noRegistrationHint')}</>
                )}
              </AlertDescription>

              {registrationProbe && (
                <div className="border-border bg-card/60 mt-3 space-y-1.5 rounded border px-3 py-2 text-[11px]">
                  <p className="text-foreground font-medium">
                    {t('diagnosticLastRun')}
                    <span
                      className={
                        registrationProbe.live
                          ? 'text-status-good'
                          : 'text-status-warning'
                      }
                    >
                      {registrationProbe.live ? t('live') : t('notLive')}
                    </span>
                  </p>
                  <ul className="text-muted-foreground space-y-0.5">
                    {Object.entries(registrationProbe.checks).map(([k, v]) => (
                      <li key={k} className="flex items-center gap-1.5">
                        {v === true ? (
                          <CheckCircle2 className="text-status-good size-3 shrink-0" />
                        ) : v === false ? (
                          <XCircle className="text-status-critical size-3 shrink-0" />
                        ) : (
                          <span className="border-border size-3 shrink-0 rounded-full border" />
                        )}
                        <code className="text-muted-foreground">{k}</code>
                      </li>
                    ))}
                  </ul>
                  {(registrationProbe.errors ?? []).length > 0 && (
                    <ul className="text-status-critical space-y-0.5 pt-1">
                      {registrationProbe.errors?.map((e, i) => (
                        <li key={i}>• {e}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </Alert>
          )}

          {/* API Credentials */}
          <Card>
            <CardHeader>
              <CardTitle className="text-foreground">
                {t('apiCredentialsTitle')}
              </CardTitle>
              <CardDescription className="text-muted-foreground">
                {t('apiCredentialsDesc')}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label className="text-muted-foreground">
                  {t('phoneNumberId')}
                </Label>
                <Input
                  placeholder={t('phoneNumberIdPlaceholder')}
                  value={phoneNumberId}
                  onChange={(e) => setPhoneNumberId(e.target.value)}
                  className="bg-muted border-border text-foreground placeholder:text-muted-foreground"
                />
              </div>

              <div className="space-y-2">
                <Label className="text-muted-foreground">{t('wabaId')}</Label>
                <Input
                  placeholder={t('wabaIdPlaceholder')}
                  value={wabaId}
                  onChange={(e) => setWabaId(e.target.value)}
                  className="bg-muted border-border text-foreground placeholder:text-muted-foreground"
                />
              </div>

              <div className="space-y-2">
                <Label className="text-muted-foreground">{t('appId')}</Label>
                <Input
                  inputMode="numeric"
                  placeholder={t('appIdPlaceholder')}
                  value={appId}
                  onChange={(e) => setAppId(e.target.value)}
                  className="bg-muted border-border text-foreground placeholder:text-muted-foreground font-mono text-sm"
                />
                <p className="text-muted-foreground text-xs">{t('appIdHint')}</p>
              </div>

              <div className="space-y-2">
                <Label className="text-muted-foreground">
                  {t('appSecret')}
                </Label>
                <Input
                  type="password"
                  autoComplete="off"
                  placeholder={t('appSecretPlaceholder')}
                  value={appSecret}
                  onChange={(e) => {
                    setAppSecret(e.target.value);
                    setAppSecretEdited(true);
                  }}
                  onFocus={() => {
                    if (appSecret === MASKED_TOKEN) {
                      setAppSecret('');
                      setAppSecretEdited(true);
                    }
                  }}
                  className="bg-muted border-border text-foreground placeholder:text-muted-foreground font-mono text-sm"
                />
                <p className="text-muted-foreground text-xs">
                  {config?.app_secret && !appSecretEdited
                    ? t('appSecretSaved')
                    : t('appSecretHint')}
                </p>
              </div>

              <div className="space-y-2">
                <Label className="text-muted-foreground">
                  {t('accessToken')}
                </Label>
                <div className="relative">
                  <Input
                    type={showToken ? 'text' : 'password'}
                    placeholder={t('accessTokenPlaceholder')}
                    value={accessToken}
                    onChange={(e) => {
                      setAccessToken(e.target.value);
                      setTokenEdited(true);
                    }}
                    onFocus={() => {
                      if (accessToken === MASKED_TOKEN) {
                        setAccessToken('');
                        setTokenEdited(true);
                      }
                    }}
                    className="bg-muted border-border text-foreground placeholder:text-muted-foreground pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken(!showToken)}
                    className="text-muted-foreground hover:text-foreground absolute top-1/2 right-2 -translate-y-1/2 transition-colors"
                  >
                    {showToken ? (
                      <EyeOff className="size-4" />
                    ) : (
                      <Eye className="size-4" />
                    )}
                  </button>
                </div>
                {config && !tokenEdited && (
                  <p className="text-muted-foreground text-xs">
                    {t('tokenHidden')}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label className="text-muted-foreground">
                  {t('webhookVerifyToken')}
                </Label>
                <div className="flex gap-2">
                  <Input
                    placeholder={t('webhookVerifyTokenPlaceholder')}
                    value={verifyToken}
                    onChange={(e) => {
                      setVerifyToken(e.target.value);
                      setVerifyEdited(true);
                    }}
                    onFocus={() => {
                      if (verifyToken === MASKED_TOKEN) {
                        setVerifyToken('');
                        setVerifyEdited(true);
                      }
                    }}
                    className="bg-muted border-border text-foreground placeholder:text-muted-foreground font-mono text-sm"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleGenerateVerifyToken}
                    className="border-border text-muted-foreground hover:text-foreground hover:bg-muted shrink-0"
                  >
                    <Zap className="size-4" />
                    {t('webhookVerifyTokenGenerate')}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={handleCopyVerifyToken}
                    disabled={!verifyToken || verifyToken === MASKED_TOKEN}
                    aria-label={t('webhookVerifyTokenCopy')}
                    title={t('webhookVerifyTokenCopy')}
                    className="border-border text-muted-foreground hover:text-foreground hover:bg-muted shrink-0"
                  >
                    <Copy className="size-4" />
                  </Button>
                </div>
                <p className="text-muted-foreground text-xs">
                  {config?.verify_token && !verifyEdited
                    ? t('webhookVerifyTokenSaved')
                    : verifyEdited &&
                        verifyToken &&
                        verifyToken !== MASKED_TOKEN
                      ? t('webhookVerifyTokenUnsaved')
                      : t('webhookVerifyTokenHint')}
                </p>
              </div>

              <div className="space-y-2">
                <Label className="text-muted-foreground">
                  {t('twoStepPin')}
                  <span className="text-muted-foreground ml-1">
                    {t('optional')}
                  </span>
                </Label>
                <Input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder={t('pinPlaceholder')}
                  value={pin}
                  onChange={(e) =>
                    setPin(e.target.value.replace(/\D/g, '').slice(0, 6))
                  }
                  className="bg-muted border-border text-foreground placeholder:text-muted-foreground tracking-widest"
                />
                <p className="text-muted-foreground text-xs leading-relaxed">
                  <span dangerouslySetInnerHTML={{ __html: t('pinHint') }} />
                </p>
              </div>
            </CardContent>
          </Card>

          {/* Webhook URL */}
          <Card>
            <CardHeader>
              <CardTitle className="text-foreground">
                {t('webhookTitle')}
              </CardTitle>
              <CardDescription className="text-muted-foreground">
                {t('webhookDesc')}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                <Label className="text-muted-foreground">
                  {t('webhookUrl')}
                </Label>
                <div className="flex gap-2">
                  <Input
                    readOnly
                    value={webhookUrl}
                    className="bg-muted border-border text-muted-foreground font-mono text-sm"
                  />
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={handleCopyWebhookUrl}
                    className="border-border text-muted-foreground hover:text-foreground hover:bg-muted shrink-0"
                  >
                    <Copy className="size-4" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* How to confirm the connection works end to end. */}
          <WhatsAppTestGuide webhookUrl={webhookUrl} />

          {/* Attachment retention. Only meaningful once a number is
            connected, since it governs what the webhook does with
            inbound media. */}
          {config && (
            <Card>
              <CardHeader>
                <CardTitle className="text-foreground">
                  {t('mediaTitle')}
                </CardTitle>
                <CardDescription className="text-muted-foreground">
                  {t('mediaDesc')}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="rounded-2lg border-border flex items-center justify-between gap-4 border p-3">
                  <div>
                    <p className="text-foreground text-sm font-medium">
                      {t('mirrorInbound')}
                    </p>
                    <p className="text-muted-foreground text-xs">
                      {t('mirrorInboundDesc')}
                    </p>
                    {!mirrorMedia && (
                      <p className="text-status-warning dark:text-status-warning mt-1 text-xs">
                        {t('mirrorInboundOffWarning')}
                      </p>
                    )}
                  </div>
                  <Switch
                    checked={mirrorMedia}
                    onCheckedChange={handleToggleMirrorMedia}
                    disabled={savingMirror || !canEditSettings}
                    aria-label={t('mirrorInbound')}
                  />
                </div>
              </CardContent>
            </Card>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap gap-3">
            <Button
              onClick={handleSave}
              disabled={saving}
              className="bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              {saving ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  {t('saving')}
                </>
              ) : (
                t('saveConfig')
              )}
            </Button>
            <Button
              variant="outline"
              onClick={handleTestConnection}
              disabled={testing || !config}
              className="border-border text-muted-foreground hover:text-foreground hover:bg-muted"
            >
              {testing ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  {t('testing')}
                </>
              ) : (
                <>
                  <Zap className="size-4" />
                  {t('testConnection')}
                </>
              )}
            </Button>
            {config && (
              <Button
                variant="outline"
                onClick={handleReset}
                disabled={resetting}
                className="border-status-critical text-status-critical hover:text-status-critical hover:bg-status-critical/40"
              >
                {resetting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    {t('resetting')}
                  </>
                ) : (
                  <>
                    <RotateCcw className="size-4" />
                    {t('resetConfig')}
                  </>
                )}
              </Button>
            )}
          </div>
        </div>

        {/* Setup Instructions Sidebar */}
        <div>
          <Card>
            <CardHeader>
              <CardTitle className="text-foreground text-base">
                {t('setupInstructions')}
              </CardTitle>
              <CardDescription className="text-muted-foreground">
                {t('setupInstructionsDesc')}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Accordion>
                <AccordionItem className="border-border">
                  <AccordionTrigger className="text-muted-foreground hover:text-foreground hover:no-underline">
                    <span className="flex items-center gap-2">
                      <span className="bg-primary text-primary-foreground flex size-5 items-center justify-center rounded-full text-xs font-bold">
                        1
                      </span>
                      {t('step1')}
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="text-muted-foreground">
                    <ol className="list-inside list-decimal space-y-1 text-sm">
                      <li dangerouslySetInnerHTML={{ __html: t('step1_1') }} />
                      <li>{t('step1_2')}</li>
                      <li>{t('step1_3')}</li>
                      <li>{t('step1_4')}</li>
                    </ol>
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem className="border-border">
                  <AccordionTrigger className="text-muted-foreground hover:text-foreground hover:no-underline">
                    <span className="flex items-center gap-2">
                      <span className="bg-primary text-primary-foreground flex size-5 items-center justify-center rounded-full text-xs font-bold">
                        2
                      </span>
                      {t('step2')}
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="text-muted-foreground">
                    <ol className="list-inside list-decimal space-y-1 text-sm">
                      <li>{t('step2_1')}</li>
                      <li>{t('step2_2')}</li>
                      <li>{t('step2_3')}</li>
                    </ol>
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem className="border-border">
                  <AccordionTrigger className="text-muted-foreground hover:text-foreground hover:no-underline">
                    <span className="flex items-center gap-2">
                      <span className="bg-primary text-primary-foreground flex size-5 items-center justify-center rounded-full text-xs font-bold">
                        3
                      </span>
                      {t('step3')}
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="text-muted-foreground">
                    <ol className="list-inside list-decimal space-y-1 text-sm">
                      <li>{t('step3_1')}</li>
                      <li
                        dangerouslySetInnerHTML={{ __html: t.raw('step3_2') }}
                      />
                      <li
                        dangerouslySetInnerHTML={{ __html: t.raw('step3_3') }}
                      />
                      <li
                        dangerouslySetInnerHTML={{ __html: t.raw('step3_4') }}
                      />
                    </ol>
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem className="border-border">
                  <AccordionTrigger className="text-muted-foreground hover:text-foreground hover:no-underline">
                    <span className="flex items-center gap-2">
                      <span className="bg-primary text-primary-foreground flex size-5 items-center justify-center rounded-full text-xs font-bold">
                        4
                      </span>
                      {t('step4')}
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="text-muted-foreground">
                    <ol className="list-inside list-decimal space-y-1 text-sm">
                      <li>{t('step4_1')}</li>
                      <li>{t('step4_2')}</li>
                      <li
                        dangerouslySetInnerHTML={{ __html: t.raw('step4_3') }}
                      />
                      <li
                        dangerouslySetInnerHTML={{ __html: t.raw('step4_4') }}
                      />
                      <li>{t('step4_5')}</li>
                    </ol>
                  </AccordionContent>
                </AccordionItem>
              </Accordion>

              <div className="border-border mt-4 border-t pt-4">
                <a
                  href="https://developers.facebook.com/docs/whatsapp/cloud-api/get-started"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:text-primary/80 inline-flex items-center gap-1.5 text-sm transition-colors"
                >
                  <ExternalLink className="size-3.5" />
                  {t('metaDocs')}
                </a>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </SettingsPanel>
  );
}
