import type { Category, CategoryId } from "./orb-content"
import type { PortfolioContent } from "./cms/types"
import type { Project } from "./projects/types"

export type SearchKind =
  | "project"
  | "learning"
  | "experiment"
  | "page"
  | "category"
  | "note"
  | "skill"
  | "admin"
export type SearchItem = {
  id: string
  key?: string
  label: string
  category: CategoryId
  kind: SearchKind
  tags: string[]
  description: string
  aliases?: string[]
  references?: string[]
  entityId?: string
  projectId?: number
  noteId?: string
  order?: number
}
export const searchKindLabels: Record<SearchKind, string> = {
  project: "프로젝트",
  learning: "성장 이력",
  experiment: "실험",
  page: "페이지",
  category: "카테고리",
  note: "글",
  skill: "기술",
  admin: "관리자 · 코드 인증 필요",
}
export const normalizeSearch = (value: string) =>
  value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase()
export const searchCommand = (query: string): SearchItem[] | null =>
  normalizeSearch(query) === "/admin"
    ? [
        {
          id: "admin-login",
          key: "admin:login",
          label: "관리자 로그인",
          category: "projects",
          kind: "admin",
          tags: [],
          description: "기존 관리자 코드 인증 화면으로 이동합니다.",
        },
      ]
    : null

type SearchContent = Pick<
  PortfolioContent,
  "categories" | "skills" | "journey" | "notes"
> & { about: Pick<PortfolioContent["about"], "name" | "lead" | "bio"> }
// Navigation aliases are not a second source of persistent content.
const categoryAliases: Record<CategoryId, string[]> = {
  projects: ["프로젝트", "project"],
  skills: ["기술", "skill"],
  journey: ["성장", "학습", "learning"],
  notes: ["기록", "노트", "note"],
  about: ["소개"],
  contact: ["라운지", "방명록", "게시판", "contact", "guestbook", "chat"],
}
export function categorySearchItems(navigation: Category[]): SearchItem[] {
  return navigation.map((category, order) => ({
    id: category.id,
    entityId: category.id,
    label: category.label,
    category: category.id,
    kind: "category",
    aliases: [category.id, ...categoryAliases[category.id]],
    tags: category.keywords,
    description: category.intro,
    order,
  }))
}
export function projectSearchItem(
  project: Pick<
    Project,
    | "id"
    | "title"
    | "kind"
    | "detail"
    | "keywords"
    | "description"
    | "slug"
    | "routeId"
    | "order"
  >,
): SearchItem {
  const tags = project.detail?.tags ?? []
  return {
    id: `project-${project.id}`,
    entityId: String(project.id),
    label: project.title,
    category: "projects",
    kind: project.kind === "experiment" ? "experiment" : "project",
    tags: [...tags, ...(project.keywords ?? [])],
    aliases: [
      project.slug,
      project.routeId,
      ...(project.keywords ?? []).filter(
        (word) =>
          !tags.some((tag) => normalizeSearch(tag) === normalizeSearch(word)),
      ),
    ].filter((word): word is string => !!word),
    references: [
      project.slug && `slug:${normalizeSearch(project.slug)}`,
      `path:/projects/${project.routeId || project.id}`,
    ].filter((word): word is string => !!word),
    description: project.description,
    projectId: project.id,
    order: project.order,
  }
}
export function portfolioSearchItems(
  catalog: Project[],
  content: SearchContent | undefined,
  navigation: Category[],
): SearchItem[] {
  return [
    ...categorySearchItems(navigation),
    ...catalog
      .filter((project) => project.visibility !== "private")
      .map(projectSearchItem),
    ...(content?.notes ?? [])
      .filter((note) => note.visibility === "public")
      .map((note): SearchItem => ({
        id: `note-${note.id}`,
        entityId: note.id,
        label: note.title,
        category: "notes",
        kind: "note",
        tags: note.tags,
        aliases: [note.slug],
        references: [
          `slug:${normalizeSearch(note.slug)}`,
          `path:/notes/${note.slug}`,
        ],
        description: note.description,
        noteId: note.slug,
      })),
    ...(content?.skills ?? []).map((skill): SearchItem => ({
      id: `skill-${skill.id}`,
      entityId: skill.id,
      label: skill.name,
      category: "skills",
      kind: "skill",
      tags: [skill.group],
      description: skill.description,
      order: skill.order,
    })),
    ...(content?.journey ?? []).map((item): SearchItem => ({
      id: `journey-${item.id}`,
      entityId: item.id,
      label: item.title,
      category: "journey",
      kind: "learning",
      tags: [item.activityType, item.period],
      description: item.description,
      order: item.order,
    })),
    ...(content?.about?.name
      ? [
          {
            id: "about-me",
            entityId: "about-me",
            label: content.about.name,
            category: "about" as const,
            kind: "page" as const,
            tags: ["소개", "profile"],
            description: `${content.about.lead} ${content.about.bio}`,
          },
        ]
      : []),
    {
      id: "about-contact",
      entityId: "about-contact",
      label: "이메일 · GitHub · 블로그",
      category: "about",
      kind: "page",
      tags: ["연락", "email", "github", "blog"],
      description: "소개와 연락 링크를 확인합니다.",
    },
  ]
}
const family = (item: SearchItem) =>
  item.kind === "experiment" ? "project" : item.kind
