'use client';

import { useState, useSyncExternalStore } from 'react';
import { BellRing, CircleAlert, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useBrowserNotifyPref } from '@/hooks/use-browser-notifications';
import {
  BROWSER_NOTIFY_CHANGE_EVENT,
  getNotificationPermission,
  writeBrowserNotifyPref,
  type BrowserNotifyPermission,
} from '@/lib/notifications/browser-notify';
import { cn } from '@/lib/utils';

import { SettingsGroup, SettingsRow } from './settings-rows';

// `Notification.permission` has no change event of its own. Re-read it
// whenever the tab regains focus (the user may have flipped the site
// setting in the browser UI) and whenever our own preference changes
// (right after requestPermission resolves).
function subscribePermission(onChange: () => void): () => void {
  window.addEventListener('focus', onChange);
  document.addEventListener('visibilitychange', onChange);
  window.addEventListener(BROWSER_NOTIFY_CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener('focus', onChange);
    document.removeEventListener('visibilitychange', onChange);
    window.removeEventListener(BROWSER_NOTIFY_CHANGE_EVENT, onChange);
  };
}

const serverPermission = (): BrowserNotifyPermission => 'unsupported';

/**
 * "Browser notifications" — device-scoped opt-in for desktop alerts
 * about new customer messages (issue #516). Persistence is localStorage;
 * the browser's own permission grant is the real gate, so the switch
 * reads as off whenever that grant is missing.
 */
export function BrowserNotificationsCard() {
  const t = useTranslations('Settings.browserNotifications');
  const enabled = useBrowserNotifyPref();
  const permission = useSyncExternalStore(
    subscribePermission,
    getNotificationPermission,
    serverPermission
  );
  const [requesting, setRequesting] = useState(false);

  const supported = permission !== 'unsupported';
  const checked = enabled && permission === 'granted';

  const onToggle = async (next: boolean) => {
    if (!next) {
      writeBrowserNotifyPref(false);
      return;
    }
    if (permission === 'granted') {
      writeBrowserNotifyPref(true);
      return;
    }
    if (permission === 'denied') {
      toast.error(t('statusDenied'), { description: t('deniedHint') });
      return;
    }
    setRequesting(true);
    try {
      const result = await Notification.requestPermission();
      // Also dispatches the change event, which refreshes `permission`.
      writeBrowserNotifyPref(result === 'granted');
      if (result === 'denied') {
        toast.error(t('permissionDeniedToast'), {
          description: t('deniedHint'),
        });
      }
    } finally {
      setRequesting(false);
    }
  };

  const sendTest = () => {
    try {
      new Notification(t('testTitle'), {
        body: t('testBody'),
        icon: '/icon',
        tag: 'wacrm-test-notification',
      });
    } catch {
      toast.error(t('unsupported'));
    }
  };

  const statusKey =
    permission === 'granted'
      ? 'statusGranted'
      : permission === 'denied'
        ? 'statusDenied'
        : 'statusDefault';

  return (
    <SettingsGroup label={t('title')} description={t('description')}>
      {!supported ? (
        <SettingsRow>
          <p className="text-body-2-regular text-text-secondary flex items-center gap-2">
            <CircleAlert className="size-4 shrink-0" />
            {t('unsupported')}
          </p>
        </SettingsRow>
      ) : (
        <>
          <SettingsRow label={t('toggleLabel')} description={t('toggleDesc')}>
            {requesting && (
              <Loader2 className="text-foreground-icon-tertiary size-4 animate-spin" />
            )}
            <Switch
              checked={checked}
              onCheckedChange={(next) => void onToggle(next)}
              disabled={requesting || permission === 'denied'}
              aria-label={t('toggleLabel')}
            />
          </SettingsRow>

          {/* What the browser currently allows, and the way to test it. */}
          <SettingsRow
            label={
              <span
                className={cn(
                  permission === 'denied'
                    ? 'text-status-warning'
                    : 'text-text-primary'
                )}
              >
                {t(statusKey)}
              </span>
            }
            description={permission === 'denied' ? t('deniedHint') : undefined}
          >
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={sendTest}
              disabled={!checked}
            >
              <BellRing className="size-4" />
              {t('sendTest')}
            </Button>
          </SettingsRow>
        </>
      )}
    </SettingsGroup>
  );
}
