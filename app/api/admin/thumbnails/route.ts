import {
  adminError,
  assertSameOrigin,
  readAdminJson,
  requireAdmin,
} from "@/lib/admin/session.server"
import { cmsDatabase, CmsError } from "@/lib/cms/repository.server"
import { captureThumbnail } from "@/lib/thumbnails/capture.server"
import { ThumbnailError } from "@/lib/thumbnails/network"
import { storeThumbnail } from "@/lib/thumbnails/storage.server"
import { randomUUID } from "node:crypto"

export const runtime = "nodejs"
export const maxDuration = 60

export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
    await requireAdmin()
    const body = await readAdminJson(request)
    if (Object.keys(body).some((key) => key !== "url"))
      throw new CmsError(400, "배포 주소만 입력해 주세요.")
    // A shared DB lease also limits concurrent captures across server instances.
    const db = await cmsDatabase()
    const token = randomUUID()
    const leases = db.collection<{
      _id: string
      expiresAt: Date
      token: string
    }>("thumbnail_capture_leases")
    await leases.createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: 0, name: "thumbnail_capture_ttl" },
    )
    await leases.deleteOne({ _id: "capture", expiresAt: { $lte: new Date() } })
    try {
      await leases.insertOne({
        _id: "capture",
        token,
        expiresAt: new Date(Date.now() + 60000),
      })
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === 11000
      )
        throw new CmsError(
          429,
          "다른 화면을 캡처 중입니다. 잠시 후 다시 시도해 주세요.",
        )
      throw error
    }
    try {
      const { image, sourceUrl } = await captureThumbnail(body.url)
      const thumbnail = await storeThumbnail(image, sourceUrl)
      return Response.json(
        { thumbnail },
        { headers: { "Cache-Control": "no-store" } },
      )
    } finally {
      await leases.deleteOne({ _id: "capture", token })
    }
  } catch (error) {
    return adminError(
      error instanceof ThumbnailError
        ? new CmsError(error.status, error.message)
        : error,
    )
  }
}
