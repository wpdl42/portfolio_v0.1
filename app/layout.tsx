import type { Metadata, Viewport } from "next"
import type { ReactNode } from "react"
import { orbEntranceSessionScript } from "@/lib/orb-entrance"
import "./globals.css"
import "./orb.css"
import "./entrance.css"
import "./cms.css"

export const metadata: Metadata = {
  title: {
    default: "Jang Jumin | Portfolio",
    template: "%s | Jang Jumin",
  },
  description: "학습 및 프로젝트 포트폴리오",
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f8f6f3",
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <script
          id="orb-entrance-session"
          dangerouslySetInnerHTML={{ __html: orbEntranceSessionScript }}
        />
      </head>
      <body>
        <main>{children}</main>
      </body>
    </html>
  )
}
