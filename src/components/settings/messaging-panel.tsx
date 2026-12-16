'use client';

import { useTranslations } from 'next-intl';

import { InboxSettings } from './inbox-settings';
import { QuickRepliesManager } from './quick-replies-manager';
import { SettingsStack } from './settings-panel';
import { TemplateManager } from './template-manager';

/**
 * "Inbox & templates" — the former Inbox and Templates sections in one,
 * with Quick replies folded in underneath.
 */
export function MessagingPanel() {
  const t = useTranslations('Settings.messaging');
  return (
    // Two columns, two children: the inbox card and the quick replies
    // list share the left one, the template list owns the right. A third
    // grid child would start a second row *below* the taller template
    // list, leaving a hole under the inbox card.
    <SettingsStack
      title={t('title')}
      description={t('description')}
      columns={2}
    >
      <div className="flex min-w-0 flex-col gap-6 [&>*]:mb-0">
        <InboxSettings />
        <QuickRepliesManager />
      </div>
      <TemplateManager />
    </SettingsStack>
  );
}
