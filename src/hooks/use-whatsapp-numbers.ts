'use client'

import { useEffect, useState } from 'react'

export interface WhatsappNumberName {
  id: string
  name: string
}

let cache: WhatsappNumberName[] | null = null
let inflight: Promise<WhatsappNumberName[]> | null = null

function load(): Promise<WhatsappNumberName[]> {
  inflight ??= fetch('/api/whatsapp/numbers')
    .then((r) => r.json())
    .then((body) => {
      const list: WhatsappNumberName[] = Array.isArray(body.numbers)
        ? body.numbers.map(
            (n: { id: string; label: string | null; phone_number_id: string }) => ({
              id: n.id,
              name: n.label || n.phone_number_id,
            }),
          )
        : []
      cache = list
      return list
    })
    .catch(() => [])
    .finally(() => {
      inflight = null
    })
  return inflight
}

/** The account's WhatsApp numbers with display names, shared across components. */
export function useWhatsappNumbers(): WhatsappNumberName[] {
  const [numbers, setNumbers] = useState<WhatsappNumberName[]>(cache ?? [])
  useEffect(() => {
    let cancelled = false
    load().then((l) => {
      if (!cancelled) setNumbers(l)
    })
    return () => {
      cancelled = true
    }
  }, [])
  return numbers
}
