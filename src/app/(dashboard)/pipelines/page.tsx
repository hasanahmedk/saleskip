'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { Pipeline, PipelineStage, Deal } from '@/types';
import { PipelineBoard } from '@/components/pipelines/pipeline-board';
import { PipelineSettings } from '@/components/pipelines/pipeline-settings';
import { DealForm } from '@/components/pipelines/deal-form';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  RiAddLine,
  RiArrowDownSLine,
  RiCloseLine,
  RiGitBranchLine,
  RiInformationFill,
  RiSearchLine,
  RiSettings3Line,
  RiSparklingLine,
} from '@remixicon/react';
import { Skeleton } from '@/components/boardui/base/skeleton/skeleton';
import {
  Tooltip,
  TooltipTrigger,
} from '@/components/boardui/base/tooltip/tooltip';
import { Focusable } from 'react-aria-components';
import { toast } from 'sonner';
import { useCan } from '@/hooks/use-can';
import { useAuth } from '@/hooks/use-auth';
import { formatCurrency } from '@/lib/currency';
import { summarizePipeline } from '@/lib/pipelines/weighted-value';
import { GatedButton } from '@/components/ui/gated-button';
import { useTranslations } from 'next-intl';

// Pipeline creation is admin-class (settings-tier write under
// the new RLS); deal creation is operational and only requires
// agent+. The two CTAs gate on different `useCan` capabilities,
// not on different copy.

// Spec-defined seed — name and color per the product spec. Names are
// message keys under `Pipelines.page.defaultStages` so the seeded
// stages come out in the UI language.
const SPEC_DEFAULT_STAGES = [
  { nameKey: 'newLead', color: '#3b82f6', position: 0 }, // blue
  { nameKey: 'qualified', color: '#eab308', position: 1 }, // yellow
  { nameKey: 'proposalSent', color: '#f97316', position: 2 }, // orange
  { nameKey: 'negotiation', color: '#8b5cf6', position: 3 }, // purple
  { nameKey: 'won', color: '#22c55e', position: 4 }, // green
] as const;

