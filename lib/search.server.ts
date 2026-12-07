import "server-only"
import type { Document } from "mongodb"
import { cmsDatabase } from "@/lib/cms/repository.server"
import { categories } from "@/lib/orb-content"
import {
  categorySearchItems,
  normalizeSearch,
  portfolioSearchItems,
  projectSearchItem,
  rankSearchItems,
  type SearchItem,
} from "@/lib/search"

const text = (value: unknown) => (typeof value === "string" ? value : "")
const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : []
const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

export async function searchPublicPortfolio(
  query: string,
): Promise<SearchItem[]> {
  const db = await cmsDatabase()
  // Equality filters use the existing active-content indexes. Another text index
  // would not accelerate arbitrary substring matching; candidate reads are bounded.
  const words = normalizeSearch(query).split(" ").slice(0, 12)
  const patterns = [
    ...new Set(words.flatMap((word) => [word, word.normalize("NFD")])),
  ].map((word) => ({ $regex: escapeRegex(word), $options: "i" }))
  const matching = (fields: string[]) => ({
    $or: fields.flatMap((field) =>
      patterns.map((pattern) => ({ [field]: pattern })),
    ),
  })
  const collection = db.collection<Document>("portfolio_content")
  const [projectRows, detailRows, settings] = await Promise.all([
    db
      .collection("projects")
      .find(
        {
          visibility: "public",
          deletedAt: null,
          ...matching([
            "title",
            "slug",
            "routeId",
            "keywords",
            "detail.tags",
            "description",
          ]),
        },
        {
          projection: {
            _id: 0,
            id: 1,
            title: 1,
            kind: 1,
            slug: 1,
            routeId: 1,
            keywords: 1,
            "detail.tags": 1,
            description: 1,
            order: 1,
          },
          maxTimeMS: 5000,
        },
      )
      .sort({ order: 1, id: 1 })
      .limit(240)
      .toArray(),
    Promise.all(
      ["skills", "journey", "notes"].map((kind) =>
        collection
          .find(
            {
              kind,
              deletedAt: null,
              "data.visibility": "public",
              ...matching([
                "data.title",
                "data.name",
                "data.slug",
                "slugs",
                "data.tags",
                "data.group",
                "data.activityType",
                "data.period",
                "data.description",
              ]),
            },
            {
              projection: {
                _id: 1,
                kind: 1,
                slugs: 1,
                "data.title": 1,
                "data.name": 1,
                "data.slug": 1,
                "data.tags": 1,
                "data.group": 1,
                "data.activityType": 1,
                "data.period": 1,
                "data.description": 1,
                "data.order": 1,
              },
              maxTimeMS: 5000,
            },
          )
          .sort({ "data.order": 1, _id: 1 })
          .limit(120)
          .toArray(),
      ),
    ).then((rows) => rows.flat()),
    collection
      .find(
        { kind: { $in: ["categories", "about"] }, deletedAt: null },
        {
          projection: {
            _id: 1,
            kind: 1,
            "data.label": 1,
            "data.keywords": 1,
            "data.intro": 1,
            "data.order": 1,
            "data.name": 1,
            "data.lead": 1,
            "data.bio": 1,
          },
          maxTimeMS: 5000,
        },
      )
      .limit(7)
      .toArray(),
  ])
  const navigation = categories
    .map((fallback) => {
      const row = settings.find(
        (row) => String(row._id) === `categories:${fallback.id}`,
      )
      return {
        ...fallback,
        ...(row
          ? {
              label: text(row.data.label) || fallback.label,
              keywords: strings(row.data.keywords),
              intro: text(row.data.intro),
            }
          : {}),
        order: row ? Number(row.data.order) || 0 : categories.indexOf(fallback),
      }
    })
    .sort((a, b) => a.order - b.order)
  const items: SearchItem[] = projectRows.flatMap((row) =>
    Number.isSafeInteger(row.id) && row.id > 0
      ? [
          projectSearchItem({
            id: row.id,
            title: text(row.title),
            kind: row.kind === "experiment" ? "experiment" : "project",
            slug: text(row.slug),
            routeId: text(row.routeId),
            keywords: strings(row.keywords),
            detail: {
              tags: strings(row.detail?.tags),
              process: "",
              learnings: [],
            },
            description: text(row.description),
            order: row.order,
          }),
        ]
      : [],
  )
  for (const row of detailRows) {
    const data = row.data ?? {},
      id = String(row._id).slice(String(row.kind).length + 1)
    const base = {
      entityId: id,
      description: text(data.description),
      order: Number(data.order) || 0,
    }
    if (row.kind === "skills")
      items.push({
        ...base,
        id: `skill-${id}`,
        label: text(data.name),
        kind: "skill",
        category: "skills",
        tags: [text(data.group)],
      })
    if (row.kind === "journey")
      items.push({
        ...base,
        id: `journey-${id}`,
        label: text(data.title),
        kind: "learning",
        category: "journey",
        tags: [text(data.activityType), text(data.period)],
      })
    if (row.kind === "notes")
      items.push({
        ...base,
        id: `note-${id}`,
        label: text(data.title),
        kind: "note",
        category: "notes",
        tags: strings(data.tags),
        aliases: [text(data.slug), ...strings(row.slugs)],
        references: [...new Set([text(data.slug), ...strings(row.slugs)])]
          .filter(Boolean)
          .map((slug) => `slug:${normalizeSearch(slug)}`),
        noteId: text(data.slug),
      })
  }
  const about = settings.find((row) => row.kind === "about")?.data
  // Public search never queries Lounge threads/messages, sessions, or admin data.
  const pages = portfolioSearchItems(
    [],
    {
      categories: navigation,
      skills: [],
      journey: [],
      notes: [],
      about: {
        name: text(about?.name),
        lead: text(about?.lead),
        bio: text(about?.bio),
      },
    },
    navigation,
  ).filter((item) => item.kind === "page")
  return rankSearchItems(query, [
    ...categorySearchItems(navigation),
    ...items.filter((item) => item.label.trim()),
    ...pages,
  ])
}
