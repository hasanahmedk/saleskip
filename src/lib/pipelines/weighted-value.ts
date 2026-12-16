/**
 * Pipeline maths shared by the board header and anything else that needs
 * to talk about "what is this pipeline worth".
 *
 * Kept out of the components so the weighting rule has one definition and
 * one set of tests rather than being re-derived per surface.
 */

import type { Deal, PipelineStage } from '@/types';
import { sortByPosition } from './stage-sync';

/**
 * Per-stage probability used for the weighted figure.
 *
 * First stage is worth ~10%, stages interpolate up to 90%, and the final
 * stage counts as 100% because the default pipelines end in Won. This is a
 * convention, not a measurement — it is documented in the tooltip so nobody
 * reads the weighted number as a forecast.
 */
export function computeStageProbability(
  stage: PipelineStage,
  sortedStages: readonly PipelineStage[]
): number {
  const n = sortedStages.length;
  if (n <= 1) return 1;
  const index = sortedStages.findIndex((s) => s.id === stage.id);
  if (index < 0) return 0;
  if (index === n - 1) return 1;
  const slots = n - 1;
  if (slots <= 1) return 0.1;
  const t = index / (slots - 1);
  return 0.1 + t * (0.9 - 0.1);
}

export interface PipelineSummary {
  /** Deals still in play — not won, not lost. */
  openCount: number;
  /** Sum of the open deals' values. */
  openValue: number;
  /** openValue weighted by each deal's stage probability. */
  weightedValue: number;
}

/**
 * A deal is open unless it has been explicitly won or lost. `status` is
 * optional on the type because rows created before migration 002 can carry
 * NULL, and those are open too.
 */
function isOpen(deal: Deal): boolean {
  return deal.status !== 'won' && deal.status !== 'lost';
}

export function summarizePipeline(
  stages: readonly PipelineStage[],
  deals: readonly Deal[]
): PipelineSummary {
  const sorted = sortByPosition(stages);
  const stageById = new Map(sorted.map((s) => [s.id, s]));

  let openCount = 0;
  let openValue = 0;
  let weightedValue = 0;

  for (const deal of deals) {
    if (!isOpen(deal)) continue;
    openCount += 1;
    const value = Number(deal.value || 0);
    openValue += value;
    const stage = stageById.get(deal.stage_id);
    // A deal whose stage is missing from the list still counts toward the
    // open total; it just cannot be weighted.
    if (stage) weightedValue += value * computeStageProbability(stage, sorted);
  }

  return { openCount, openValue, weightedValue };
}
