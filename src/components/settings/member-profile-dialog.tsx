'use client';

import { useTranslations } from 'next-intl';
import { Calendar, Mail } from 'lucide-react';

import TiltedCard, { TiltedCardLayer } from '@/components/ui/tilted-card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { presenceLabel, type PresenceStatus } from '@/lib/presence';
import type { AccountRole } from '@/lib/auth/roles';

/**
 * One member's profile, opened from a roster row.
 *
 * The tilted card is the hero and the only moving surface on this screen.
 * It is deliberately NOT used in the roster itself: the roster is a dense
 * list of rows and a tilting, glaring object per row would compete with the
 * names. One dialog, one card.
 */
export interface MemberProfileData {
  user_id: string;
  full_name: string;
  email: string | null;
  role: AccountRole;
  joined_at: string;
}

/**
 * The status dot takes a raw CSS colour, so these resolve through the app's
 * own tokens rather than hardcoding hex — the dot follows light/dark like
 * the rest of the dialog.
 */
const STATUS_COLOR: Record<PresenceStatus, string> = {
  online: 'var(--status-good)',
  away: 'var(--status-warning)',
  offline: 'var(--muted-foreground)',
};

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function MemberProfileDialog({
  member,
  presence,
  lastSeenAt,
  now,
  open,
  onOpenChange,
}: {
  member: MemberProfileData | null;
  presence: PresenceStatus;
  lastSeenAt: string | null;
  now: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations('Settings.members');
  const tRoles = useTranslations('Settings.roles');

  if (!member) return null;

  const name = member.full_name || t('unnamed');
  const presenceText = presenceLabel(presence, lastSeenAt, now);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[384px]">
        {/* The card renders the name and status visually; these carry the
            same facts to assistive technology, which a decorative card
            cannot. */}
        <DialogTitle className="sr-only">{name}</DialogTitle>
        <DialogDescription className="sr-only">
          {presenceText}
        </DialogDescription>

        <div className="flex justify-center">
          <TiltedCard
            containerWidth={320}
            containerHeight={460}
            imageWidth={320}
            imageHeight={460}
            radius={20}
            perspective={900}
            rotateAmplitude={10}
            scaleOnHover={1.03}
            smoothness={0.7}
            glare={0.22}
            shadow={0.42}
            parallax={1}
          >
            <div className="border-border bg-card flex h-full flex-col justify-between rounded-[20px] border p-6">
              <div className="flex items-start justify-between gap-3">
                <span className="text-caption-2-medium text-text-tertiary">
                  {t('profile.badge')}
                </span>
                <span className="text-caption-1-medium text-text-secondary inline-flex items-center gap-1.5">
                  <span
                    className="size-1.5 rounded-full"
                    style={{ backgroundColor: STATUS_COLOR[presence] }}
                  />
                  {t(presence)}
                </span>
              </div>

              {/* The identity block floats off the face, so it shifts a few
                  pixels against the card as the card tilts. */}
              <TiltedCardLayer depth={26}>
                <div className="absolute inset-x-6 bottom-6">
                  <h3 className="text-title-2-medium text-text-primary">
                    {name}
                  </h3>
                  <p className="text-body-2-regular text-text-secondary mt-0.5">
                    {tRoles(member.role)}
                  </p>
                  <dl className="border-border mt-5 flex items-baseline justify-between gap-4 border-t pt-3">
                    <dt className="text-caption-2-medium text-text-tertiary">
                      {t('profile.joinedLabel')}
                    </dt>
                    <dd className="text-caption-1-medium text-text-secondary tabular-nums">
                      {fmtDate(member.joined_at)}
                    </dd>
                  </dl>
                </div>
              </TiltedCardLayer>
            </div>
          </TiltedCard>
        </div>

        {/* Plain selectable text for the two facts people copy out of a
            profile. The card sets user-select: none so a drag across it
            never starts a text selection; these sit outside it. */}
        <dl className="mt-5 space-y-2.5 text-sm">
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-muted-foreground flex shrink-0 items-center gap-1.5">
              <Mail className="size-3.5" />
              {t('profile.emailLabel')}
            </dt>
            <dd className="text-foreground min-w-0 truncate">
              {member.email ?? t('profile.noEmail')}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-muted-foreground flex shrink-0 items-center gap-1.5">
              <Calendar className="size-3.5" />
              {t('profile.joinedLabel')}
            </dt>
            <dd className="text-foreground min-w-0 truncate">
              {fmtDate(member.joined_at)}
            </dd>
          </div>
        </dl>
      </DialogContent>
    </Dialog>
  );
}
