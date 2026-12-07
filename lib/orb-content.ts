import type { Project } from "@/lib/projects/types"
import type { PortfolioContent } from "@/lib/cms/types"
import { portfolioSearchItems, rankSearchItems } from "./search"
import type { SearchItem } from "./search"
export { normalizeSearch, searchKindLabels, searchIdentity } from "./search"
export type { SearchItem, SearchKind } from "./search"
export type CategoryId =
  "projects" | "skills" | "journey" | "notes" | "about" | "contact"
export type Category = {
  id: CategoryId
  label: string
  color: string
  keywords: string[]
  intro: string
  summary: string
}
// Structural navigation defaults only. Published copy, ordering and colors come from MongoDB.
export const categories: Category[] = [
  {
    id: "projects",
    label: "Projects",
    color: "#9a4dff",
    keywords: ["projects", "프로젝트"],
    intro: "",
    summary: "",
  },
  {
    id: "journey",
    label: "Journey",
    color: "#e4ad54",
    keywords: ["journey", "learning"],
    intro: "",
    summary: "",
  },
  {
    id: "skills",
    label: "Skills",
    color: "#5a82ea",
    keywords: ["skills", "기술"],
    intro: "",
    summary: "",
  },
  {
    id: "notes",
    label: "Notes",
    color: "#7385a1",
    keywords: ["notes", "기록"],
    intro: "",
    summary: "",
  },
  {
    id: "about",
    label: "About",
    color: "#f28c58",
    keywords: ["about", "소개"],
    intro: "",
    summary: "",
  },
  {
    id: "contact",
    label: "Lounge",
    color: "#69b78a",
    keywords: ["contact", "lounge", "방명록", "게시판"],
    intro: "",
    summary: "",
  },
]
export function parseCategory(value?: string | null): CategoryId | null {
  if (value === "learning") return "journey"
  if (value === "experiments") return "projects"
  return categories.some((category) => category.id === value)
    ? (value as CategoryId)
    : null
}
type SearchContent = Pick<
  PortfolioContent,
  "categories" | "skills" | "journey" | "notes" | "about" | "contact"
>
export function searchPortfolio(
  query: string,
  catalog: Project[] = [],
  content?: SearchContent,
): SearchItem[] {
  return rankSearchItems(
    query,
    portfolioSearchItems(catalog, content, content?.categories ?? categories),
  )
}
export function matchesCategory(
  query: string,
  category: Category,
  catalog: Project[] = [],
  content?: SearchContent,
): boolean {
  return searchPortfolio(query, catalog, content).some(
    (item) => item.kind !== "admin" && item.category === category.id,
  )
}
