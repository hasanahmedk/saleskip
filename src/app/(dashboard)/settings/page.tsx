'use client';

import { Suspense, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

import { useAuth } from '@/hooks/use-auth';
import { SettingsRail } from '@/components/settings/settings-rail';
import { SettingsSearch } from '@/components/settings/settings-search';
import { SettingsOverview } from '@/components/settings/settings-overview';
import { ProfileForm } from '@/components/settings/profile-form';
import { SecurityPanel } from '@/components/settings/security-panel';
import { WhatsAppConfig } from '@/components/settings/whatsapp-config';
import { MessagingPanel } from '@/components/settings/messaging-panel';
import { DataPanel } from '@/components/settings/data-panel';
import { McpServersPanel } from '@/components/settings/mcp-servers-panel';
import { MembersTab } from '@/components/settings/members-tab';
import {
  resolveSection,
  type SettingsSection,
} from '@/components/settings/settings-sections';

// `useSearchParams` opts this page out of static prerendering unless it
// sits under a Suspense boundary. Without one, the production build hits
// the "missing Suspense with CSR bailout" error and the whole page bails
// to client-side rendering — shipping a settings screen whose rail never
// wires up its click handlers. You land on the section the URL carried
// (the account-menu Settings link points at `?tab=whatsapp`) and can't
// navigate away. Mirror the login/signup split: a thin wrapper supplies
// the boundary; the inner component reads the query string.
export default function SettingsPage() {
  return (
    <Suspense fallback={null}>
      <SettingsPageInner />
    </Suspense>
  );
}

function SettingsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { defaultCurrency } = useAuth();
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  // The URL (`?tab=`) is the single source of truth for the active
  // section — deep-linkable, and it keeps the existing links in the
  // app sidebar/header working. Legacy tab values (tags, custom-fields)
  // resolve onto their new home; unknown/empty → the Overview landing.
  const section = resolveSection(searchParams.get('tab'));

  const go = (next: SettingsSection) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', next);
    router.replace(`/settings?${params.toString()}`, { scroll: false });
    // Picking a result ends the search: the full rail comes back.
    setQuery('');
  };

  // Cheap, fetch-free rail hints. The Overview landing carries the
  // full live status/counts; the rail just surfaces the two that are
  // already in context.
  const hints: Partial<Record<SettingsSection, ReactNode>> = useMemo(
    () => ({
      data: defaultCurrency,
    }),
    [defaultCurrency]
  );

  const panel: Record<SettingsSection, ReactNode> = {
    overview: <SettingsOverview onSelect={go} />,
    profile: <ProfileForm />,
    security: <SecurityPanel />,
    whatsapp: <WhatsAppConfig />,
    messaging: <MessagingPanel />,
    data: <DataPanel />,
    mcp: <McpServersPanel />,
    members: <MembersTab />,
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[232px_minmax(0,1fr)] lg:items-start lg:gap-8">
      {/* Find + navigate. Sticks on desktop; scrolls inside itself when
          the window is shorter than the list. */}
      <div className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-0 lg:max-h-[calc(100dvh-5.5rem)] lg:[scrollbar-width:none] lg:overflow-y-auto lg:[&::-webkit-scrollbar]:hidden">
        <SettingsSearch
          value={query}
          onChange={setQuery}
          inputRef={searchRef}
        />
        <SettingsRail
          active={section}
          onSelect={go}
          hints={hints}
          query={query}
        />
      </div>
      {/* key: each section swap is a fresh mount, so the 120ms fade-in
          runs once per switch and never on a re-render. */}
      {/* @container: the section's layout answers to the width it
          actually has, not the window's. */}
      <div key={section} className="settings-panel-enter @container min-w-0">
        {panel[section]}
      </div>
    </div>
  );
}
