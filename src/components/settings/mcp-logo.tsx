'use client';

import { useState } from 'react';
import { Plug } from 'lucide-react';

import { cn } from '@/lib/utils';

/** The favicon at the server's own origin. Never a third-party lookup. */
export function siteIconUrl(serverUrl: string): string | null {
  try {
    const u = new URL(serverUrl);
    return u.protocol === 'https:' || u.protocol === 'http:'
      ? `${u.origin}/favicon.ico`
      : null;
  } catch {
    return null;
  }
}

/**
 * Logo for an MCP server: the custom one when set, otherwise the site's
 * favicon, otherwise a plug glyph.
 */
export function McpLogo({
  icon,
  url,
  className,
}: {
  icon?: string | null;
  url: string;
  className?: string;
}) {
  const src = icon || siteIconUrl(url);
  // Remember which address failed, so a new logo gets a fresh try.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = failedSrc === src;
  return (
    <span
      aria-hidden
      className={cn(
        'border-border-button-default bg-background-primary-default flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border',
        className,
      )}
    >
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          className="size-6 object-contain"
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(src)}
        />
      ) : (
        <Plug className="text-muted-foreground size-4" />
      )}
    </span>
  );
}

/** Downscale a picked image to a 64px PNG data URL. */
export async function imageToIcon(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  const scale = Math.min(size / bitmap.width, size / bitmap.height);
  const w = bitmap.width * scale;
  const h = bitmap.height * scale;
  ctx.drawImage(bitmap, (size - w) / 2, (size - h) / 2, w, h);
  bitmap.close();
  return canvas.toDataURL('image/png');
}
