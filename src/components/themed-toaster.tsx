"use client";

import { useSyncExternalStore, type CSSProperties } from "react";
import { Toaster } from "sonner";

import { useTheme } from "@/hooks/use-theme";
import { DEFAULT_MODE } from "@/lib/themes";

// Returns false during SSR and the first hydration render, true after —
// the sanctioned (warning-free, no setState-in-effect) way to diverge
// server vs client. Lets us match the server-rendered default on first
// paint, then adopt the real mode.
const noopSubscribe = () => () => {};
function useIsClient() {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

/**
 * Toaster wrapper that tracks the active light/dark mode.
 *
 * Lives inside <ThemeProvider> (see layout.tsx) so it can read the
 * current mode and hand it to sonner. Colors are driven off the same
 * CSS tokens as the rest of the app, so a toast looks at home in
 * either mode without a second palette to maintain.
 *
 * The theme is gated behind `useIsClient`: the server renders
 * DEFAULT_MODE, so first client paint must too, otherwise a light-mode
 * user hydrates with a different sonner `theme` attribute than the
 * server emitted and React logs a hydration mismatch.
 */
export function ThemedToaster() {
  const { mode } = useTheme();
  const isClient = useIsClient();
  return (
    <Toaster
      theme={isClient ? mode : DEFAULT_MODE}
      position="top-right"
      // Below the status bar / notch on phones (viewport-fit=cover makes the
      // safe-area insets real), and clear of the screen edge on desktop.
      offset={{ top: 16, right: 16 }}
      mobileOffset={{
        top: "calc(env(safe-area-inset-top) + 8px)",
        right: 12,
        left: 12,
        bottom: "calc(env(safe-area-inset-bottom) + 12px)",
      }}
      // Never more than three at once: a burst (import outcomes, repeated
      // failures) stacks behind the newest instead of covering the page.
      visibleToasts={3}
      toastOptions={{
        // Drive Sonner's own variables from the BoardUI tokens, so every
        // variant (and its description text) follows light and dark.
        style: {
          "--normal-bg": "var(--popover)",
          "--normal-border": "var(--border)",
          "--normal-text": "var(--popover-foreground)",
          borderRadius: "16px",
        } as CSSProperties,
      }}
    />
  );
}
