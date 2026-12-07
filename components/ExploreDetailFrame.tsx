"use client"

import {
  createContext,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { useRouter } from "next/navigation"
import { useBackgroundDismiss } from "@/hooks/useBackgroundDismiss"
import {
  bindExploreDetail,
  prepareExploreReturn,
  type ExploreCategory,
} from "@/lib/explore-navigation"
import {
  blockBackgroundNavigation,
  hasNavigationDialog,
} from "@/lib/background-navigation"

export const ExploreDetailNavigation = createContext<(() => void) | null>(null)
export function ExploreDetailFrame({
  category,
  className = "",
  children,
}: {
  category: ExploreCategory
  className?: string
  children: ReactNode
}) {
  const router = useRouter()
  const navigating = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const recovery = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [leaving, setLeaving] = useState(false)
  const goBack = useCallback(() => {
    if (navigating.current || hasNavigationDialog()) return
    navigating.current = true
    blockBackgroundNavigation()
    const url = prepareExploreReturn(category, location.pathname)
    setLeaving(true)
    timer.current = setTimeout(
      () => router.push(url, { scroll: false }),
      matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 150,
    )
    recovery.current = setTimeout(() => {
      navigating.current = false
      setLeaving(false)
    }, 5000)
  }, [router, category])
  const background = useBackgroundDismiss(goBack, !leaving)
  useEffect(() => {
    bindExploreDetail(location.pathname)
    const escape = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        event.isComposing ||
        hasNavigationDialog()
      )
        return
      event.preventDefault()
      goBack()
    }
    document.addEventListener("keydown", escape)
    return () => {
      document.removeEventListener("keydown", escape)
      if (timer.current) clearTimeout(timer.current)
      if (recovery.current) clearTimeout(recovery.current)
    }
  }, [goBack])
  return (
    <ExploreDetailNavigation.Provider value={goBack}>
      <div
        className={`orb-detail-page ${className}`}
        {...background}
        data-leaving={leaving || undefined}
      >
        <div
          className="orb-detail-background"
          data-navigation-background
          aria-hidden="true"
        />
        <div
          className="orb-detail-shell"
          data-navigation-content
          inert={leaving}
          aria-busy={leaving}
        >
          {children}
        </div>
      </div>
    </ExploreDetailNavigation.Provider>
  )
}
