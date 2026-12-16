// ============================================================
// Tremor chartColors [v0.1.0] — copied from tremorlabs/tremor.
//
// The Tremor charts source uses these helpers to map a category
// name to a stable Tailwind color class (`bg-violet-500`,
// `fill-primary`, …). Tremor's "Raw" distribution is copy-paste
// — there is no `@tremor/raw` npm package — so the canonical
// approach is to vendor the file unchanged and customise locally.
//
// Source: https://github.com/tremorlabs/tremor/blob/main/src/utils/chartColors.ts
// License: Apache 2.0 (Tremor)
// ============================================================

export type ColorUtility = "bg" | "stroke" | "fill" | "text"

export const chartColors = {
  blue: {
    bg: "bg-primary",
    stroke: "stroke-primary",
    fill: "fill-primary",
    text: "text-link",
  },
  emerald: {
    bg: "bg-status-good",
    stroke: "stroke-status-good",
    fill: "fill-status-good",
    text: "text-status-good",
  },
  violet: {
    bg: "bg-bchart-5",
    stroke: "stroke-bchart-5",
    fill: "fill-bchart-5",
    text: "text-bchart-5",
  },
  amber: {
    bg: "bg-status-warning",
    stroke: "stroke-status-warning",
    fill: "fill-status-warning",
    text: "text-status-warning",
  },
  gray: {
    bg: "bg-muted",
    stroke: "stroke-muted-foreground",
    fill: "fill-muted-foreground",
    text: "text-muted-foreground",
  },
  cyan: {
    bg: "bg-bchart-4",
    stroke: "stroke-bchart-4",
    fill: "fill-bchart-4",
    text: "text-bchart-4",
  },
  pink: {
    bg: "bg-bchart-3",
    stroke: "stroke-bchart-3",
    fill: "fill-bchart-3",
    text: "text-bchart-3",
  },
  lime: {
    bg: "bg-bchart-2",
    stroke: "stroke-bchart-2",
    fill: "fill-bchart-2",
    text: "text-bchart-2",
  },
  fuchsia: {
    bg: "bg-bchart-9",
    stroke: "stroke-bchart-9",
    fill: "fill-bchart-9",
    text: "text-bchart-9",
  },
  teal: {
    bg: "bg-bchart-1",
    stroke: "stroke-bchart-1",
    fill: "fill-bchart-1",
    text: "text-bchart-1",
  },
} as const satisfies {
  [color: string]: {
    [key in ColorUtility]: string
  }
}

export type AvailableChartColorsKeys = keyof typeof chartColors

export const AvailableChartColors: AvailableChartColorsKeys[] = Object.keys(
  chartColors,
) as Array<AvailableChartColorsKeys>

export const constructCategoryColors = (
  categories: string[],
  colors: AvailableChartColorsKeys[],
): Map<string, AvailableChartColorsKeys> => {
  const categoryColors = new Map<string, AvailableChartColorsKeys>()
  categories.forEach((category, index) => {
    categoryColors.set(category, colors[index % colors.length])
  })
  return categoryColors
}

export const getColorClassName = (
  color: AvailableChartColorsKeys,
  type: ColorUtility,
): string => {
  const fallbackColor = {
    bg: "bg-muted",
    stroke: "stroke-muted-foreground",
    fill: "fill-muted-foreground",
    text: "text-muted-foreground",
  }
  return chartColors[color]?.[type] ?? fallbackColor[type]
}
