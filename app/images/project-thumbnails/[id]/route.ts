import { readThumbnail } from "@/lib/thumbnails/storage.server"

export const runtime = "nodejs"
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  if (!/^[a-f\d]{64}$/.test(id)) return new Response(null, { status: 404 })
  try {
    const image = await readThumbnail(id)
    if (!image)
      return new Response(null, {
        status: 404,
        headers: { "Cache-Control": "no-store" },
      })
    const headers = {
      "Content-Type": "image/jpeg",
      "Cache-Control": "public, max-age=31536000, immutable",
      ETag: `"${id}"`,
      "X-Content-Type-Options": "nosniff",
    }
    if (request.headers.get("if-none-match") === headers.ETag)
      return new Response(null, { status: 304, headers })
    return new Response(new Uint8Array(image.image.buffer), { headers })
  } catch {
    return new Response(null, {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    })
  }
}
