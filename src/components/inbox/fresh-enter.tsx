"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Anything that arrived within this window counts as "just now". */
const FRESH_MS = 4000;

/**
 * Wraps a list row or message that may have just arrived. Only an item
 * whose timestamp is within a few seconds of mounting gets the subtle
 * `.enter-fresh` transition; everything else (first page load, pagination,
 * filter changes) renders still. The decision is made once, at mount.
 */
export function FreshEnter({
  at,
  className,
  children,
}: {
  at?: string | null;
  className?: string;
  children: ReactNode;
}) {
  const [fresh] = useState(() => {
    if (!at) return false;
    const ts = Date.parse(at);
    return Number.isFinite(ts) && Math.abs(Date.now() - ts) < FRESH_MS;
  });
  return <div className={cn(fresh && "enter-fresh", className)}>{children}</div>;
}
