'use client';

import { useTranslations } from 'next-intl';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

const STEPS = [
  'guide1',
  'guide2',
  'guide3',
  'guide4',
  'guide5',
  'guide6',
] as const;

/**
 * Step-by-step check that a freshly connected number really works in both
 * directions. Written for a Meta test number, which is where most people
 * connect first: it can only message recipients added in API Setup, and its
 * access token is temporary.
 *
 * The tunnel hint only shows when this page is open on localhost, because
 * Meta cannot reach a local address and that is the usual reason
 * "Verify and save" fails.
 */
export function WhatsAppTestGuide({ webhookUrl }: { webhookUrl: string }) {
  const t = useTranslations('Settings.whatsapp');
  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(
    webhookUrl,
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-foreground">{t('guideTitle')}</CardTitle>
        <CardDescription className="text-muted-foreground">
          {t('guideDesc')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ol className="space-y-3">
          {STEPS.map((key, index) => (
            <li key={key} className="flex gap-3">
              <span
                aria-hidden="true"
                className="bg-primary-soft text-link text-caption-1-semibold flex size-6 shrink-0 items-center justify-center rounded-full"
              >
                {index + 1}
              </span>
              <p className="text-body-2-regular text-foreground min-w-0 [overflow-wrap:anywhere]">
                {t(key)}
              </p>
            </li>
          ))}
        </ol>
        {isLocal && (
          <p className="text-status-warning text-body-2-regular border-border rounded-2lg border p-3 [overflow-wrap:anywhere]">
            {t('guideLocal')}
          </p>
        )}
        <p className="text-muted-foreground text-xs [overflow-wrap:anywhere]">
          {t('guideNote')}
        </p>
      </CardContent>
    </Card>
  );
}
