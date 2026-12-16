'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { AiPlayground } from '@/components/agents/ai-playground';
import { AiUsageCard } from '@/components/agents/ai-usage';
import { AgentPosture } from '@/components/agents/agent-posture';
import {
  AgentsRoster,
  type RosterAgent,
} from '@/components/agents/agents-roster';
import { AiConfig } from '@/components/settings/ai-config';
import { useAuth } from '@/hooks/use-auth';
import { canEditSettings } from '@/lib/auth/roles';
import type {
  AiConfigResponse,
  UsageResponse,
} from '@/components/agents/types';

type Tab = 'try' | 'agents' | 'setup' | 'usage';

/**
 * A workbench for one agent.
 *
 * The loop this page exists to support is: see what the agent is doing →
 * try it → change something → try it again → check what it cost. Three
 * things follow from that, and they drive everything below:
 *
 *   1. State is visible before any tab, so you never edit a setting
 *      without knowing whether the thing you are editing is live.
 *   2. The panels stay mounted across tab switches (`keepMounted`), so
 *      "change a setting, come back, retry" doesn't discard the
 *      transcript you were testing against.
 *   3. The usage window is owned here and shared, so the numbers in the
 *      posture strip and the chart underneath can never disagree.
 */
// `useSearchParams` opts this page out of static prerendering unless it
// sits under a Suspense boundary. Without one the production build hits
// the "missing Suspense with CSR bailout" error and ships a page whose
// tab strip never wires up. Same split as the settings page.
type AgentSummary = { name: string; role?: string; is_active: boolean };

export default function AgentsPage() {
  return (
    <Suspense fallback={null}>
      <AgentsPageInner />
    </Suspense>
  );
}

function AgentsPageInner() {
  const t = useTranslations('Agents');
  const router = useRouter();
  const searchParams = useSearchParams();
  // The agent being edited, or 'new'. Addressable, so the editor
  // survives a refresh, a bookmark and the back button — the same reason
  // every settings section is a `?tab=` value rather than a popup.
  const editingId = searchParams.get('edit');
  const { accountId, accountRole } = useAuth();
  const canViewUsage = accountRole ? canEditSettings(accountRole) : false;

  const [tab, setTab] = useState<Tab>('try');
  const [decided, setDecided] = useState(false);
  // A routed agent picked from the roster to try in the playground;
  // null tests the default agent from Setup.
  const [testAgent, setTestAgent] = useState<{
    id: string;
    name: string;
  } | null>(null);

  const [config, setConfig] = useState<AiConfigResponse | null>(null);
  const [configLoading, setConfigLoading] = useState(true);
  const [roster, setRoster] = useState<AgentSummary[]>([]);

  const [days, setDays] = useState(30);
  const [usage, setUsage] = useState<UsageResponse | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const loadedUsageRef = useRef<string | null>(null);

  // Land first-time users on Setup, returning users on Try it.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/ai/config');
        const data = (await res.json().catch(() => ({}))) as AiConfigResponse;
        const list = await fetch('/api/ai/agents', { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : { agents: [] }))
          .catch(() => ({ agents: [] }));
        if (cancelled) return;
        const agents = (list.agents ?? []) as AgentSummary[];
        setConfig(data);
        setRoster(agents);
        setTab(
          data?.configured ? 'try' : agents.length > 0 ? 'agents' : 'setup'
        );
      } catch {
        if (cancelled) return;
        setConfig(null);
        setTab('setup');
      } finally {
        if (!cancelled) {
          setConfigLoading(false);
          setDecided(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const setEditing = useCallback(
    (id: string | null) => {
      const params = new URLSearchParams(searchParams.toString());
      if (id) params.set('edit', id);
      else params.delete('edit');
      const qs = params.toString();
      router.replace(qs ? `/agents?${qs}` : '/agents', { scroll: false });
    },
    [router, searchParams]
  );

  // A deep link straight into an editor has to land on the roster tab,
  // whichever tab the first-visit heuristic would have chosen.
  useEffect(() => {
    if (editingId) setTab('agents');
  }, [editingId]);

  const fetchUsage = useCallback(
    async (windowDays: number) => {
      setUsageLoading(true);
      try {
        const params = new URLSearchParams({
          days: String(windowDays),
          tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
        });
        const res = await fetch(`/api/ai/usage?${params}`, {
          cache: 'no-store',
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          toast.error(json?.error ?? t('usage.loadFailed'));
          setUsage(null);
          return;
        }
        setUsage(json as UsageResponse);
      } catch {
        toast.error(t('usage.loadFailed'));
        setUsage(null);
      } finally {
        setUsageLoading(false);
      }
    },
    [t]
  );

  useEffect(() => {
    if (!canViewUsage || !accountId) return;
    // Refetch on account switch or window change.
    const key = `${accountId}:${days}`;
    if (loadedUsageRef.current === key) return;
    loadedUsageRef.current = key;
    void fetchUsage(days);
  }, [canViewUsage, accountId, days, fetchUsage]);

  return (
    <div className="@container w-full">
      <h1 className="text-title-3-medium text-text-primary">{t('title')}</h1>

      <div className="mt-3">
        <AgentPosture
          config={config}
          agents={roster}
          loading={configLoading}
          usage={usage}
          usageLoading={usageLoading}
          canViewUsage={canViewUsage}
          onConfigure={() => setTab('setup')}
        />
      </div>

      {decided && (
        <Tabs
          value={tab}
          onValueChange={(v) => setTab(v as Tab)}
          className="mt-6"
        >
          <TabsList variant="line">
            <TabsTrigger value="try">{t('tabTry')}</TabsTrigger>
            <TabsTrigger value="agents">{t('tabAgents')}</TabsTrigger>
            <TabsTrigger value="setup">{t('tabSetup')}</TabsTrigger>
            {canViewUsage && (
              <TabsTrigger value="usage">{t('tabUsage')}</TabsTrigger>
            )}
          </TabsList>

          <TabsContent value="try" keepMounted className="mt-4">
            <AiPlayground
              onGoToSetup={() => setTab('setup')}
              agent={testAgent}
              onClearAgent={() => setTestAgent(null)}
            />
          </TabsContent>

          <TabsContent value="agents" keepMounted className="mt-4">
            <AgentsRoster
              testingId={testAgent?.id ?? null}
              editingId={editingId}
              onEditingChange={setEditing}
              onTry={(a: RosterAgent) => {
                setTestAgent({ id: a.id, name: a.name });
                setTab('try');
              }}
            />
          </TabsContent>

          <TabsContent value="setup" keepMounted className="mt-4">
            <AiConfig />
          </TabsContent>

          {canViewUsage && (
            <TabsContent value="usage" keepMounted className="mt-4">
              <AiUsageCard
                data={usage}
                loading={usageLoading}
                days={days}
                onDaysChange={setDays}
              />
            </TabsContent>
          )}
        </Tabs>
      )}
    </div>
  );
}
