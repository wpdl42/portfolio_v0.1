import "server-only"
import { createHash } from "node:crypto"
import { Binary } from "mongodb"
import { cmsDatabase } from "@/lib/cms/repository.server"
import { thumbnailMaxBytes } from "./constants"

type ThumbnailDocument = {
  _id: string
  image: Binary
  contentType: "image/jpeg"
  sourceUrl: string
  createdAt: Date
}

export async function storeThumbnail(image: Buffer, sourceUrl: string) {
  if (!image.length || image.length > thumbnailMaxBytes)
    throw new Error("Invalid thumbnail size")
  const id = createHash("sha256").update(image).digest("hex")
  const db = await cmsDatabase()
  await db.collection<ThumbnailDocument>("project_thumbnails").updateOne(
    { _id: id },
    {
      $setOnInsert: {
        image: new Binary(image),
        contentType: "image/jpeg",
        sourceUrl,
        createdAt: new Date(),
      },
    },
    { upsert: true },
  )
  return `/images/project-thumbnails/${id}`
}

export async function readThumbnail(id: string) {
  if (!/^[a-f\d]{64}$/.test(id)) return null
  return (await cmsDatabase())
    .collection<ThumbnailDocument>("project_thumbnails")
    .findOne(
      { _id: id },
      { projection: { image: 1, contentType: 1 }, maxTimeMS: 5000 },
    )
}
