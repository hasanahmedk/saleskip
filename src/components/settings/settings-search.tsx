'use client';

import { useEffect, type RefObject } from 'react';
import { Search, X } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Input } from '@/components/ui/input';

/**
 * "Find a setting" — filters the rail as you type. Press "/" anywhere on
 * the page to jump here, Escape to clear.
 */
export function SettingsSearch({
  value,
  onChange,
  inputRef,
}: {
  value: string;
  onChange: (next: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const t = useTranslations('Settings.search');

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      // Not while the user is typing somewhere else.
      const target = event.target as HTMLElement | null;
      if (
        target?.closest('input, textarea, select, [contenteditable="true"]')
      ) {
        return;
      }
      event.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inputRef]);

  return (
    <div className="relative">
      <Search
        className="text-foreground-icon-tertiary pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2"
        aria-hidden
      />
      <Input
        ref={inputRef}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !value) return;
          event.preventDefault();
          onChange('');
        }}
        placeholder={t('placeholder')}
        aria-label={t('label')}
        autoComplete="off"
        className="ps-9 pe-9"
      />
      {value ? (
        <button
          type="button"
          onClick={() => {
            onChange('');
            inputRef.current?.focus();
          }}
          aria-label={t('clear')}
          className="text-foreground-icon-secondary hover:bg-background-secondary-hover hover:text-foreground-icon-hover focus-visible:ring-border-focus-ring absolute end-1.5 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md transition-colors duration-150 focus-visible:ring-2 focus-visible:outline-none"
        >
          <X className="size-3.5" />
        </button>
      ) : (
        <kbd
          aria-hidden
          className="border-border-button-default bg-background-primary-default text-caption-1-regular text-text-tertiary pointer-events-none absolute end-2.5 top-1/2 hidden -translate-y-1/2 rounded-sm border px-1.5 sm:block"
        >
          /
        </kbd>
      )}
    </div>
  );
}
