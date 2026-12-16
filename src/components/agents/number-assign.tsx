'use client';

import { useTranslations } from 'next-intl';

import { Switch } from '@/components/ui/switch';
import { useWhatsappNumbers } from '@/hooks/use-whatsapp-numbers';

/**
 * Pick which WhatsApp numbers an agent answers on. Nothing selected means
 * every number. Hidden while the account has a single number.
 */
export function NumberAssign({
  value,
  onChange,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const t = useTranslations('Agents.numbers');
  const numbers = useWhatsappNumbers();
  if (numbers.length < 2) return null;

  const toggle = (id: string) =>
    onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);

  return (
    <div className="space-y-2">
      <div>
        <p className="text-foreground text-sm font-medium">{t('title')}</p>
        <p className="text-muted-foreground text-xs">
          {value.length === 0 ? t('hintAll') : t('hintSome')}
        </p>
      </div>
      <ul className="divide-border-button-default border-border-button-default divide-y rounded-xl border">
        {numbers.map((n) => (
          <li key={n.id} className="flex items-center gap-3 px-4 py-3">
            <label
              htmlFor={`number-${n.id}`}
              className="text-foreground min-w-0 flex-1 cursor-pointer truncate text-sm font-medium"
            >
              {n.name}
            </label>
            <Switch
              id={`number-${n.id}`}
              checked={value.includes(n.id)}
              onCheckedChange={() => toggle(n.id)}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
