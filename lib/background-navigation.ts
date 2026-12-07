let blockedUntil = 0

export function blockBackgroundNavigation(duration = 750) {
  blockedUntil = Math.max(blockedUntil, performance.now() + duration)
}
export function backgroundNavigationBlocked() {
  return performance.now() < blockedUntil
}
export function hasNavigationDialog() {
  return !!document.querySelector(
    'dialog[open], [role="alertdialog"][aria-modal="true"], [data-navigation-modal="true"]',
  )
}

// Only named background surfaces belonging to this frame can dismiss it.
// In particular a satellite, search control, or content-container padding cannot.
export function isNavigationBackground(
  target: EventTarget | null,
  root: HTMLElement,
): boolean {
  if (!(target instanceof Element)) return false
  const surface = target.closest<HTMLElement>("[data-navigation-background]")
  return (
    !!surface &&
    surface.closest("[data-navigation-root]") === root &&
    !target.closest(
      '[data-navigation-content],a,button:not([data-navigation-background]),input,textarea,select,summary,[contenteditable="true"],dialog',
    )
  )
}
