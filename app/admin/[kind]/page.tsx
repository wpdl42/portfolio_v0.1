import { notFound, redirect } from "next/navigation"
import { readAdminSession } from "@/lib/admin/session.server"
import { isCmsKind } from "@/lib/cms/schema"
import { listAdminContent } from "@/lib/cms/repository.server"
import { CmsManager } from "@/components/CmsManager"
export const metadata = {
  title: "콘텐츠 관리",
  robots: { index: false, follow: false },
}
export default async function ContentAdminPage({
  params,
  searchParams,
}: {
  params: Promise<{ kind: string }>
  searchParams: Promise<{ section?: string }>
}) {
  const { kind } = await params
  if (kind === "about-sections") redirect("/admin/about")
  if (kind === "contact-links" || kind === "contact")
    redirect("/admin/about?section=contact")
  if (!isCmsKind(kind)) notFound()
  const editingContact =
    kind === "about" && (await searchParams).section === "contact"
  const editingKind = editingContact ? "contact" : kind
  const session = await readAdminSession()
  if (!session)
    redirect(
      `/admin/login?returnTo=${encodeURIComponent(`/admin/${kind}${editingContact ? "?section=contact" : ""}`)}`,
    )
  const [items, contactItems, relatedProjects] = await Promise.all([
    listAdminContent(kind),
    kind === "about" ? listAdminContent("contact") : Promise.resolve([]),
    kind === "skills" ? listAdminContent("projects") : Promise.resolve([]),
  ])
  return (
    <CmsManager
      key={`${kind}:${editingKind}`}
      kind={editingKind}
      navigationKind={kind}
      sections={
        kind === "about"
          ? [
              {
                title: String(items[0]?.data.name || "자기소개"),
                description: "자기소개 · 관심 분야 · 작업 방식",
                href: "/admin/about",
                active: !editingContact,
              },
              {
                title: "연락 정보",
                description: "이메일 · GitHub · 블로그",
                href: "/admin/about?section=contact",
                active: editingContact,
              },
            ]
          : undefined
      }
      initialItems={editingContact ? contactItems : items}
      relatedProjects={relatedProjects.map((item) => ({
        id: Number(item.key),
        title: String(item.data.title),
        visibility: item.data.visibility === "private" ? "private" : "public",
      }))}
      expiresAt={session.expiresAt}
    />
  )
}
