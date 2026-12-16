'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';

import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import type { LeadCaptureSettings } from '@/lib/ai/lead';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

/**
 * "Fill the CRM" settings shared by the default agent (Setup) and the
 * extra agents (roster): capture on/off, tag, and opening a deal for
 * qualified leads in a chosen pipeline.
 */
export function LeadCaptureFields({
  value,
  onChange,
  disabled,
}: {
  value: LeadCaptureSettings;
  onChange: (next: LeadCaptureSettings) => void;
  disabled?: boolean;
}) {
  const t = useTranslations('Agents.leadCapture');
  const { accountId } = useAuth();
  const [pipelines, setPipelines] = useState<{ id: string; name: string }[]>([]);

  useEffect(() => {
    if (!accountId) return;
    void createClient()
      .from('pipelines')
      .select('id, name')
      .eq('account_id', accountId)
      .order('created_at')
      .then(({ data }) => setPipelines((data as typeof pipelines | null) ?? []));
  }, [accountId]);

  const set = (patch: Partial<LeadCaptureSettings>) =>
    onChange({ ...value, ...patch });

  return (
    <div className="border-border-button-default space-y-3 rounded-xl border p-3">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-body-medium text-text-primary">{t('title')}</p>
          <p className="text-muted-foreground text-xs">{t('desc')}</p>
        </div>
        <Switch
          checked={value.enabled}
          onCheckedChange={(v) => set({ enabled: v })}
          disabled={disabled}
          aria-label={t('title')}
        />
      </div>

      {value.enabled && (
        <>
          <div className="flex items-center justify-between gap-4">
            <Label>{t('tag')}</Label>
            <Switch
              checked={value.tag}
              onCheckedChange={(v) => set({ tag: v })}
              disabled={disabled}
            />
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <Label>{t('createDeal')}</Label>
              <p className="text-muted-foreground text-xs">{t('createDealDesc')}</p>
            </div>
            <Switch
              checked={value.create_deal}
              onCheckedChange={(v) =>
                set({
                  create_deal: v,
                  pipeline_id: v ? (value.pipeline_id ?? pipelines[0]?.id ?? null) : value.pipeline_id,
                })
              }
              disabled={disabled || pipelines.length === 0}
            />
          </div>

          {value.create_deal && (
            <div className="space-y-2">
              <Label>{t('pipeline')}</Label>
              <Select
                value={value.pipeline_id ?? undefined}
                onValueChange={(v) => set({ pipeline_id: v })}
                disabled={disabled}
              >
                <SelectTrigger>
                  <SelectValue placeholder={t('pipelinePlaceholder')} />
                </SelectTrigger>
                <SelectContent>
                  {pipelines.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-muted-foreground text-xs">{t('pipelineHint')}</p>
            </div>
          )}
          {pipelines.length === 0 && (
            <p className="text-muted-foreground text-xs">{t('noPipelines')}</p>
          )}
        </>
      )}
    </div>
  );
}
