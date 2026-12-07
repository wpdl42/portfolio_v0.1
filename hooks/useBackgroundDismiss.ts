"use client"

import { useRef, type PointerEvent, type MouseEvent } from "react"
import {
  backgroundNavigationBlocked,
  blockBackgroundNavigation,
  hasNavigationDialog,
  isNavigationBackground,
} from "@/lib/background-navigation"

export function useBackgroundDismiss(onDismiss: () => void, enabled = true) {
  const gesture = useRef<{
    id: number
    x: number
    y: number
    time: number
    ready: boolean
    moved: boolean
  } | null>(null)
  const clear = () => {
    gesture.current = null
  }
  const eligible = (target: EventTarget | null, root: HTMLElement) =>
    enabled &&
    !backgroundNavigationBlocked() &&
    !hasNavigationDialog() &&
    isNavigationBackground(target, root)
  return {
    "data-navigation-root": true,
    onPointerDownCapture(event: PointerEvent<HTMLElement>) {
      clear()
      if (
        event.button !== 0 ||
        !event.isPrimary ||
        !eligible(event.target, event.currentTarget) ||
        window.getSelection()?.isCollapsed === false
      )
        return
      gesture.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        time: event.timeStamp,
        ready: false,
        moved: false,
      }
    },
    onPointerMoveCapture(event: PointerEvent<HTMLElement>) {
      const start = gesture.current
      if (
        start?.id === event.pointerId &&
        Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8
      )
        start.moved = true
    },
    onPointerUpCapture(event: PointerEvent<HTMLElement>) {
      const start = gesture.current
      if (!start || start.id !== event.pointerId) return
      start.ready =
        !start.moved &&
        Math.hypot(event.clientX - start.x, event.clientY - start.y) <= 8 &&
        event.timeStamp - start.time < 900 &&
        eligible(event.target, event.currentTarget)
    },
    onPointerCancelCapture: clear,
    onScrollCapture: clear,
    onWheelCapture: clear,
    onClickCapture(event: MouseEvent<HTMLElement>) {
      const start = gesture.current
      clear()
      if (
        !eligible(event.target, event.currentTarget) ||
        window.getSelection()?.isCollapsed === false ||
        (event.detail !== 0 && !start?.ready)
      )
        return
      event.preventDefault()
      event.stopPropagation()
      // Do not let a second click reach the destination while its frame mounts.
      blockBackgroundNavigation()
      onDismiss()
    },
  }
}
