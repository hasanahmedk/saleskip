'use client';

import { Moon, Sun } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { useTheme } from '@/hooks/use-theme';
import { MODES, type Mode } from '@/lib/themes';
import { cn } from '@/lib/utils';

/**
 * The light/dark picker.
 *
 * One control, applied and persisted immediately: the change is a single
 * attribute swap on <html>, so there is nothing to roll back and no save
 * button. Persistence is localStorage only (device-scoped); the boot script
 * in layout.tsx replays the choice before first paint on later loads.
 *
 * There used to be a second control here, an accent-colour grid with five
 * palettes. The BoardUI design system ships one look, so the accent axis
 * was removed rather than left as a dead option.
 *
 * Renders bare — the surrounding SettingsGroup owns the label, the
 * description and the card.
 */
export function ModePicker() {
  const { mode, setMode } = useTheme();
  const t = useTranslations('Settings.appearance');

  return (
    <div role="radiogroup" aria-label={t('colorMode')}>
      {MODES.map((m) => (
        <ModeRow
          key={m}
          mode={m}
          isActive={m === mode}
          onPick={() => setMode(m)}
        />
      ))}
    </div>
  );
}

/**
 * One mode per row, the whole row is the target. The radio dot is drawn
 * here rather than pulled from the RadioGroup primitive so the row can
 * own the click area — a 16px dot is a poor target on a phone.
 */
function ModeRow({
  mode,
  isActive,
  onPick,
}: {
  mode: Mode;
  isActive: boolean;
  onPick: () => void;
}) {
  const t = useTranslations('Settings.appearance');
  const Icon = mode === 'light' ? Sun : Moon;
  return (
    <button
      type="button"
      role="radio"
      onClick={onPick}
      aria-checked={isActive}
      aria-label={t('useMode', { mode: t(`modes.${mode}`) })}
      className={cn(
        'flex min-h-[56px] w-full items-center gap-3 py-2.5 pe-2.5 text-left',
        'border-separator-border border-b last:border-b-0',
        'hover:bg-background-secondary-hover transition-colors duration-150',
        'focus-visible:ring-border-focus-ring focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset'
      )}
    >
      <span className="bg-background-primary-default text-foreground-icon-secondary flex size-8 shrink-0 items-center justify-center rounded-lg shadow-xs">
        <Icon className="size-4" />
      </span>
      <span className="text-body-regular text-text-primary flex-1">
        {t(`modes.${mode}`)}
      </span>
      <span
        aria-hidden
        className={cn(
          'flex size-4 shrink-0 items-center justify-center rounded-full border',
          isActive
            ? 'border-accent-600 bg-accent-600'
            : 'border-border-button-hover bg-background-primary-default'
        )}
      >
        {isActive && <span className="size-1.5 rounded-full bg-white" />}
      </span>
    </button>
  );
}
