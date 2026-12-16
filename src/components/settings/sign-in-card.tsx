'use client';

import { useLocale, useTranslations } from 'next-intl';

import { useAuth } from '@/hooks/use-auth';

import { SettingsGroup, SettingsRow } from './settings-rows';

/** How you sign in, and when you last did — read-only, from the auth user. */
export function SignInCard() {
  const t = useTranslations('Settings.security');
  const locale = useLocale();
  const { user, profile } = useAuth();

  const lastSignIn = user?.last_sign_in_at
    ? new Intl.DateTimeFormat(locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(user.last_sign_in_at))
    : null;
  const provider = user?.app_metadata?.provider;
  const method =
    !provider || provider === 'email'
      ? t('methodPassword')
      : provider.charAt(0).toUpperCase() + provider.slice(1);

  return (
    <SettingsGroup label={t('signInTitle')} description={t('signInDesc')}>
      <SettingsRow label={t('email')}>
        <span className="text-body-2-regular text-text-primary break-all">
          {profile?.email ?? user?.email ?? '—'}
        </span>
      </SettingsRow>
      <SettingsRow label={t('method')}>
        <span className="text-body-2-regular text-text-primary">{method}</span>
      </SettingsRow>
      <SettingsRow label={t('lastSignIn')}>
        <span className="text-body-2-regular text-text-primary">
          {lastSignIn ?? '—'}
        </span>
      </SettingsRow>
    </SettingsGroup>
  );
}