export default function PipelinesPage() {
  const t = useTranslations('Pipelines.page');
  const tGate = useTranslations('GatedButton');
  const supabase = createClient();
  const canEditSettings = useCan('edit-settings');
  const canCreateDeals = useCan('send-messages');
  const { accountId, defaultCurrency } = useAuth();

  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [selectedPipelineId, setSelectedPipelineId] = useState<string>('');
  const [stages, setStages] = useState<PipelineStage[]>([]);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [loading, setLoading] = useState(true);

  // Client-side filter over the deals already on the page — no extra
  // query, no schema change.
  const [searchQuery, setSearchQuery] = useState('');

  // Dialog / sheet state
  const [newPipelineOpen, setNewPipelineOpen] = useState(false);
  const [newPipelineName, setNewPipelineName] = useState('');
  const [creating, setCreating] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Deal form state is lifted here so both the top-bar "Add Deal" and
  // the per-column "+" trigger the same Sheet.
  const [dealFormOpen, setDealFormOpen] = useState(false);
  const [editingDeal, setEditingDeal] = useState<Deal | null>(null);
  const [defaultStageId, setDefaultStageId] = useState<string>('');

  // Guard against double-seeding (React StrictMode double-effect in dev).
  const seedAttempted = useRef(false);

  const loadPipelines = useCallback(async () => {
    const { data, error } = await supabase
      .from('pipelines')
      .select('*')
      .order('created_at');
    if (error) {
      console.error('Failed to load pipelines:', error.message);
      return [];
    }
    return data ?? [];
  }, [supabase]);

  const loadStages = useCallback(
    async (pipelineId: string) => {
      const { data } = await supabase
        .from('pipeline_stages')
        .select('*')
        .eq('pipeline_id', pipelineId)
        .order('position');
      return data ?? [];
    },
    [supabase]
  );

  const loadDeals = useCallback(
    async (pipelineId: string) => {
      const { data } = await supabase
        .from('deals')
        .select(
          '*, contact:contacts(id, name, phone), assignee:profiles!deals_assigned_to_fkey(id, full_name, avatar_url)'
        )
        .eq('pipeline_id', pipelineId)
        .order('created_at', { ascending: false });
      return (data ?? []) as Deal[];
    },
    [supabase]
  );

  const seedDefaultPipeline =
    useCallback(async (): Promise<Pipeline | null> => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) return null;
      // pipelines.account_id is NOT NULL post-017 with no DB default.
      if (!accountId) return null;

      const { data: pipeline, error } = await supabase
        .from('pipelines')
        .insert({
          user_id: user.id,
          account_id: accountId,
          name: t('defaultPipelineName'),
        })
        .select()
        .single();

      if (error || !pipeline) {
        console.error('Failed to seed pipeline:', error?.message);
        return null;
      }

      const stagesPayload = SPEC_DEFAULT_STAGES.map((s) => ({
        pipeline_id: pipeline.id,
        name: t(`defaultStages.${s.nameKey}`),
        color: s.color,
        position: s.position,
      }));
      await supabase.from('pipeline_stages').insert(stagesPayload);

      return pipeline as Pipeline;
    }, [supabase, accountId, t]);

  // Initial load + seed-if-empty
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      let list = await loadPipelines();

      if (list.length === 0 && accountId && !seedAttempted.current) {
        seedAttempted.current = true;
        const seeded = await seedDefaultPipeline();
        if (seeded) list = await loadPipelines();
      }

      if (cancelled) return;
      setPipelines(list);
      if (list.length > 0) {
        setSelectedPipelineId((prev) =>
          prev && list.some((p) => p.id === prev) ? prev : list[0].id
        );
      } else {
        setSelectedPipelineId('');
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [loadPipelines, seedDefaultPipeline, accountId]);

  // Load stages + deals whenever selected pipeline changes.
  // Clearing on no-selection is a legitimate sync with URL/prop
  // state; the load completion uses async setters inside promise
  // callbacks (not synchronous in the effect body).
  useEffect(() => {
    if (!selectedPipelineId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStages([]);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDeals([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const [s, d] = await Promise.all([
        loadStages(selectedPipelineId),
        loadDeals(selectedPipelineId),
      ]);
      if (cancelled) return;
      setStages(s);
      setDeals(d);
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedPipelineId, loadStages, loadDeals]);

  const refreshPipelines = useCallback(async () => {
    const list = await loadPipelines();
    setPipelines(list);
    if (list.length === 0) setSelectedPipelineId('');
    else if (!list.some((p) => p.id === selectedPipelineId))
      setSelectedPipelineId(list[0].id);
  }, [loadPipelines, selectedPipelineId]);

  const refreshStages = useCallback(async () => {
    if (!selectedPipelineId) return;
    setStages(await loadStages(selectedPipelineId));
  }, [loadStages, selectedPipelineId]);

  const refreshDeals = useCallback(async () => {
    if (!selectedPipelineId) return;
    setDeals(await loadDeals(selectedPipelineId));
  }, [loadDeals, selectedPipelineId]);

  const handleDealMoved = useCallback(
    async (dealId: string, newStageId: string) => {
      // Optimistic update — board already animated; just persist.
      setDeals((prev) =>
        prev.map((d) => (d.id === dealId ? { ...d, stage_id: newStageId } : d))
      );
      const { error } = await supabase
        .from('deals')
        .update({ stage_id: newStageId })
        .eq('id', dealId);
      if (error) {
        toast.error(t('toastFailedMoveDeal'));
        refreshDeals();
      }
    },
    [supabase, refreshDeals, t]
  );

  const handleAddDeal = useCallback(
    (stageId?: string) => {
      setEditingDeal(null);
      setDefaultStageId(stageId ?? stages[0]?.id ?? '');
      setDealFormOpen(true);
    },
    [stages]
  );

  const handleEditDeal = useCallback((deal: Deal) => {
    setEditingDeal(deal);
    setDefaultStageId(deal.stage_id);
    setDealFormOpen(true);
  }, []);

  async function handleCreatePipeline() {
    const name = newPipelineName.trim();
    if (!name) return;
    setCreating(true);

    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) {
      setCreating(false);
      return;
    }
    // pipelines.account_id is NOT NULL post-017 with no DB default.
    if (!accountId) {
      toast.error(t('toastNotLinkedToAccount'));
      setCreating(false);
      return;
    }

    const { data: pipeline, error } = await supabase
      .from('pipelines')
      .insert({ user_id: user.id, account_id: accountId, name })
      .select()
      .single();

    if (error || !pipeline) {
      toast.error(t('toastFailedCreatePipeline'));
      setCreating(false);
      return;
    }

    const stagesPayload = SPEC_DEFAULT_STAGES.map((s) => ({
      pipeline_id: pipeline.id,
      name: t(`defaultStages.${s.nameKey}`),
      color: s.color,
      position: s.position,
    }));
    await supabase.from('pipeline_stages').insert(stagesPayload);

    setNewPipelineName('');
    setNewPipelineOpen(false);
    setSelectedPipelineId(pipeline.id);
    await refreshPipelines();
    setCreating(false);
    toast.success(t('toastPipelineCreated'));
  }

  const selectedPipeline = pipelines.find((p) => p.id === selectedPipelineId);

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const visibleDeals = useMemo(() => {
    if (!trimmedQuery) return deals;
    return deals.filter((d) => {
      const haystack = [d.title, d.contact?.name ?? '', d.contact?.phone ?? '']
        .join(' ')
        .toLowerCase();
      return haystack.includes(trimmedQuery);
    });
  }, [deals, trimmedQuery]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <Skeleton className="h-9 w-48" />
          <Skeleton className="h-9 w-28" />
        </div>
        <div className="flex gap-4">
          {[1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-96 w-[324px] rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header. Sticky and blurred so the board scrolls under it; the
          negative margins take it back out to the main's edges, which is
          what makes the blur span the full width. */}
      <header className="border-border-button-default bg-background/85 sticky top-0 z-30 -mx-4 border-b px-4 backdrop-blur-xl sm:-mx-6 sm:px-6 lg:-mx-3 lg:px-3">
        <div className="flex flex-col gap-3.5 py-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <span className="border-border-button-default bg-background-primary-default text-primary flex size-8 shrink-0 items-center justify-center rounded-lg border shadow-xs">
              <RiGitBranchLine className="size-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-text-tertiary text-xs font-medium tracking-wide uppercase">
                {t('breadcrumb')}
              </p>
              {/* The pipeline name is the page title, so the visible switcher
                  is styled as one and the h1 carries the semantics. */}
              <h1 className="sr-only">
                {selectedPipeline?.name ?? t('selectPipeline')}
              </h1>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <DropdownMenu>
                  <DropdownMenuTrigger className="text-text-primary hover:text-text-secondary focus-visible:ring-border-focus-ring inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg text-base font-semibold tracking-tight transition-colors outline-none focus-visible:ring-2 sm:text-lg">
                    <span className="truncate">
                      {selectedPipeline?.name ?? t('selectPipeline')}
                    </span>
                    <RiArrowDownSLine
                      className="text-foreground-icon-secondary size-4 shrink-0"
                      aria-hidden
                    />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-64">
                    {pipelines.length === 0 && (
                      <DropdownMenuItem disabled>
                        {t('noPipelinesYet')}
                      </DropdownMenuItem>
                    )}
                    {pipelines.map((p) => (
                      <DropdownMenuItem
                        key={p.id}
                        onClick={() => setSelectedPipelineId(p.id)}
                        className={
                          p.id === selectedPipelineId ? 'text-link' : undefined
                        }
                      >
                        <RiGitBranchLine className="mr-2 size-4" aria-hidden />
                        {p.name}
                      </DropdownMenuItem>
                    ))}
                    <DropdownMenuSeparator />
                    {selectedPipeline && (
                      <DropdownMenuItem onClick={() => setSettingsOpen(true)}>
                        <RiSettings3Line className="mr-2 size-4" aria-hidden />
                        {t('managePipelines')}
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>

                <span className="border-border-button-default bg-background-secondary-default text-text-secondary inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs">
                  <RiSparklingLine
                    className="text-primary size-3"
                    aria-hidden
                  />
                  {t('dealsCount', { count: visibleDeals.length })}
                </span>

                {selectedPipeline && (
                  <PipelineSummary
                    stages={stages}
                    deals={visibleDeals}
                    currency={defaultCurrency}
                  />
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 sm:w-64 sm:flex-initial">
              <RiSearchLine
                className="text-text-tertiary pointer-events-none absolute start-3 top-1/2 size-3.5 -translate-y-1/2"
                aria-hidden
              />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  // Escape backs out of the filter, the way it backs out of
                  // any other transient state.
                  if (e.key === 'Escape') setSearchQuery('');
                }}
                placeholder={t('searchPlaceholder')}
                aria-label={t('searchPlaceholder')}
                className="h-8 ps-8 pe-7 text-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={t('clearSearch')}
                  className="text-text-tertiary hover:text-text-primary focus-visible:ring-border-focus-ring absolute end-2 top-1/2 flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded transition-colors outline-none focus-visible:ring-2"
                >
                  <RiCloseLine className="size-3.5" aria-hidden />
                </button>
              )}
            </div>

            <GatedButton
              variant="outline"
              canAct={canEditSettings}
              gateReason={tGate('reasons.createPipelines')}
              onClick={() => setNewPipelineOpen(true)}
            >
              <RiAddLine className="mr-1 size-4" aria-hidden />
              {t('addPipeline')}
            </GatedButton>
            <GatedButton
              canAct={canCreateDeals}
              gateReason={tGate('reasons.createDeals')}
              disabled={!selectedPipelineId || stages.length === 0}
              onClick={() => handleAddDeal()}
            >
              <RiAddLine className="mr-1 size-4" aria-hidden />
              {t('addDeal')}
            </GatedButton>
          </div>
        </div>
      </header>

      {/* Board */}
      {pipelines.length === 0 ? (
        <div className="border-border-button-default bg-background-secondary-default flex flex-col items-center justify-center rounded-xl border border-dashed py-20">
          <span className="bg-background-tertiary-default text-foreground-icon-secondary flex size-12 items-center justify-center rounded-full">
            <RiGitBranchLine className="size-6" aria-hidden />
          </span>
          <h3 className="text-title-3-medium text-text-primary mt-4">
            {t('noPipelinesYet')}
          </h3>
          <p className="text-body-regular text-text-secondary mt-1">
            {t('createToStartTracking')}
          </p>
          <GatedButton
            canAct={canEditSettings}
            gateReason={tGate('reasons.createPipelines')}
            onClick={() => setNewPipelineOpen(true)}
            className="mt-4"
          >
            <RiAddLine className="mr-1 size-4" aria-hidden />
            {t('createPipeline')}
          </GatedButton>
        </div>
      ) : trimmedQuery && visibleDeals.length === 0 ? (
        <div className="border-border-button-default flex flex-col items-center justify-center rounded-xl border border-dashed py-16">
          <p className="text-body-regular text-text-secondary">
            {t('noMatches', { query: searchQuery.trim() })}
          </p>
          <Button
            variant="ghost"
            onClick={() => setSearchQuery('')}
            className="mt-2"
          >
            {t('clearSearch')}
          </Button>
        </div>
      ) : (
        <PipelineBoard
          stages={stages}
          deals={visibleDeals}
          onDealMoved={handleDealMoved}
          onAddDeal={handleAddDeal}
          onEditDeal={handleEditDeal}
        />
      )}

      {/* New Pipeline Dialog */}
      <Dialog open={newPipelineOpen} onOpenChange={setNewPipelineOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('newPipeline')}</DialogTitle>
          </DialogHeader>
          <div className="py-2">
            <Label>{t('pipelineName')}</Label>
            <Input
              value={newPipelineName}
              onChange={(e) => setNewPipelineName(e.target.value)}
              placeholder={t('pipelineNamePlaceholder')}
              className="mt-2"
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCreatePipeline();
              }}
            />
            <p className="text-body-2-regular text-text-tertiary mt-2">
              {t('defaultStagesDesc')}
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewPipelineOpen(false)}>
              {t('cancel')}
            </Button>
            <Button
              onClick={handleCreatePipeline}
              disabled={creating || !newPipelineName.trim()}
            >
              {creating ? t('creating') : t('createPipelineBtn')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Pipeline Settings */}
      {selectedPipeline && (
        <PipelineSettings
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          pipeline={selectedPipeline}
          stages={stages}
          onPipelinesChanged={refreshPipelines}
          onStagesChanged={refreshStages}
          onCreateNewPipeline={() => {
            setSettingsOpen(false);
            setNewPipelineOpen(true);
          }}
        />
      )}

      {/* Deal Form (Sheet) */}
      <DealForm
        open={dealFormOpen}
        onOpenChange={setDealFormOpen}
        deal={editingDeal}
        pipelineId={selectedPipelineId}
        stages={stages}
        defaultStageId={defaultStageId}
        onSaved={refreshDeals}
      />
    </div>
  );
}

