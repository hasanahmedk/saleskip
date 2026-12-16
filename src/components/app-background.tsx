"use client";

import { useTheme } from "@/hooks/use-theme";
import { GradientWave } from "@/components/ui/gradient-wave";

/**
 * The app-wide page ground.
 *
 * Mounted once in the root layout, behind everything. Content surfaces
 * (cards, panels, message bubbles) keep their own opaque backgrounds, so
 * this shows in the gaps between them rather than under body text —
 * the gradient is the ground, not a backdrop for reading.
 *
 * The solid background colour on the wrapper is the fallback: if WebGL is
 * unavailable the GradientWave logs and renders nothing, and the app still
 * has a correctly-themed ground rather than an unpainted page.
 */

// Kept deliberately low-contrast. A page ground that competes with the
// content on top of it costs more legibility than it buys atmosphere.
const LIGHT = ["#e0f2fe", "#f8fafc", "#bae6fd", "#f8fafc", "#e0f2fe", "#f0f9ff"];
const DARK = ["#082f49", "#0c4a6e", "#042f4a", "#0c4a6e", "#06283d", "#0a3a5c"];

export function AppBackground() {
  const { mode } = useTheme();

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-background"
    >
      <GradientWave colors={mode === "dark" ? DARK : LIGHT} />
    </div>
  );
}
