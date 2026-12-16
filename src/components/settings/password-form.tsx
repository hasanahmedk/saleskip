'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Eye, EyeOff, Loader2 } from 'lucide-react';

import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useTranslations } from 'next-intl';

import {
  SETTINGS_CONTROL,
  SettingsFooter,
  SettingsGroup,
  SettingsRow,
} from './settings-rows';

const MIN_PASSWORD = 8;

/** 0–3: length plus character variety. A hint, not a gate. */
function passwordStrength(value: string): 0 | 1 | 2 | 3 {
  if (value.length < MIN_PASSWORD) return 0;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) =>
    r.test(value)
  ).length;
  if (value.length >= 12 && kinds >= 3) return 3;
  return kinds >= 3 || value.length >= 12 ? 2 : 1;
}

export function PasswordForm() {
  const t = useTranslations('Settings.profile');
  const { profile } = useAuth();
  const tSec = useTranslations('Settings.security');
  const supabase = createClient();

  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [show, setShow] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const strength = passwordStrength(next);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.email) {
      toast.error(t('cannotChangeNoEmail'));
      return;
    }
    if (next.length < MIN_PASSWORD) {
      setConfirmError(t('passwordTooShort', { min: MIN_PASSWORD }));
      return;
    }
    if (next !== confirm) {
      setConfirmError(t('passwordMismatch'));
      return;
    }
    setConfirmError(null);
    setSaving(true);

    try {
      // Supabase doesn't expose a "verify password without issuing a
      // session" API, so we re-authenticate with the provided current
      // password. If it matches, the session refreshes silently; if it
      // doesn't, we abort before calling updateUser.
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: profile.email,
        password: current,
      });
      if (signInError) {
        toast.error(t('currentPasswordIncorrect'));
        return;
      }

      const { error: updateError } = await supabase.auth.updateUser({
        password: next,
      });
      if (updateError) {
        toast.error(
          t('passwordUpdateFailed', { message: updateError.message })
        );
        return;
      }

      setCurrent('');
      setNext('');
      setConfirm('');
      toast.success(t('passwordUpdated'));
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('unknownError');
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={onSubmit} className="flex min-w-0 flex-col">
      <SettingsGroup
        label={t('passwordTitle')}
        description={t('passwordDesc', { min: MIN_PASSWORD })}
      >
        <SettingsRow label={t('currentPassword')} htmlFor="current-password">
          <Input
            id="current-password"
            type={show ? 'text' : 'password'}
            className={SETTINGS_CONTROL}
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            autoComplete="current-password"
            disabled={saving}
            required
          />
        </SettingsRow>

        <SettingsRow
          label={t('newPassword')}
          htmlFor="new-password"
          description={
            next ? (
              <span
                className={
                  strength === 0
                    ? 'text-text-error-primary'
                    : strength === 3
                      ? 'text-text-success-primary'
                      : undefined
                }
              >
                {tSec(`strength${strength}`, { min: MIN_PASSWORD })}
              </span>
            ) : undefined
          }
        >
          <Input
            id="new-password"
            type={show ? 'text' : 'password'}
            className={SETTINGS_CONTROL}
            value={next}
            onChange={(e) => setNext(e.target.value)}
            autoComplete="new-password"
            minLength={MIN_PASSWORD}
            disabled={saving}
            required
          />
        </SettingsRow>

        <SettingsRow
          label={t('confirmPassword')}
          htmlFor="confirm-password"
          description={
            confirmError ? (
              <span className="text-text-error-primary">{confirmError}</span>
            ) : undefined
          }
        >
          <Input
            id="confirm-password"
            type={show ? 'text' : 'password'}
            className={SETTINGS_CONTROL}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            minLength={MIN_PASSWORD}
            disabled={saving}
            required
          />
        </SettingsRow>

        <SettingsFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => setShow((v) => !v)}
            aria-pressed={show}
          >
            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            {show ? tSec('hidePasswords') : tSec('showPasswords')}
          </Button>
          <Button
            type="submit"
            disabled={saving || !current || !next || !confirm}
          >
            {saving ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                {t('updating')}
              </>
            ) : (
              t('updatePassword')
            )}
          </Button>
        </SettingsFooter>
      </SettingsGroup>
    </form>
  );
}
