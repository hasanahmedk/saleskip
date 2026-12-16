'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { parseReplyTarget } from '@/lib/settings/reply-target';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SettingsPanel } from './settings-panel';
import { SettingsFooter, SettingsGroup, SettingsRow } from './settings-rows';

export function InboxSettings() {
  const { accountId, canEditSettings, profileLoading } = useAuth();
  const t = useTranslations('Settings.inbox');
  const [saved, setSaved] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    createClient()
      .from('accounts')
      .select('reply_target_minutes')
      .eq('id', accountId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error || !data) {
          toast.error(t('loadFailed'));
          return;
        }
        setSaved(data.reply_target_minutes);
        setDraft(String(data.reply_target_minutes));
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, t]);

  const parsed = parseReplyTarget(draft);
  const dirty = parsed !== null && parsed !== saved;
  const invalid = draft !== '' && parsed === null;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!accountId || parsed === null || !dirty) return;
    setSaving(true);
    const { error } = await createClient()
      .from('accounts')
      .update({ reply_target_minutes: parsed })
      .eq('id', accountId);
    setSaving(false);
    if (error) {
      toast.error(t('saveFailed'));
      return;
    }
    setSaved(parsed);
    toast.success(t('saveSuccess'));
  }

  const disabled = !canEditSettings || profileLoading || saved === null;

  return (
    <SettingsPanel title={t('title')} description={t('description')}>
      <form onSubmit={handleSave} className="flex min-w-0 flex-col">
        <SettingsGroup
          label={t('replyTarget')}
          description={t('replyTargetDesc')}
        >
          <SettingsRow
            label={t('minutesLabel')}
            htmlFor="reply-target"
            description={
              invalid ? (
                <span className="text-text-error-primary">{t('invalid')}</span>
              ) : canEditSettings ? (
                t('hint')
              ) : (
                t('adminOnlyHint')
              )
            }
          >
            <Input
              id="reply-target"
              type="number"
              inputMode="numeric"
              min={1}
              max={1440}
              step={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              disabled={disabled}
              aria-invalid={invalid}
              className="w-full sm:w-28"
            />
          </SettingsRow>

          {canEditSettings && (
            <SettingsFooter>
              <Button type="submit" disabled={saving || !dirty}>
                {saving ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    {t('saving')}
                  </>
                ) : (
                  t('save')
                )}
              </Button>
            </SettingsFooter>
          )}
        </SettingsGroup>
      </form>
    </SettingsPanel>
  );
}
