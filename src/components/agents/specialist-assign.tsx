'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';

import { Switch } from '@/components/ui/switch';

import { MAX_DELEGATES_PER_AGENT } from '@/lib/ai/delegate-limits';

interface SpecialistOption {
  id: string;
  name: string;
  description: string | null;
  role?: string;
  is_active: boolean;
}

/**
 * Pick which specialist agents a customer-facing agent may ask for
 * information. Specialists never talk to customers themselves.
 */
export function SpecialistAssign({
  value,
  onChange,
  excludeId,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  excludeId?: string;
}) {
  const t = useTranslations('Agents.specialists');
  const [options, setOptions] = useState<SpecialistOption[] | null>(null);

  useEffect(() => {
    let live = true;
    fetch('/api/ai/agents', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { agents: [] }))
      .then((j) => {
        if (!live) return;
        const list = (j.agents ?? []) as SpecialistOption[];
        setOptions(
          list.filter((a) => a.role === 'specialist' && a.id !== excludeId)
        );
      })
      .catch(() => live && setOptions([]));
    return () => {
      live = false;
    };
  }, [excludeId]);

  if (options === null || options.length === 0) return null;

  const toggle = (id: string) =>
    onChange(
      value.includes(id)
        ? value.filter((x) => x !== id)
        : [...value, id].slice(0, MAX_DELEGATES_PER_AGENT)
    );

  return (
    <div className="space-y-2">
      <div>
        <p className="text-foreground text-sm font-medium">{t('title')}</p>
        <p className="text-muted-foreground text-xs">{t('hint')}</p>
      </div>
      <ul className="divide-border-button-default border-border-button-default divide-y rounded-xl border">
        {options.map((s) => (
          <li key={s.id} className="flex items-center gap-4 px-4 py-3">
            <label
              htmlFor={`spec-${s.id}`}
              className="min-w-0 flex-1 cursor-pointer"
            >
              <span className="text-foreground block truncate text-sm font-medium">
                {s.name}
                {!s.is_active && (
                  <span className="text-muted-foreground ms-2 text-xs font-normal">
                    {t('paused')}
                  </span>
                )}
              </span>
              {s.description && (
                <span className="text-muted-foreground block text-xs">
                  {s.description}
                </span>
              )}
            </label>
            <Switch
              id={`spec-${s.id}`}
              checked={value.includes(s.id)}
              onCheckedChange={() => toggle(s.id)}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
