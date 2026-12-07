"use client"

import Link from "next/link"
import { useContext } from "react"
import { ExploreDetailNavigation } from "@/components/ExploreDetailFrame"

export function ExploreBackLink({
  category,
}: {
  category: "projects" | "notes"
}) {
  const goBack = useContext(ExploreDetailNavigation)
  const fallback = `/?category=${category}&view=expanded`
  return (
    <Link
      className="orb-detail-back"
      href={fallback}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return
        if (goBack) {
          event.preventDefault()
          goBack()
        }
      }}
    >
      ← <span>Back to {category === "projects" ? "Projects" : "Notes"}</span>
    </Link>
  )
}