const typeOrder: Record<SearchKind, number> = {
  project: 0,
  experiment: 1,
  skill: 2,
  learning: 3,
  note: 4,
  page: 5,
  category: 6,
  admin: 7,
}
function identityTokens(item: SearchItem): string[] {
  const type = family(item)
  const raw = normalizeSearch(
    item.entityId ??
      (item.projectId !== undefined ? String(item.projectId) : item.id),
  )
  const id = raw.replace(
    /^(?:projects?|skills?|notes?|journey|learning)[:-]/u,
    "",
  )
  const canonical =
    type === "project" && /^\d+$/u.test(id) ? String(Number(id)) : id
  return [
    ...new Set([
      ...(item.projectId !== undefined ? [`${type}:id:${item.projectId}`] : []),
      `${type}:id:${canonical}`,
      ...(item.references ?? []).map(
        (reference) =>
          `${type}:${normalizeSearch(reference).replace(/(path:\/projects\/)0+(\d+)/u, "$1$2")}`,
      ),
    ]),
  ]
}
export function searchIdentity(item: SearchItem): string {
  return item.key ?? identityTokens(item)[0]
}
type Match = { score: number; exact: boolean }
function scoreItem(
  query: string,
  item: SearchItem,
  short: boolean,
): Match | null {
  const title = normalizeSearch(item.label),
    aliases = (item.aliases ?? []).map(normalizeSearch)
  if (title === query || aliases.includes(query))
    return { score: title === query ? 0 : 1, exact: true }
  const tags = item.tags.map(normalizeSearch),
    description = normalizeSearch(item.description)
  const words = query.split(" "),
    fields = [title, ...aliases, ...tags, description]
  if (!words.every((word) => fields.some((field) => field.includes(word))))
    return null
  const tier = title.startsWith(query)
    ? 2
    : aliases.some((alias) => alias.startsWith(query))
      ? 3
      : title.includes(query)
        ? 4
        : aliases.some((alias) => alias.includes(query))
          ? 5
          : words.every((word) => title.includes(word))
            ? 6
            : tags.some((tag) => tag === query)
              ? 7
              : tags.some((tag) => tag.includes(query))
                ? 8
                : words.every((word) =>
                      [title, ...aliases, ...tags].some((field) =>
                        field.includes(word),
                      ),
                    )
                  ? 9
                  : 10
  return {
    score:
      tier +
      (short
        ? item.kind === "category"
          ? 10
          : 30
        : item.kind === "category"
          ? 3
          : 0),
    exact: false,
  }
}

// Deduplicate integrated sources before applying limits. Titles never establish
// identity: only typed IDs and verified route/slug references can merge records.
export function rankSearchItems(
  query: string,
  sources: SearchItem[],
  limit = 24,
): SearchItem[] {
  const needle = normalizeSearch(query)
  if (!needle) return []
  const command = searchCommand(needle)
  if (command) return command
  const short = [...needle.replace(/ /g, "")].length <= 2
  const groups: { items: SearchItem[]; tokens: Set<string> }[] = []
  for (const item of sources) {
    const tokens = new Set(identityTokens(item))
    const matches = groups.filter((group) =>
      [...tokens].some((token) => group.tokens.has(token)),
    )
    const combined = {
      items: [item, ...matches.flatMap((group) => group.items)],
      tokens: new Set([
        ...tokens,
        ...matches.flatMap((group) => [...group.tokens]),
      ]),
    }
    for (const match of matches) groups.splice(groups.indexOf(match), 1)
    groups.push(combined)
  }
  const ranked: { item: SearchItem; score: number; exact: boolean }[] =
    groups.flatMap((group) => {
      const variants = group.items
        .map((item) => ({ item, match: scoreItem(needle, item, short) }))
        .filter(
          (entry): entry is { item: SearchItem; match: Match } =>
            entry.match !== null,
        )
      if (!variants.length) return []
      variants.sort(
        (a, b) =>
          a.match.score - b.match.score ||
          searchIdentity(a.item).localeCompare(searchIdentity(b.item), "en"),
      )
      const winner = variants[0],
        key = group.items.map((item) => identityTokens(item)[0]).sort()[0]
      return [
        {
          ...winner.match,
          item: {
            ...winner.item,
            key,
            tags: [...new Set(group.items.flatMap((item) => item.tags))],
            aliases: [
              ...new Set(group.items.flatMap((item) => item.aliases ?? [])),
            ],
          },
        },
      ]
    })
  for (const item of sources.filter((item) => item.kind === "category")) {
    if (
      ranked.some((entry) => entry.item.category === item.category) &&
      !ranked.some(
        (entry) =>
          entry.item.kind === "category" &&
          entry.item.category === item.category,
      )
    )
      ranked.push({
        item: { ...item, key: searchIdentity(item) },
        score: short ? 25 : 20,
        exact: false,
      })
  }
  ranked.sort(
    (a, b) =>
      a.score - b.score ||
      typeOrder[a.item.kind] - typeOrder[b.item.kind] ||
      (a.item.order ?? 0) - (b.item.order ?? 0) ||
      searchIdentity(a.item).localeCompare(searchIdentity(b.item), "en"),
  )
  let details = 0
  const perType = new Map<string, number>()
  return ranked
    .filter((entry) => {
      if (!short || entry.exact || entry.item.kind === "category") return true
      const type = `${entry.item.category}:${family(entry.item)}`
      if (details >= 3 || (perType.get(type) ?? 0) >= 1) return false
      details++
      perType.set(type, (perType.get(type) ?? 0) + 1)
      return true
    })
    .slice(0, limit)
    .map((entry) => entry.item)
}
