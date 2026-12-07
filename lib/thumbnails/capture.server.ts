import "server-only"
import puppeteer, { type Browser } from "puppeteer-core"
import { resolvePublicHost, thumbnailUrl, ThumbnailError } from "./network"
import { startThumbnailProxy } from "./proxy.server"
import { thumbnailSize, thumbnailMaxBytes } from "./constants"

export async function captureThumbnail(input: unknown) {
  const url = thumbnailUrl(input)
  await resolvePublicHost(url.hostname)
  const proxy = await startThumbnailProxy()
  let browser: Browser | undefined
  let deadline: ReturnType<typeof setTimeout> | undefined
  try {
    const proxyArgs = [
      `--proxy-server=${proxy.url}`,
      "--proxy-bypass-list=<-loopback>",
      "--disable-quic",
      "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    ]
    const viewport = { ...thumbnailSize, deviceScaleFactor: 1 }
    if (process.env.THUMBNAIL_CHROME_PATH || process.platform !== "linux") {
      browser = await puppeteer.launch({
        ...(process.env.THUMBNAIL_CHROME_PATH
          ? { executablePath: process.env.THUMBNAIL_CHROME_PATH }
          : { channel: "chrome" }),
        headless: true,
        args: proxyArgs,
        defaultViewport: viewport,
        timeout: 12000,
        protocolTimeout: 15000,
      })
    } else {
      const { default: chromium } = await import("@sparticuz/chromium")
      browser = await puppeteer.launch({
        executablePath: await chromium.executablePath(),
        args: [...chromium.args, ...proxyArgs],
        headless: "shell",
        defaultViewport: viewport,
        timeout: 12000,
        protocolTimeout: 15000,
      })
    }
    const active = browser
    deadline = setTimeout(() => {
      void active.close().catch(() => undefined)
    }, 30000)
    const page = await browser.newPage()
    await page.setBypassServiceWorker(true)
    await page.emulateMediaFeatures([
      { name: "prefers-reduced-motion", value: "reduce" },
    ])
    const response = await page.goto(url.href, {
      waitUntil: "domcontentloaded",
      timeout: 18000,
    })
    if (!response || response.status() >= 400)
      throw new ThumbnailError(
        422,
        "공개 페이지를 열지 못했습니다. 주소와 사이트 상태를 확인해 주세요.",
      )
    await page
      .waitForNetworkIdle({ idleTime: 600, timeout: 4000 })
      .catch(() => undefined)
    await page.evaluate(() => window.scrollTo(0, 0))
    const image = Buffer.from(
      await page.screenshot({ type: "jpeg", quality: 82, fullPage: false }),
    )
    if (!image.length || image.length > thumbnailMaxBytes)
      throw new ThumbnailError(
        422,
        "캡처 이미지가 너무 큽니다. 이미지 URL을 직접 입력해 주세요.",
      )
    return { image, sourceUrl: url.href }
  } catch (error) {
    if (error instanceof ThumbnailError) throw error
    throw new ThumbnailError(
      503,
      "화면을 캡처하지 못했습니다. 잠시 후 다시 시도하거나 썸네일 이미지 URL을 직접 입력해 주세요.",
    )
  } finally {
    if (deadline) clearTimeout(deadline)
    await browser?.close().catch(() => undefined)
    await proxy.close()
  }
}
