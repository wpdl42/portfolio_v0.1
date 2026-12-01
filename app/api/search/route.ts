import { searchPublicPortfolio } from "@/lib/search.server"
import { normalizeSearch, searchCommand } from "@/lib/search"

export const runtime = "nodejs"
const headers = { "Cache-Control": "no-store, private" }
export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("q") ?? ""
  if ([...raw].length > 160)
    return Response.json(
      { error: "검색어는 160자 이하로 입력해 주세요." },
      { status: 400, headers },
    )
  const query = normalizeSearch(raw)
  if (!query) return Response.json({ query, results: [] }, { headers })
  const command = searchCommand(query)
  if (command) return Response.json({ query, results: command }, { headers })
  try {
    return Response.json(
      { query, results: await searchPublicPortfolio(query) },
      { headers },
    )
  } catch {
    return Response.json(
      { error: "검색 결과를 불러오지 못했습니다. 잠시 후 다시 입력해 주세요." },
      { status: 503, headers },
    )
  }
}
