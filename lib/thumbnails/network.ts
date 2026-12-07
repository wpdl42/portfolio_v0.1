import { lookup } from "node:dns/promises"
import { BlockList, isIP } from "node:net"

export class ThumbnailError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const blocked = new BlockList()
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const)
  blocked.addSubnet(address, prefix, "ipv4")
const globalV6 = new BlockList()
globalV6.addSubnet("2000::", 3, "ipv6")
for (const [address, prefix] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const)
  blocked.addSubnet(address, prefix, "ipv6")

export function isPublicAddress(address: string) {
  const family = isIP(address)
  return family === 4
    ? !blocked.check(address, "ipv4")
    : family === 6 &&
        globalV6.check(address, "ipv6") &&
        !blocked.check(address, "ipv6")
}

export function thumbnailUrl(input: unknown) {
  if (
    typeof input !== "string" ||
    input.length > 2048 ||
    /[\u0000-\u0020\\]/.test(input.trim())
  )
    throw new ThumbnailError(
      422,
      "공개 사이트의 http(s) 배포 주소를 입력해 주세요.",
    )
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    throw new ThumbnailError(422, "올바른 배포 주소를 입력해 주세요.")
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "")
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port ||
    (!host.includes(".") && !isIP(host)) ||
    /(^|\.)(localhost|local|internal|test|invalid|example|onion)$/.test(host) ||
    (isIP(host) && !isPublicAddress(host))
  )
    throw new ThumbnailError(
      422,
      "인터넷에 공개된 사이트의 기본 http(s) 주소만 캡처할 수 있습니다.",
    )
  url.hash = ""
  return url
}

// Every upstream connection uses this resolved address directly. DNS cannot
// change to a private address between validation and the browser connection.
export async function resolvePublicHost(host: string) {
  host = host.replace(/^\[|\]$/g, "")
  const addresses = isIP(host)
    ? [{ address: host, family: isIP(host) }]
    : await lookup(host, { all: true, verbatim: true }).catch(() => {
        throw new ThumbnailError(
          422,
          "사이트 주소에 연결할 수 없습니다. 배포 주소를 확인해 주세요.",
        )
      })
  if (
    !addresses.length ||
    addresses.some((item) => !isPublicAddress(item.address))
  )
    throw new ThumbnailError(422, "내부 네트워크 주소는 캡처할 수 없습니다.")
  return addresses[0]
}
