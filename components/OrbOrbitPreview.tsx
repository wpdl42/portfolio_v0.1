"use client"

import Link from "next/link"
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from "react"
import { createFluidRenderer } from "@/lib/fluid-orb"
import { categoryLight } from "@/lib/orb-lighting"
import { idleSurface } from "@/lib/orb-surface"
import { orbitalCategorySlots, projectOrbitalSatellite } from "@/lib/orb-orbits"
import type { Category } from "@/lib/orb-content"

type PreviewState = "loading" | "ready" | "fallback" | "error"
type PreviewMaterial = "glass" | "pearl"
type PreviewComposition = "ambient" | "orbit"

const categoryAnchors: Record<Category["id"], readonly [number, number]> = {
  projects: [0.24, 0.12],
  journey: [0.8, 0.12],
  skills: [0.9, 0.46],
  notes: [0.82, 0.82],
  about: [0.53, 0.92],
  contact: [0.12, 0.72],
}

export function OrbOrbitPreview({ categories }: { categories: Category[] }) {
  const [status, setStatus] = useState<PreviewState>("loading")
  const [paused, setPaused] = useState(false)
  const [material, setMaterial] = useState<PreviewMaterial>("glass")
  const [composition, setComposition] = useState<PreviewComposition>("ambient")
  const [attempt, setAttempt] = useState(0)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const pausedRef = useRef(paused)
  const materialRef = useRef(material)
  const compositionRef = useRef(composition)
  const wakeRef = useRef<(() => void) | null>(null)
  const targetView = useRef<[number, number]>([0.08, -0.12])
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  const categoryRefs = useRef(new Map<number, HTMLAnchorElement>())
  const heldMarkers = useRef({
    hover: new Set<number>(),
    focus: new Set<number>(),
    pressed: new Set<number>(),
  })

  useEffect(() => {
    pausedRef.current = paused
    wakeRef.current?.()
  }, [paused])
  useEffect(() => {
    materialRef.current = material
    wakeRef.current?.()
  }, [material])
  useEffect(() => {
    compositionRef.current = composition
    wakeRef.current?.()
  }, [composition])
  useEffect(() => {
    const canvas = canvasRef.current,
      stage = stageRef.current
    if (!canvas || !stage) return
    const reduced = matchMedia("(prefers-reduced-motion: reduce)")
    const compact = matchMedia("(max-width: 768px)").matches
    const holds = heldMarkers.current
    const surface = idleSurface(),
      light = categoryLight({ category: null, source: "default" })
    let renderer: ReturnType<typeof createFluidRenderer> = null
    let disposed = false,
      loaded = false,
      failed = false,
      visible = true
    let frame = 0,
      elapsed = 0,
      last = 0
    const markerTimes = new Float32Array(12)
    let stageWidth = stage.clientWidth,
      stageHeight = stage.clientHeight
    const labelSizes = new Map<number, { width: number; height: number }>()
    const view: [number, number] = [...targetView.current]
    const timeout = setTimeout(() => fail("error"), 10000)
    function fail(state: "fallback" | "error") {
      if (disposed) return
      failed = true
      cancelAnimationFrame(frame)
      clearTimeout(timeout)
      stage!.dataset.renderState = state
      setStatus(state)
    }
    try {
      renderer = createFluidRenderer(
        canvas,
        compact,
        (reason) => {
          stage.dataset.fallbackReason = reason
        },
        { spatialOrbits: true },
      )
    } catch (error) {
      stage.dataset.fallbackReason =
        error instanceof Error ? error.message : "WebGL unavailable"
      renderer = null
    }
    if (!renderer) {
      const timer = setTimeout(() => fail("fallback"), 0)
      return () => {
        disposed = true
        clearTimeout(timer)
        clearTimeout(timeout)
      }
    }
    function draw(now: number) {
      frame = 0
      if (disposed || failed || !loaded || !visible || document.hidden) {
        last = 0
        return
      }
      const delta = last ? Math.min(50, now - last) : 0
      if (last && delta < (compact ? 33 : 22)) {
        frame = requestAnimationFrame(draw)
        return
      }
      last = now
      const moving = !pausedRef.current && !reduced.matches
      const ambient = compositionRef.current === "ambient"
      if (moving) {
        const step = delta / 1000
        elapsed += step
        for (let marker = 0; marker < markerTimes.length; marker++) {
          if (
            ambient ||
            (!holds.focus.has(marker) && !holds.pressed.has(marker))
          )
            markerTimes[marker] += step
        }
      }
      let error = 0
      for (let axis = 0; axis < 2; axis++) {
        view[axis] +=
          (targetView.current[axis] - view[axis]) *
          (reduced.matches ? 1 : 1 - Math.exp(-Math.max(delta, 16) / 100))
        error += Math.abs(view[axis] - targetView.current[axis])
      }
      surface.motionScale = reduced.matches ? 0 : 1
      try {
        renderer!.draw(
          elapsed,
          0,
          0,
          light,
          surface,
          view,
          materialRef.current,
          markerTimes,
          ambient ? 1 : 0,
        )
      } catch {
        fail("fallback")
        return
      }
      for (const slot of orbitalCategorySlots) {
        const index = slot.plane * 4 + slot.marker,
          link = categoryRefs.current.get(index)
        if (!link) continue
        const anchor = categoryAnchors[slot.id]
        const position = ambient
          ? { x: anchor[0], y: anchor[1], scale: 1, depth: 0, occluded: false }
          : projectOrbitalSatellite(
              slot.plane,
              slot.marker,
              markerTimes[index],
              view,
            )
        const scale = Math.max(0.9, Math.min(1.08, position.scale))
        const size = labelSizes.get(index) ?? { width: 100, height: 36 }
        const marginX = ((size.width * scale) / 2 + 2) / Math.max(1, stageWidth)
        const marginY =
          ((size.height * scale) / 2 + 2) / Math.max(1, stageHeight)
        const x = Math.max(marginX, Math.min(1 - marginX, position.x))
        const y = Math.max(marginY, Math.min(1 - marginY, position.y))
        link.style.left = `${x * 100}%`
        link.style.top = `${y * 100}%`
        link.style.setProperty("--satellite-depth-scale", String(scale))
        const held =
          holds.hover.has(index) ||
          holds.focus.has(index) ||
          holds.pressed.has(index)
        link.style.zIndex = held
          ? "100"
          : String(20 + Math.round((position.depth + 2) * 10))
        link.dataset.orbitTime = markerTimes[index].toFixed(3)
        link.dataset.orbitDepth = position.depth.toFixed(3)
        link.dataset.orbitX = position.x.toFixed(5)
        link.dataset.orbitY = position.y.toFixed(5)
        link.dataset.occluded = String(position.occluded)
        link.dataset.orbitScale = scale.toFixed(3)
        link.dataset.positioned = "true"
      }
      stage!.dataset.orbitTime = elapsed.toFixed(3)
      stage!.dataset.renderState = moving ? "running" : "paused"
      if (moving || error > 0.0001) frame = requestAnimationFrame(draw)
    }
    function wake() {
      cancelAnimationFrame(frame)
      last = 0
      if (!disposed && !failed && loaded && visible && !document.hidden)
        frame = requestAnimationFrame(draw)
      else stage!.dataset.renderState = "paused"
    }
    function measure() {
      stageWidth = stage!.clientWidth
      stageHeight = stage!.clientHeight
      for (const [index, link] of categoryRefs.current)
        labelSizes.set(index, {
          width: link.offsetWidth,
          height: link.offsetHeight,
        })
      wake()
    }
    function releasePressed() {
      holds.pressed.clear()
      wake()
    }
    function releaseTransient() {
      holds.pressed.clear()
      holds.hover.clear()
      wake()
    }
    function loseContext(event: Event) {
      event.preventDefault()
      fail("fallback")
    }
    const image = new Image()
    image.onload = async () => {
      try {
        await image.decode()
        if (disposed || failed) return
        renderer!.loadImage(image)
        loaded = true
        clearTimeout(timeout)
        setStatus("ready")
        wake()
      } catch {
        fail("error")
      }
    }
    image.onerror = () => fail("error")
    image.src = "/images/iridescent-orb.png"
    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      wake()
    })
    const resize = new ResizeObserver(measure)
    intersection.observe(stage)
    resize.observe(canvas)
    for (const link of categoryRefs.current.values()) resize.observe(link)
    measure()
    reduced.addEventListener("change", wake)
    document.addEventListener("visibilitychange", wake)
    canvas.addEventListener("webglcontextlost", loseContext)
    window.addEventListener("pointerup", releasePressed)
    window.addEventListener("pointercancel", releasePressed)
    window.addEventListener("blur", releaseTransient)
    wakeRef.current = wake
    return () => {
      disposed = true
      clearTimeout(timeout)
      cancelAnimationFrame(frame)
      image.onload = image.onerror = null
      intersection.disconnect()
      resize.disconnect()
      reduced.removeEventListener("change", wake)
      document.removeEventListener("visibilitychange", wake)
      canvas.removeEventListener("webglcontextlost", loseContext)
      window.removeEventListener("pointerup", releasePressed)
      window.removeEventListener("pointercancel", releasePressed)
      window.removeEventListener("blur", releaseTransient)
      holds.hover.clear()
      holds.focus.clear()
      holds.pressed.clear()
      wakeRef.current = null
      renderer?.dispose()
    }
  }, [attempt])

  function holdMarker(
    index: number,
    reason: "hover" | "focus" | "pressed",
    held: boolean,
  ) {
    if (held) heldMarkers.current[reason].add(index)
    else heldMarkers.current[reason].delete(index)
    if (held)
      categoryRefs.current.get(index)?.style.setProperty("z-index", "100")
    wakeRef.current?.()
  }

  function changeView(x: number, y: number) {
    targetView.current = [
      Math.max(-0.9, Math.min(0.9, x)),
      Math.max(-1.2, Math.min(1.2, y)),
    ]
    wakeRef.current?.()
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const previous = drag.current
    if (!previous || previous.id !== event.pointerId) return
    changeView(
      targetView.current[0] + (event.clientY - previous.y) * 0.005,
      targetView.current[1] + (event.clientX - previous.x) * 0.005,
    )
    drag.current = { id: previous.id, x: event.clientX, y: event.clientY }
  }
  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== event.pointerId) return
    drag.current = null
    delete event.currentTarget.dataset.dragging
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId)
  }
  function keys(event: KeyboardEvent<HTMLDivElement>) {
    if ((event.target as Element).closest(".orbit-preview-satellite")) return
    const directions: Record<string, [number, number]> = {
      ArrowUp: [-0.12, 0],
      ArrowDown: [0.12, 0],
      ArrowLeft: [0, -0.12],
      ArrowRight: [0, 0.12],
    }
    if (event.key === "Home") {
      event.preventDefault()
      changeView(0.08, -0.12)
      return
    }
    const direction = directions[event.key]
    if (direction) {
      event.preventDefault()
      changeView(
        targetView.current[0] + direction[0],
        targetView.current[1] + direction[1],
      )
    }
  }

  return (
    <div className="orbit-preview">
      <header className="orbit-preview-header">
        <Link
          href="/"
          className="orbit-preview-logo"
          aria-label="포트폴리오 홈으로"
        >
          /J
        </Link>
        <Link href="/">메인으로 돌아가기 ↗</Link>
      </header>
      <div className="orbit-preview-layout">
        <section className="orbit-preview-copy">
          <h1>실험실</h1>
          <div
            className="orbit-preview-materials"
            role="group"
            aria-label="구체 재질 비교"
          >
            <button
              type="button"
              disabled={status !== "ready"}
              aria-pressed={material === "glass"}
              onClick={() => setMaterial("glass")}
            >
              유리 구슬
            </button>
            <button
              type="button"
              disabled={status !== "ready"}
              aria-pressed={material === "pearl"}
              onClick={() => setMaterial("pearl")}
            >
              진주광택
            </button>
          </div>
          <div
            className="orbit-preview-compositions"
            role="group"
            aria-label="카테고리 배치와 궤도 표현 비교"
          >
            <button
              type="button"
              disabled={status !== "ready"}
              aria-pressed={composition === "ambient"}
              onClick={() => setComposition("ambient")}
            >
              고정 · 은은하게
            </button>
            <button
              type="button"
              disabled={status !== "ready"}
              aria-pressed={composition === "orbit"}
              onClick={() => setComposition("orbit")}
            >
              공전 · 기존
            </button>
          </div>
        </section>
        <section
          className="orbit-preview-visual"
          aria-label="3D 궤도 작동 예시"
        >
          <div
            className="orbit-preview-stage"
            ref={stageRef}
            tabIndex={0}
            role="region"
            aria-label={`${material === "glass" ? "유리 구슬" : "진주광택 구체"} 3D 궤도. 마우스 드래그 또는 방향키로 시점 변경, Home으로 초기화. ${composition === "ambient" ? "카테고리는 고정되고 옅은 궤도와 빛점만 공전합니다." : "카테고리가 위성을 따라 공전하며 뒤쪽 카테고리도 포커스하면 표시됩니다."} Tab으로 여섯 카테고리를 선택할 수 있습니다.`}
            data-status={status}
            data-material={material}
            data-composition={composition}
            onKeyDown={keys}
            onPointerDown={(event) => {
              if (
                (event.target as Element).closest(".orbit-preview-satellite") ||
                event.pointerType === "touch" ||
                event.button !== 0 ||
                status !== "ready"
              )
                return
              event.currentTarget.focus({ preventScroll: true })
              event.currentTarget.setPointerCapture(event.pointerId)
              drag.current = {
                id: event.pointerId,
                x: event.clientX,
                y: event.clientY,
              }
              event.currentTarget.dataset.dragging = "true"
            }}
            onPointerMove={move}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onLostPointerCapture={endDrag}
          >
            <div className="orbit-preview-aura" aria-hidden="true" />
            <div className="orbit-preview-fallback" aria-hidden="true" />
            <canvas key={attempt} ref={canvasRef} aria-hidden="true" />
            <nav className="orbit-preview-categories" aria-label="카테고리">
              {orbitalCategorySlots.map((slot) => {
                const category = categories.find((item) => item.id === slot.id)
                if (!category) return null
                const index = slot.plane * 4 + slot.marker
                return (
                  <Link
                    key={category.id}
                    ref={(node) => {
                      if (node) categoryRefs.current.set(index, node)
                      else categoryRefs.current.delete(index)
                    }}
                    href={`/?category=${category.id}`}
                    prefetch={false}
                    className="orbit-preview-satellite"
                    data-category={category.id}
                    data-marker-index={index}
                    data-occluded="false"
                    data-orbit-time="0.000"
                    aria-label={`${category.label} 카테고리 열기`}
                    style={
                      {
                        "--preview-category-color": category.color,
                      } as CSSProperties
                    }
                    onPointerEnter={(event) => {
                      if (event.pointerType !== "touch")
                        holdMarker(index, "hover", true)
                    }}
                    onPointerLeave={() => holdMarker(index, "hover", false)}
                    onFocus={() => holdMarker(index, "focus", true)}
                    onBlur={() => holdMarker(index, "focus", false)}
                    onPointerDown={(event) => {
                      event.stopPropagation()
                      holdMarker(index, "pressed", true)
                    }}
                    onPointerUp={(event) => {
                      event.stopPropagation()
                      holdMarker(index, "pressed", false)
                    }}
                    onPointerCancel={(event) => {
                      event.stopPropagation()
                      holdMarker(index, "pressed", false)
                    }}
                    onKeyDown={(event) => event.stopPropagation()}
                    onClick={(event) => event.stopPropagation()}
                  >
                    <span
                      className="orbit-preview-satellite-dot"
                      aria-hidden="true"
                    />
                    <span className="orbit-preview-satellite-label">
                      {category.label}
                    </span>
                  </Link>
                )
              })}
            </nav>
            <div className="orbit-preview-status" role="status">
              {status === "loading" ? (
                "3D 공간을 준비하고 있습니다…"
              ) : status === "fallback" ? (
                "WebGL을 사용할 수 없어 진주광택 정적 이미지를 표시합니다."
              ) : status === "error" ? (
                <>
                  <span>이미지를 불러오지 못했습니다.</span>
                  <button
                    onClick={() => {
                      setStatus("loading")
                      setAttempt((value) => value + 1)
                    }}
                  >
                    다시 시도
                  </button>
                </>
              ) : null}
            </div>
          </div>
          <div className="orbit-preview-controls">
            <div>
              <button
                type="button"
                disabled={status !== "ready"}
                aria-pressed={paused}
                onClick={() => setPaused((value) => !value)}
              >
                {paused ? "공전 재생" : "일시정지"}
              </button>
              <button
                type="button"
                disabled={status !== "ready"}
                onClick={() => changeView(0.08, -0.12)}
              >
                시점 초기화
              </button>
              <button
                type="button"
                disabled={status !== "ready"}
                onClick={() => changeView(0.48, -0.55)}
              >
                기울여 보기 ↗
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
