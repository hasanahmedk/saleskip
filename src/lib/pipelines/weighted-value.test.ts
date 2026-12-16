import { describe, expect, it } from 'vitest';
import type { Deal, PipelineStage } from '@/types';
import { computeStageProbability, summarizePipeline } from './weighted-value';

const stage = (id: string, position: number): PipelineStage => ({
  id,
  pipeline_id: 'p1',
  name: id,
  position,
  color: '#000',
  created_at: '2026-01-01T00:00:00.000Z',
});

const deal = (over: Partial<Deal>): Deal => ({
  id: 'd',
  user_id: 'u',
  pipeline_id: 'p1',
  stage_id: 's1',
  contact_id: 'c',
  title: 't',
  value: 0,
  created_at: '2026-01-01T00:00:00.000Z',
  ...over,
});

const STAGES = [
  stage('s1', 0),
  stage('s2', 1),
  stage('s3', 2),
  stage('s4', 3),
  stage('s5', 4),
];

describe('computeStageProbability', () => {
  it('runs 10% -> 90% across the middle stages and 100% on the last', () => {
    expect(computeStageProbability(STAGES[0], STAGES)).toBeCloseTo(0.1);
    expect(computeStageProbability(STAGES[1], STAGES)).toBeCloseTo(0.3667, 3);
    expect(computeStageProbability(STAGES[3], STAGES)).toBeCloseTo(0.9);
    expect(computeStageProbability(STAGES[4], STAGES)).toBe(1);
  });

  it('treats a single-stage pipeline as certain', () => {
    const only = [stage('s1', 0)];
    expect(computeStageProbability(only[0], only)).toBe(1);
  });

  it('returns 0 for a stage that is not in the list', () => {
    expect(computeStageProbability(stage('ghost', 9), STAGES)).toBe(0);
  });

  it("expects a position-sorted list — the index is the stage's rank", () => {
    const reversed = [...STAGES].reverse();
    // s5 is the last stage, so in a sorted list it is worth 100%...
    expect(computeStageProbability(STAGES[4], STAGES)).toBe(1);
    // ...and in a reversed list it is read as the first stage instead.
    expect(computeStageProbability(STAGES[4], reversed)).toBeCloseTo(0.1);
  });
});

describe('summarizePipeline', () => {
  it('counts only deals that are neither won nor lost', () => {
    const summary = summarizePipeline(STAGES, [
      deal({ id: 'a', value: 100 }),
      deal({ id: 'b', value: 50, status: 'won' }),
      deal({ id: 'c', value: 25, status: 'lost' }),
      deal({ id: 'd', value: 10, status: 'open' }),
    ]);
    expect(summary.openCount).toBe(2);
    expect(summary.openValue).toBe(110);
  });

  it('treats a missing status as open', () => {
    const summary = summarizePipeline(STAGES, [deal({ value: 40 })]);
    expect(summary.openCount).toBe(1);
    expect(summary.openValue).toBe(40);
  });

  it('weights each open deal by its own stage', () => {
    const summary = summarizePipeline(STAGES, [
      deal({ id: 'a', stage_id: 's1', value: 100 }),
      deal({ id: 'b', stage_id: 's5', value: 100 }),
    ]);
    // 100 * 0.1 + 100 * 1
    expect(summary.weightedValue).toBeCloseTo(110);
  });

  it('still counts an open deal whose stage is missing, but cannot weight it', () => {
    const summary = summarizePipeline(STAGES, [
      deal({ id: 'a', stage_id: 'gone', value: 100 }),
    ]);
    expect(summary.openCount).toBe(1);
    expect(summary.openValue).toBe(100);
    expect(summary.weightedValue).toBe(0);
  });

  it('sorts the stages itself, so callers can pass them in any order', () => {
    const reversed = [...STAGES].reverse();
    const summary = summarizePipeline(reversed, [
      deal({ id: 'a', stage_id: 's1', value: 100 }),
      deal({ id: 'b', stage_id: 's5', value: 100 }),
    ]);
    expect(summary.weightedValue).toBeCloseTo(110);
  });

  it('returns zeroes for an empty pipeline', () => {
    expect(summarizePipeline([], [])).toEqual({
      openCount: 0,
      openValue: 0,
      weightedValue: 0,
    });
  });
});
