'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';

import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { PagePosture } from '@/components/layout/page-posture';

import { SECTION_META, type SettingsSection } from './settings-sections';
import { SettingsChip, StatusDot } from './settings-chip';
import { SettingsGroup, SettingsLinkRow } from './settings-rows';
import { ROLE_META } from './role-meta';

interface OverviewCounts {
  members: number | null;
  pendingInvites: number | null;
  templates: number | null;
  templatesPending: number | null;
  tags: number | null;
  customFields: number | null;
  quickReplies: number | null;
  apiKeys: number | null;
  replyTarget: number | null;
}

interface WhatsAppStatus {
  configured: boolean;
  connected: boolean;
}

interface IndexRow {
  section: SettingsSection;
  value: ReactNode;
}

/**
 * The settings landing: what state is this workspace in, and where do I
 * change it.
 *
 * It is an index, not a dashboard. One posture block answers the only
 * question that stops the product working (is WhatsApp connected?), and
 * below it every section is a row carrying its current value — so you
 * never open a section just to learn what it is set to. Rows, not tiles:
 * a value belongs next to its label.
 */
export function SettingsOverview({
  onSelect,
}: {
  onSelect: (section: SettingsSection) => void;
}) {
  const {
    user,
    profile,
    accountId,
    accountRole,
    defaultCurrency,
    canManageMembers,
  } = useAuth();
  const t = useTranslations('Settings.overview');
  const tGroups = useTranslations('Settings.groups');
  const tRoles = useTranslations('Settings.roles');
  const tSections = useTranslations('Settings.sections');
  const tBlurbs = useTranslations('Settings.blurbs');

  const [counts, setCounts] = useState<OverviewCounts | null>(null);
  const [countsLoading, setCountsLoading] = useState(true);
  // WhatsApp status is tracked separately: its health check decrypts the
  // token and pings Meta, which is far slower than the cheap count
  // queries. Gating it independently keeps a slow/flaky Meta round-trip
  // from blanking the rest of the landing.
  const [whatsapp, setWhatsapp] = useState<WhatsAppStatus | null>(null);
  const [whatsappLoading, setWhatsappLoading] = useState(true);

  useEffect(() => {
    if (!user || !accountId) return;
    let cancelled = false;
    const supabase = createClient();
    const acctId = accountId;

    // Cheap counts — resolve fast, render immediately. Every query is a
    // head count or a single row; nothing here pulls a list.
    (async () => {
      setCountsLoading(true);
      const [
        membersRes,
        invitesRes,
        templatesTotal,
        templatesPending,
        tagsRes,
        fieldsRes,
        quickRepliesRes,
        apiKeysRes,
        accountRes,
      ] = await Promise.allSettled([
        fetch('/api/account/members', { cache: 'no-store' }).then((r) =>
          r.json()
        ),
        canManageMembers
          ? fetch('/api/account/invitations', { cache: 'no-store' }).then((r) =>
              r.json()
            )
          : Promise.resolve(null),
        supabase
          .from('message_templates')
          .select('id', { count: 'exact', head: true })
          .eq('account_id', acctId),
        supabase
          .from('message_templates')
          .select('id', { count: 'exact', head: true })
          .eq('account_id', acctId)
          .eq('status', 'PENDING'),
        supabase
          .from('tags')
          .select('id', { count: 'exact', head: true })
          .eq('account_id', acctId),
        supabase
          .from('custom_fields')
          .select('id', { count: 'exact', head: true }),
        supabase
          .from('quick_replies')
          .select('id', { count: 'exact', head: true })
          .eq('account_id', acctId),
        supabase
          .from('api_keys')
          .select('id', { count: 'exact', head: true })
          .eq('account_id', acctId),
        supabase
          .from('accounts')
          .select('reply_target_minutes')
          .eq('id', acctId)
          .maybeSingle(),
      ]);

      if (cancelled) return;

      const members =
        membersRes.status === 'fulfilled' &&
        Array.isArray(membersRes.value?.members)
          ? membersRes.value.members.length
          : null;
      const pendingInvites =
        invitesRes.status === 'fulfilled' &&
        invitesRes.value &&
        Array.isArray(invitesRes.value.invitations)
          ? invitesRes.value.invitations.length
          : null;

      setCounts({
        members,
        pendingInvites,
        templates:
          templatesTotal.status === 'fulfilled'
            ? (templatesTotal.value.count ?? null)
            : null,
        templatesPending:
          templatesPending.status === 'fulfilled'
            ? (templatesPending.value.count ?? null)
            : null,
        tags:
          tagsRes.status === 'fulfilled' ? (tagsRes.value.count ?? null) : null,
        customFields:
          fieldsRes.status === 'fulfilled'
            ? (fieldsRes.value.count ?? null)
            : null,
        quickReplies:
          quickRepliesRes.status === 'fulfilled'
            ? (quickRepliesRes.value.count ?? null)
            : null,
        apiKeys:
          apiKeysRes.status === 'fulfilled'
            ? (apiKeysRes.value.count ?? null)
            : null,
        replyTarget:
          accountRes.status === 'fulfilled'
            ? (accountRes.value.data?.reply_target_minutes ?? null)
            : null,
      });
      setCountsLoading(false);
    })();

    // WhatsApp connection status — slower, independent.
    (async () => {
      setWhatsappLoading(true);
      const [row, health] = await Promise.allSettled([
        supabase
          .from('whatsapp_config')
          .select('phone_number_id')
          .eq('account_id', acctId)
          .eq('is_default', true)
          .maybeSingle(),
        fetch('/api/whatsapp/config', { cache: 'no-store' }).then((r) =>
          r.json()
        ),
      ]);
      if (cancelled) return;
      setWhatsapp({
        configured:
          row.status === 'fulfilled' && !!row.value.data?.phone_number_id,
        connected: health.status === 'fulfilled' && !!health.value?.connected,
      });
      setWhatsappLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.id, accountId, canManageMembers]);

  const displayName = profile?.full_name || profile?.email || t('yourAccount');
  const initial = (profile?.full_name || profile?.email || 'U')
    .charAt(0)
    .toUpperCase();
  const roleMeta = accountRole ? ROLE_META[accountRole] : null;
  const RoleIcon = roleMeta?.icon;

  // A value that hasn't arrived yet holds its place, so nothing shifts
  // when the counts land.
  const pending = (
    <span
      aria-hidden
      className="bg-background-tertiary-default h-3 w-10 animate-pulse rounded-full"
    />
  );

  // A count that failed stays blank rather than showing a wrong zero.
  const count = (
    value: number | null | undefined,
    render: (n: number) => ReactNode
  ) => (countsLoading ? pending : value == null ? null : render(value));

  // Inbox & templates carries quick replies too, so its index row
  // reports all of it: templates (and anything awaiting review), the
  // reply-time target, and how many snippets are saved.
  const messagingValue = (() => {
    if (countsLoading) return pending;
    if (!counts) return null;
    const parts: string[] = [];
    if (counts.templates != null) {
      parts.push(t('templatesCount', { count: counts.templates }));
    }
    if (counts.templatesPending) {
      parts.push(t('pendingReview', { count: counts.templatesPending }));
    }
    if (counts.replyTarget != null) {
      parts.push(t('replyTargetValue', { minutes: counts.replyTarget }));
    }
    if (counts.quickReplies != null) {
      parts.push(t('quickRepliesCount', { count: counts.quickReplies }));
    }
    return parts.length > 0 ? parts.join(' · ') : null;
  })();

  const accountRows: IndexRow[] = [{ section: 'security', value: null }];

  const workspaceRows: IndexRow[] = [
    {
      section: 'whatsapp',
      value: whatsappLoading ? (
        pending
      ) : !whatsapp?.configured ? (
        t('notSetup')
      ) : whatsapp.connected ? (
        <>
          <StatusDot tone="ok" />
          {t('connected')}
        </>
      ) : (
        <>
          <StatusDot tone="warn" />
          {t('needsReconnecting')}
        </>
      ),
    },
    {
      section: 'messaging',
      value: messagingValue,
    },
    {
      section: 'data',
      value: countsLoading
        ? pending
        : `${t('tagsCount', { count: counts?.tags ?? 0 })} · ${t('fieldsCount', { count: counts?.customFields ?? 0 })} · ${defaultCurrency}${counts?.apiKeys != null ? ` · ${t('apiKeysCount', { count: counts.apiKeys })}` : ''}`,
    },
    {
      section: 'mcp',
      value: null,
    },
    {
      section: 'members',
      value: count(counts?.members, (n) => (
        <>
          {t('membersCount', { count: n })}
          {counts?.pendingInvites
            ? ` · ${t('pendingInvites', { count: counts.pendingInvites })}`
            : null}
        </>
      )),
    },
  ];

  const renderRow = ({ section, value }: IndexRow) => {
    const Icon = SECTION_META[section].icon;
    return (
      <SettingsLinkRow
        key={section}
        icon={<Icon />}
        label={tSections(section)}
        description={tBlurbs(section)}
        value={value}
        onClick={() => onSelect(section)}
      />
    );
  };

  return (
    <div className="grid items-start gap-6 @3xl:grid-cols-2">
      {/* Left column: the one thing that can stop the product working,
          then you and your own preferences. */}
      <div className="flex min-w-0 flex-col gap-6">
        {/* Posture: can this account reach customers right now? Everything
          else on this page is configuration; the WhatsApp link is the one
          thing that stops the product working when it breaks. It sits on
          the same surface as the index below so the page reads as one
          material, not a card followed by a list. */}
        <PagePosture
          className="bg-background-secondary-default border-0"
          loading={whatsappLoading}
          tone={
            !whatsapp?.configured
              ? 'none'
              : whatsapp.connected
                ? 'good'
                : 'critical'
          }
          title={
            !whatsapp?.configured
              ? t('posture.notSetup')
              : whatsapp.connected
                ? t('posture.connected')
                : t('posture.broken')
          }
          detail={
            !whatsapp?.configured
              ? t('posture.notSetupBody')
              : whatsapp.connected
                ? undefined
                : t('posture.brokenBody')
          }
          figures={[
            {
              label: t('posture.members'),
              value: counts?.members == null ? '-' : String(counts.members),
            },
            {
              label: t('posture.templates'),
              value: counts?.templates == null ? '-' : String(counts.templates),
            },
            {
              label: t('posture.pendingReview'),
              value:
                counts?.templatesPending == null
                  ? '-'
                  : String(counts.templatesPending),
            },
          ]}
          action={
            whatsapp?.configured && whatsapp.connected ? undefined : (
              <Button size="sm" onClick={() => onSelect('whatsapp')}>
                {whatsapp?.configured
                  ? t('posture.reconnect')
                  : t('posture.connect')}
              </Button>
            )
          }
        />

        <SettingsGroup label={tGroups('account')}>
          {/* Identity doubles as the profile entry: you, your role, and one
            way in. */}
          <SettingsLinkRow
            icon={
              <Avatar size="lg" className="size-10">
                {profile?.avatar_url ? (
                  <AvatarImage src={profile.avatar_url} alt={displayName} />
                ) : null}
                <AvatarFallback className="bg-primary-soft text-body-medium text-primary">
                  {initial}
                </AvatarFallback>
              </Avatar>
            }
            iconClassName="size-10 rounded-full bg-transparent shadow-none"
            label={displayName}
            description={profile?.email}
            value={
              roleMeta && RoleIcon ? (
                <SettingsChip variant={roleMeta.variant}>
                  <RoleIcon />
                  {tRoles(accountRole!)}
                </SettingsChip>
              ) : null
            }
            onClick={() => onSelect('profile')}
          />
          {accountRows.map(renderRow)}
        </SettingsGroup>
      </div>

      {/* Right column: the workspace, every section with its current value. */}
      <div className="flex min-w-0 flex-col gap-6">
        <SettingsGroup label={tGroups('workspace')}>
          {workspaceRows.map(renderRow)}
        </SettingsGroup>
      </div>
    </div>
  );
}
