import { clsx, type ClassValue } from "clsx"

// cx is tailwind-merge extended with BoardUI's composite text styles
// (text-body-medium, text-title-2-medium ...). A plain twMerge would treat
// those as colours and drop them next to a real text-* colour class.
import { cx } from "@/components/boardui/utils/cx"

export function cn(...inputs: ClassValue[]) {
  return cx(clsx(inputs))
}
