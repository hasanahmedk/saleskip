/**
 * Single source of truth for the mode catalog.
 *
 * The CSS variables themselves live in `src/app/globals.css` under
 * `html[data-mode="..."]` blocks — that file is the one we paste
 * theme tokens into. This module only carries the metadata the UI
 * (settings picker, no-flash boot script) needs.
 *
 * The app used to expose a second axis here, the accent theme
 * (violet / emerald / cobalt / amber / rose). The BoardUI design
 * system ships one look, so that axis is gone: `data-theme` is no
 * longer written or read, and an old `wacrm.theme` value left in
 * localStorage is ignored.
 */

/**
 * MODE — the light/dark dimension.
 *
 * The CSS variables live in `src/app/globals.css` under
 * `html[data-mode="..."]` blocks. Applied at runtime via
 * `document.documentElement.dataset.mode`. Light is the default: the
 * design system is a light-only spec, and dark is derived from its
 * navy tokens rather than being a separate palette.
 */
export const MODES = ["light", "dark"] as const;

export type Mode = (typeof MODES)[number];

export const DEFAULT_MODE: Mode = "light";

export const MODE_STORAGE_KEY = "wacrm.mode";

export function isMode(value: unknown): value is Mode {
  return (
    typeof value === "string" && (MODES as ReadonlyArray<string>).includes(value)
  );
}
