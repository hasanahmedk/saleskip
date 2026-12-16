'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Loader2, LogOut } from 'lucide-react';

import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { useTranslations } from 'next-intl';

import { SettingsGroup, SettingsRow } from './settings-rows';

export function SessionsCard() {
  const t = useTranslations('Settings.profile');
  const supabase = createClient();
  const tSec = useTranslations('Settings.security');
  const [open, setOpen] = useState(false);
  const [signingOutOthers, setSigningOutOthers] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const onSignOutOthers = async () => {
    setSigningOutOthers(true);
    try {
      // scope: 'others' keeps this device signed in.
      const { error } = await supabase.auth.signOut({ scope: 'others' });
      if (error) {
        toast.error(t('signOutFailed', { message: error.message }));
        return;
      }
      toast.success(tSec('otherDevicesSignedOut'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('unknownError'));
    } finally {
      setSigningOutOthers(false);
    }
  };

  const onConfirm = async () => {
    setSigningOut(true);
    try {
      // scope: 'global' revokes every refresh token for this user
      // across all devices; the next auth-state change on this tab
      // triggers the usual redirect.
      const { error } = await supabase.auth.signOut({ scope: 'global' });
      if (error) {
        toast.error(t('signOutFailed', { message: error.message }));
        return;
      }
      window.location.href = '/login';
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('unknownError');
      toast.error(msg);
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <>
      <SettingsGroup label={t('sessionsTitle')}>
        <SettingsRow
          label={tSec('signOutOthers')}
          description={tSec('signOutOthersDesc')}
        >
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onSignOutOthers}
            disabled={signingOutOthers}
          >
            {signingOutOthers ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <LogOut className="size-4" />
            )}
            {tSec('signOutOthersButton')}
          </Button>
        </SettingsRow>
        <SettingsRow description={t('sessionsDesc')}>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setOpen(true)}
          >
            <LogOut className="size-4" />
            {t('signOutAll')}
          </Button>
        </SettingsRow>
      </SettingsGroup>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('signOutConfirmTitle')}</DialogTitle>
            <DialogDescription>{t('signOutConfirmDesc')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setOpen(false)}
              disabled={signingOut}
            >
              {t('cancel')}
            </Button>
            <Button type="button" onClick={onConfirm} disabled={signingOut}>
              {signingOut ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  {t('signingOut')}
                </>
              ) : (
                t('signOutEverywhere')
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
