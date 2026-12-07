// Guard completion order even when a transport no longer honors cancellation.
export function createSearchRequestGate() {
  let generation = 0
  let controller: AbortController | undefined
  return {
    cancel() {
      generation++
      controller?.abort()
    },
    begin() {
      controller?.abort()
      controller = new AbortController()
      const current = ++generation,
        active = controller
      return {
        signal: active.signal,
        isCurrent: () => current === generation && !active.signal.aborted,
        abort: () => active.abort(),
      }
    },
  }
}
