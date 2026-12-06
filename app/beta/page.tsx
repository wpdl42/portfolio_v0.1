import type { Metadata } from "next"
import { OrbOrbitPreview } from "@/components/OrbOrbitPreview"
import { getPortfolioContent } from "@/lib/cms/repository.server"
import "./preview.css"

export const metadata: Metadata = {
  title: "실험실",
  robots: { index: false, follow: false },
}

export default async function BetaPage() {
  const content = await getPortfolioContent()
  return <OrbOrbitPreview categories={content.categories} />
}
