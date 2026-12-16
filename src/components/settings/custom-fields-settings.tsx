'use client';

import { Shield } from 'lucide-react';

import { useTranslations } from 'next-intl';
import { CustomFieldsPanel } from '@/components/contacts/custom-fields-manager';
import { SettingsChip } from './settings-chip';
import { SettingsGroup } from './settings-rows';

/**
 * Settings → Custom Fields. Manages the account-wide custom contact
 * field catalogue (the same panel the Contacts page exposes via a
 * dialog). Writes are admin-gated by the caller and enforced by
 * `custom_fields` RLS.
 */
export function CustomFieldsSettings() {
  const t = useTranslations('Settings.tagsAndFields');

  return (
    <SettingsGroup
      label={t('fieldsTitle')}
      description={t('fieldsDesc')}
      action={
        <SettingsChip variant="admin">
          <Shield />
          {t('adminRole')}
        </SettingsChip>
      }
    >
      <div className="py-3.5 pe-3">
        <CustomFieldsPanel />
      </div>
    </SettingsGroup>
  );
}
