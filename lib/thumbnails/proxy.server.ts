import "server-only"
import http from "node:http"
import net from "node:net"
import type { Duplex } from "node:stream"
import { resolvePublicHost, thumbnailUrl } from "./network"

// Keep redirects, subresources and WebSocket tunnels behind the same public-IP
// check. URL checks alone do not protect a browser from SSRF or DNS rebinding.
export async function startThumbnailProxy() {
  const sockets = new Set<Duplex>()
  let transferred = 0
  const track = <T extends Duplex>(socket: T) => {
    sockets.add(socket)
    socket.on("close", () => sockets.delete(socket))
    socket.on("error", () => socket.destroy())
    socket.on("data", (chunk) => {
      transferred += chunk.length
      if (transferred > 64 * 1024 * 1024)
        for (const active of sockets) active.destroy()
    })
    socket.setMaxListeners(20)
    return socket
  }
  const server = http.createServer((request, response) => {
    void (async () => {
      const target = thumbnailUrl(request.url)
      if (target.protocol !== "http:") throw new Error("Use CONNECT for HTTPS")
      const resolved = await resolvePublicHost(target.hostname)
      if (response.destroyed) return
      const headers: http.OutgoingHttpHeaders = {
        ...request.headers,
        host: target.host,
      }
      delete headers["proxy-authorization"]
      delete headers["proxy-connection"]
      const upstream = http.request(
        {
          hostname: resolved.address,
          family: resolved.family,
          port: 80,
          path: target.pathname + target.search,
          method: request.method,
          headers,
          agent: false,
        },
        (incoming) => {
          response.writeHead(incoming.statusCode ?? 502, incoming.headers)
          incoming.pipe(response)
        },
      )
      upstream.on("socket", track)
      upstream.setTimeout(10000, () => upstream.destroy())
      upstream.on("error", () => {
        if (!response.headersSent) response.writeHead(502)
        response.end()
      })
      request.pipe(upstream)
    })().catch(() => {
      if (!response.headersSent) response.writeHead(403)
      response.end()
    })
  })
  server.on("connect", (request, client, head) => {
    void (async () => {
      const target = thumbnailUrl(`https://${request.url}`)
      const resolved = await resolvePublicHost(target.hostname)
      if (client.destroyed) return
      const upstream = track(
        net.connect({
          host: resolved.address,
          family: resolved.family,
          port: 443,
        }),
      )
      upstream.setTimeout(15000, () => upstream.destroy())
      upstream.once("connect", () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n")
        if (head.length) upstream.write(head)
        client.pipe(upstream)
        upstream.pipe(client)
      })
      client.on("close", () => upstream.destroy())
      upstream.on("close", () => client.destroy())
    })().catch(() => {
      client.end("HTTP/1.1 403 Forbidden\r\n\r\n")
    })
  })
  server.on("connection", (socket) => {
    track(socket)
    socket.setTimeout(15000, () => socket.destroy())
  })
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", resolve)
  })
  const port = (server.address() as net.AddressInfo).port
  return {
    url: `http://127.0.0.1:${port}`,
    close: async () => {
      for (const socket of sockets) socket.destroy()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}
