'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';

import { Switch } from '@/components/ui/switch';
import { McpLogo } from '@/components/settings/mcp-logo';

import { MAX_MCP_SERVERS_PER_AGENT } from '@/lib/ai/mcp/limits';

interface ServerOption {
  id: string;
  name: string;
  url: string;
  is_active: boolean;
  icon?: string | null;
}

/**
 * Pick which of the account's MCP servers an agent may call. Servers
 * themselves are managed in Settings → MCP servers.
 */
export function McpAssign({
  value,
  onChange,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const t = useTranslations('Agents.mcp');
  const [servers, setServers] = useState<ServerOption[] | null>(null);

  useEffect(() => {
    let live = true;
    fetch('/api/ai/mcp-servers', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { servers: [] }))
      .then((j) => live && setServers(j.servers ?? []))
      .catch(() => live && setServers([]));
    return () => {
      live = false;
    };
  }, []);

  const toggle = (id: string) =>
    onChange(
      value.includes(id)
        ? value.filter((x) => x !== id)
        : [...value, id].slice(0, MAX_MCP_SERVERS_PER_AGENT)
    );

  return (
    <div className="space-y-2">
      <div>
        <p className="text-foreground text-sm font-medium">{t('title')}</p>
        <p className="text-muted-foreground text-xs">{t('hint')}</p>
      </div>
      {servers === null ? null : servers.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {t('none')}{' '}
          <Link
            href="/settings?tab=mcp"
            className="text-primary font-medium hover:underline"
          >
            {t('manage')}
          </Link>
        </p>
      ) : (
        <>
          <ul className="divide-border-button-default border-border-button-default divide-y rounded-xl border">
            {servers.map((s) => {
              const on = value.includes(s.id);
              return (
                <li key={s.id}>
                  <div className="flex items-center gap-3 px-4 py-3">
                    <McpLogo icon={s.icon} url={s.url} />
                    <label
                      htmlFor={`mcp-${s.id}`}
                      className="min-w-0 flex-1 cursor-pointer"
                    >
                      <span className="text-foreground block truncate text-sm font-medium">
                        {s.name}
                        {!s.is_active && (
                          <span className="text-muted-foreground ms-2 text-xs">
                            {t('paused')}
                          </span>
                        )}
                      </span>
                      <span className="text-muted-foreground block truncate text-xs">
                        {s.url}
                      </span>
                    </label>
                    <Switch
                      id={`mcp-${s.id}`}
                      checked={on}
                      onCheckedChange={() => toggle(s.id)}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
          <Link
            href="/settings?tab=mcp"
            className="text-primary text-xs font-medium hover:underline"
          >
            {t('manage')}
          </Link>
        </>
      )}
    </div>
  );
}
