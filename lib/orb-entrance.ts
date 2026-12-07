export const orbEntranceSessionKey = "portfolio:orb-entered"
export type OrbResourceState = "pending" | "ready" | "fallback" | "error"
export type OrbEntrancePhase =
  | "checking"
  | "waiting"
  | "discover"
  | "approach"
  | "arrive"
  | "depart"
  | "error"
  | "done"
export const orbEntranceTiming = {
  discovery: 420,
  approach: 1000,
  arrival: 500,
  departure: 900,
  quietDiscovery: 120,
  quietArrival: 220,
  resourceTimeout: 10000,
} as const

// Runs before hydration to avoid showing the entry screen for returning tabs.
// It reads only the completed-entry flag, never authentication or user content.
export const orbEntranceSessionScript = `try{if(sessionStorage.getItem(${JSON.stringify(orbEntranceSessionKey)})==='1')document.documentElement.dataset.orbEntered='true'}catch{}`
export function rememberOrbEntrance() {
  document.documentElement.dataset.orbEntered = "true"
  try {
    sessionStorage.setItem(orbEntranceSessionKey, "1")
  } catch {
    /* Entry still works if storage is disabled. */
  }
}
export function forgetOrbEntrance() {
  delete document.documentElement.dataset.orbEntered
  try {
    sessionStorage.removeItem(orbEntranceSessionKey)
  } catch {
    /* Returning to entry still works without storage. */
  }
}