/**
 * The pipeline's headline numbers, inline next to its name.
 *
 * The board already carries each stage's total and its share of the
 * whole, so a strip of metric tiles above it would repeat the same story
 * in a louder voice. What is left here is the two figures the columns
 * cannot give you: the open total, and the weighted one.
 */
function PipelineSummary({
  stages,
  deals,
  currency,
}: {
  stages: PipelineStage[];
  deals: Deal[];
  currency: string;
}) {
  const t = useTranslations('Pipelines.summary');
  const [open, setOpen] = useState(false);
  const summary = useMemo(
    () => summarizePipeline(stages, deals),
    [stages, deals]
  );

  // A row of zeroes is noise. With nothing open there is nothing to say.
  if (summary.openCount === 0) return null;

  return (
    <dl className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs">
      <div className="flex items-baseline gap-1.5">
        <dt className="text-text-tertiary">{t('openValue')}</dt>
        <dd className="text-text-primary font-medium tabular-nums">
          {formatCurrency(summary.openValue, currency)}
        </dd>
      </div>
      <div className="flex items-baseline gap-1.5">
        <dt className="text-text-tertiary">{t('weightedValue')}</dt>
        <dd className="text-text-primary flex items-center gap-1 font-medium tabular-nums">
          {formatCurrency(summary.weightedValue, currency)}
          <TooltipTrigger delay={200} isOpen={open} onOpenChange={setOpen}>
            <Focusable>
              <button
                type="button"
                aria-label={t('howCalculated', { label: t('weightedValue') })}
                onClick={() => setOpen((v) => !v)}
                className="text-foreground-icon-secondary hover:text-foreground-icon-primary focus-visible:ring-border-focus-ring flex cursor-pointer items-center justify-center rounded-full transition-colors outline-none focus-visible:ring-2"
              >
                <RiInformationFill className="size-3.5" aria-hidden />
              </button>
            </Focusable>
            <Tooltip size="md">{t('weightedValueTooltip')}</Tooltip>
          </TooltipTrigger>
        </dd>
      </div>
    </dl>
  );
}
