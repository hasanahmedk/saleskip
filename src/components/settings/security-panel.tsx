'use client';

import { useTranslations } from 'next-intl';

import { PasswordForm } from './password-form';
import { SessionsCard } from './sessions-card';
import { SettingsPanel } from './settings-panel';
import { SignInCard } from './sign-in-card';

/**
 * "Login & security" section — groups the former Profile-tab password
 * and active-sessions cards into their own dedicated home.
 */
export function SecurityPanel() {
  const t = useTranslations('Settings.security');
  return (
    <SettingsPanel title={t('title')} description={t('description')}>
      <SignInCard />
      <PasswordForm />
      <SessionsCard />
    </SettingsPanel>
  );
}
