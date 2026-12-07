"use client"

import { useCallback, useEffect, useRef, useState, type RefObject } from "react"
import {
  orbEntranceSessionKey,
  orbEntranceTiming as timing,
  rememberOrbEntrance,
  forgetOrbEntrance,
  type OrbEntrancePhase,
  type OrbResourceState,
} from "@/lib/orb-entrance"

export function useOrbEntrance({
  bypass,
  contentReady,
  refreshing,
  onRetry,
  mainRef,
}: {
  bypass: boolean
  contentReady: boolean
  refreshing: boolean
  onRetry: () => void
  mainRef: RefObject<HTMLDivElement | null>
}) {
  const [phase, setPhase] = useState<OrbEntrancePhase>(
    bypass ? "done" : "checking",
  )
  const [orb, setOrb] = useState<OrbResourceState>("pending")
  const [attempt, setAttempt] = useState(0)
  const [reduced, setReduced] = useState(false)
  const [timedOut, setTimedOut] = useState(false)
  const started = useRef(false)
  const finished = useRef(bypass)
  const retreating = useRef(false)
  const discoveryEnd = useRef(0)
  const active = phase !== "done"
  const prepared =
    contentReady && !refreshing && (orb === "ready" || orb === "fallback")
  const quiet = reduced || orb === "fallback"
  const error = timedOut
    ? "준비가 지연되고 있습니다. 다시 시도해 주세요."
    : !contentReady && !refreshing
      ? "메인 콘텐츠를 불러오지 못했습니다."
      : orb === "error"
        ? "구체 이미지를 불러오지 못했습니다."
        : ""

  useEffect(() => {
    const timer = setTimeout(() => {
      let entered =
        bypass || document.documentElement.dataset.orbEntered === "true"
      try {
        entered ||= sessionStorage.getItem(orbEntranceSessionKey) === "1"
      } catch {}
      if (entered) {
        finished.current = true
        rememberOrbEntrance()
        setPhase("done")
      } else setPhase("waiting")
    }, 0)
    return () => clearTimeout(timer)
  }, [bypass])

  useEffect(() => {
    if (!active) return
    const media = matchMedia("(prefers-reduced-motion: reduce)")
    const update = () => setReduced(media.matches)
    const timer = setTimeout(update, 0)
    media.addEventListener("change", update)
    const htmlOverflow = document.documentElement.style.overflow
    const bodyOverflow = document.body.style.overflow
    document.documentElement.style.overflow = "hidden"
    document.body.style.overflow = "hidden"
    return () => {
      clearTimeout(timer)
      media.removeEventListener("change", update)
      document.documentElement.style.overflow = htmlOverflow
      document.body.style.overflow = bodyOverflow
    }
  }, [active])

  useEffect(() => {
    if (!active || prepared || phase === "error") return
    const timer = setTimeout(() => {
      setTimedOut(true)
      setPhase("error")
    }, timing.resourceTimeout)
    return () => clearTimeout(timer)
  }, [active, prepared, phase, attempt])

  useEffect(() => {
    if (!active || phase === "checking" || phase === "error" || !error) return
    const timer = setTimeout(() => setPhase("error"), 0)
    return () => clearTimeout(timer)
  }, [active, phase, error])

  const finish = useCallback(() => {
    finished.current = true
    rememberOrbEntrance()
    setPhase("done")
  }, [])
  useEffect(() => {
    if (!active) {
      if (!started.current) return
      const frame = requestAnimationFrame(() =>
        mainRef.current?.focus({ preventScroll: true }),
      )
      return () => cancelAnimationFrame(frame)
    }
    let delay: number
    let next: () => void
    if (phase === "discover" && prepared) {
      delay = Math.max(0, discoveryEnd.current - performance.now())
      next = () => setPhase(quiet ? "arrive" : "approach")
    } else if (phase === "approach") {
      delay = quiet ? 0 : timing.approach
      next = () => setPhase("arrive")
    } else if (phase === "arrive") {
      delay = quiet ? timing.quietArrival : timing.arrival
      next = finish
    } else if (phase === "depart") {
      delay = quiet ? timing.quietArrival : timing.departure
      next = () => setPhase("waiting")
    } else return
    const timer = setTimeout(next, delay)
    return () => clearTimeout(timer)
  }, [active, phase, prepared, quiet, finish, mainRef])

  const reportOrb = useCallback((state: OrbResourceState) => setOrb(state), [])
  const start = useCallback(() => {
    if (started.current || finished.current || phase !== "waiting") return
    retreating.current = false
    started.current = true
    discoveryEnd.current =
      performance.now() + (quiet ? timing.quietDiscovery : timing.discovery)
    setPhase("discover")
  }, [phase, quiet])
  const retry = useCallback(() => {
    if (refreshing) return
    setOrb("pending")
    setTimedOut(false)
    setAttempt((value) => value + 1)
    discoveryEnd.current = performance.now() + timing.quietDiscovery
    setPhase(started.current ? "discover" : "waiting")
    onRetry()
  }, [refreshing, onRetry])
  const retreat = useCallback(() => {
    if (phase !== "done" || retreating.current) return
    retreating.current = true
    finished.current = false
    started.current = false
    forgetOrbEntrance()
    setReduced(matchMedia("(prefers-reduced-motion: reduce)").matches)
    setTimedOut(false)
    setPhase("depart")
  }, [phase])
  return {
    phase,
    active,
    prepared,
    quiet,
    orb,
    attempt,
    error,
    reportOrb,
    start,
    retry,
    retreat,
  }
}
