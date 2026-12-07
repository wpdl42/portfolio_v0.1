export type ExploreCategory = "projects" | "notes"
export type ExploreReturn = {
  category: string
  url: string
  filter?: string
  sort?: string
  scrollTop: number
  projectId?: number | null
  focusHref?: string
  detailPath?: string
  token?: string
}
const storageKey = "orb-explore-return"
let pendingDetail: { path: string; token: string } | null = null
let pendingList: string | null = null

export function parseExploreReturn(
  value: unknown,
  category: string,
): ExploreReturn | null {
  if (!value || typeof value !== "object") return null
  const saved = value as Partial<ExploreReturn>
  if (
    saved.category !== category ||
    typeof saved.url !== "string" ||
    !saved.url.startsWith("/?")
  )
    return null
  const url = new URL(saved.url, "https://portfolio.invalid")
  const view = url.searchParams.get("view")
  if (
    url.pathname !== "/" ||
    url.searchParams.get("category") !== category ||
    (view !== null && !["partial", "expanded"].includes(view))
  )
    return null
  return {
    category,
    url: url.pathname + url.search,
    scrollTop: Number.isFinite(saved.scrollTop)
      ? Math.max(0, Math.min(Number(saved.scrollTop), 1e7))
      : 0,
    filter: typeof saved.filter === "string" ? saved.filter : undefined,
    sort: saved.sort === "Oldest" ? "Oldest" : "Latest",
    projectId:
      Number.isSafeInteger(saved.projectId) && Number(saved.projectId) > 0
        ? Number(saved.projectId)
        : null,
    focusHref:
      typeof saved.focusHref === "string" &&
      /^\/(projects|notes)\/[^/?#]+$/.test(saved.focusHref)
        ? saved.focusHref
        : undefined,
    detailPath:
      typeof saved.detailPath === "string" ? saved.detailPath : undefined,
    token: typeof saved.token === "string" ? saved.token : undefined,
  }
}
function read(category: string) {
  try {
    return parseExploreReturn(
      JSON.parse(sessionStorage.getItem(storageKey) ?? "null"),
      category,
    )
  } catch {
    return null
  }
}
export function rememberExploreReturn(state: ExploreReturn) {
  const token = crypto.randomUUID()
  try {
    sessionStorage.setItem(storageKey, JSON.stringify({ ...state, token }))
    pendingDetail = state.detailPath ? { path: state.detailPath, token } : null
    if (state.url === location.pathname + location.search)
      history.replaceState(
        {
          ...history.state,
          portfolioExploreList: token,
          portfolioExploreSnapshot: { ...state, token },
        },
        "",
        state.url,
      )
  } catch {
    /* The category URL remains a safe fallback without storage. */
  }
}
export function rememberExploreList(state: ExploreReturn) {
  history.replaceState(
    { ...history.state, portfolioExploreSnapshot: state },
    "",
    location.href,
  )
}
export function cancelExploreDetail(path: string) {
  if (pendingDetail?.path === path) pendingDetail = null
}
// Bind an entry to the actual card navigation, rather than trusting a stale
// sessionStorage record when someone opens a detail URL directly.
export function bindExploreDetail(path: string) {
  if (pendingDetail?.path !== path) return
  history.replaceState(
    { ...history.state, portfolioExploreDetail: pendingDetail.token },
    "",
    location.href,
  )
  pendingDetail = null
}
export function prepareExploreReturn(
  category: ExploreCategory,
  path: string,
): string {
  const saved = read(category)
  if (
    saved?.detailPath === path &&
    saved.token &&
    history.state?.portfolioExploreDetail === saved.token
  ) {
    pendingList = saved.token
    return saved.url
  }
  const experiments = path.startsWith("/projects/experiment-")
  const url = `/?category=${category}&view=expanded${experiments ? "&filter=Experiments" : ""}`
  rememberExploreReturn({
    category,
    url,
    scrollTop: 0,
    filter: experiments ? "Experiments" : "All",
    focusHref: path,
    detailPath: path,
  })
  pendingList = read(category)?.token ?? null
  pendingDetail = null
  return url
}
export function restoreExploreList(
  category: string,
  url: string,
): ExploreReturn | null {
  const entry = parseExploreReturn(
    history.state?.portfolioExploreSnapshot,
    category,
  )
  if (entry?.url === url) {
    pendingList = null
    return entry
  }
  const saved = read(category)
  if (
    !saved?.token ||
    saved.url !== url ||
    (pendingList !== saved.token &&
      history.state?.portfolioExploreList !== saved.token)
  )
    return null
  pendingList = null
  history.replaceState(
    {
      ...history.state,
      portfolioExploreList: saved.token,
      portfolioExploreSnapshot: saved,
    },
    "",
    url,
  )
  return saved
}
