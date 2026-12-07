"use client"

import { useEffect, useRef } from "react"
import type { OrbEntrancePhase } from "@/lib/orb-entrance"

export function OrbEntrance({
  phase,
  prepared,
  error,
  onStart,
  onRetry,
}: {
  phase: OrbEntrancePhase
  prepared: boolean
  error: string
  onStart: () => void
  onRetry: () => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const start = useRef<HTMLButtonElement>(null)
  const retry = useRef<HTMLButtonElement>(null)
  const waiting = phase === "checking" || phase === "waiting"
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (phase === "waiting") start.current?.focus({ preventScroll: true })
      else if (phase === "error") retry.current?.focus({ preventScroll: true })
      else if (phase === "depart") root.current?.focus({ preventScroll: true })
      else if (
        root.current?.contains(document.activeElement) &&
        document.activeElement instanceof HTMLButtonElement &&
        document.activeElement.disabled
      ) {
        root.current.focus({ preventScroll: true })
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [phase])
  return (
    <div
      className="orb-entry-overlay"
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-labelledby="orb-entry-title"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return
        const targets = Array.from(
          root.current!.querySelectorAll<HTMLButtonElement>(
            "button:not(:disabled)",
          ),
        ).filter((node) => node.getClientRects().length)
        const first = targets[0],
          last = targets.at(-1)
        if (!first) {
          event.preventDefault()
          root.current?.focus()
          return
        }
        if (
          event.shiftKey &&
          (document.activeElement === first ||
            document.activeElement === root.current)
        ) {
          event.preventDefault()
          last?.focus()
        } else if (
          !event.shiftKey &&
          (document.activeElement === last ||
            document.activeElement === root.current)
        ) {
          event.preventDefault()
          first.focus()
        }
      }}
    >
      <div className="orb-entry-traces" aria-hidden="true">
        <i />
        <i />
      </div>
      <div className="orb-entry-coordinate" aria-hidden="true">
        <span className="orb-entry-axis orb-entry-axis-x" />
        <span className="orb-entry-axis orb-entry-axis-y" />
        <span className="orb-entry-wave" />
        <span className="orb-entry-ticks" />
      </div>
      <button
        ref={start}
        className="orb-entry-start"
        type="button"
        onClick={onStart}
        disabled={!waiting || phase === "checking"}
        aria-label="JUMIN’S SPACE 입장"
      >
        <span className="orb-entry-beacon" aria-hidden="true" />
        <span id="orb-entry-title" className="orb-entry-title">
          JUMIN’S SPACE
        </span>
      </button>
      <div className="orb-entry-status" role="status" aria-live="polite">
        {phase === "error" ? (
          <>
            <p>{error || "준비하지 못했습니다. 다시 시도해 주세요."}</p>
            <button ref={retry} type="button" onClick={onRetry}>
              다시 준비하기
            </button>
          </>
        ) : !waiting && !prepared ? (
          <p>메인 공간을 준비하고 있습니다.</p>
        ) : null}
      </div>
    </div>
  )
}
