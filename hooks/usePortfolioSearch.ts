"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import {
  categorySearchItems,
  normalizeSearch,
  rankSearchItems,
  searchCommand,
  type SearchItem,
} from "@/lib/search"
import { createSearchRequestGate } from "@/lib/search-request"
import type { Category } from "@/lib/orb-content"

type SearchResponse = {
  query: string
  status: "ready" | "error"
  items: SearchItem[]
}
export function usePortfolioSearch(
  query: string,
  enabled: boolean,
  composing: boolean,
  categories: Category[],
) {
  const needle = normalizeSearch(query)
  const [response, setResponse] = useState<SearchResponse | null>(null)
  const gate = useRef(createSearchRequestGate())
  const command = useMemo(() => searchCommand(needle), [needle])
  const local = useMemo(
    () => rankSearchItems(needle, categorySearchItems(categories)),
    [needle, categories],
  )
  useEffect(() => {
    const requests = gate.current
    if (!enabled || composing || !needle || searchCommand(needle)) {
      requests.cancel()
      return
    }
    const request = requests.begin()
    let timeout: ReturnType<typeof setTimeout> | undefined
    const timer = setTimeout(async () => {
      timeout = setTimeout(() => {
        if (request.isCurrent()) {
          setResponse({ query: needle, status: "error", items: [] })
          request.abort()
        }
      }, 8000)
      try {
        const result = await fetch(
          `/api/search?q=${encodeURIComponent(needle)}`,
          { signal: request.signal, credentials: "omit", cache: "no-store" },
        )
        if (!result.ok) throw new Error("Search unavailable")
        const data: { query: string; results: SearchItem[] } =
          await result.json()
        if (data.query !== needle || !Array.isArray(data.results))
          throw new Error("Invalid search response")
        if (request.isCurrent())
          setResponse({ query: needle, status: "ready", items: data.results })
      } catch {
        if (request.isCurrent())
          setResponse({ query: needle, status: "error", items: [] })
      } finally {
        clearTimeout(timeout)
      }
    }, 200)
    return () => {
      clearTimeout(timer)
      clearTimeout(timeout)
      requests.cancel()
    }
  }, [needle, enabled, composing])
  const current = response?.query === needle ? response : null
  const results = useMemo(
    () =>
      command ??
      (current?.status === "ready"
        ? rankSearchItems(needle, [
            ...categorySearchItems(categories),
            ...current.items,
          ])
        : local),
    [command, current, needle, categories, local],
  )
  return {
    results,
    status: command || !needle ? "ready" : (current?.status ?? "loading"),
  }
}
