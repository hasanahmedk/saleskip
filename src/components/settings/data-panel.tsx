'use client';

import { useTranslations } from 'next-intl';

import { ApiKeysSettings } from './api-keys-settings';
import { DealsSettings } from './deals-settings';
import { FieldsAndTagsPanel } from './fields-and-tags-panel';
import { SettingsStack } from './settings-panel';

/**
 * "Data & developer" — Fields & tags, Deals & currency and API keys,
 * which used to be three separate sections.
 */
export function DataPanel() {
  const t = useTranslations('Settings.data');
  return (
    <SettingsStack
      title={t('title')}
      description={t('description')}
      columns={2}
    >
      <FieldsAndTagsPanel />
      <DealsSettings />
      <ApiKeysSettings />
    </SettingsStack>
  );
}
