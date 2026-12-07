"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import type { PortfolioContent } from "@/lib/cms/types"
import { Lounge } from "@/components/lounge/Lounge"
import { useBackgroundDismiss } from "@/hooks/useBackgroundDismiss"

export function OrbEditorialPanel({
  category,
  open,
  onClose,
  content,
  isAdmin,
}: {
  category: "about" | "contact"
  open: boolean
  onClose: () => void
  content: PortfolioContent
  isAdmin: boolean
}) {
  const contactDetails = content.contact
  const about = content.about
  const rootRef = useRef<HTMLDivElement>(null)
  const [copyStatus, setCopyStatus] = useState("")
  const background = useBackgroundDismiss(onClose, open)
  useEffect(() => {
    const bodyOverflow = document.body.style.overflow
    const htmlOverflow = document.documentElement.style.overflow
    document.body.style.overflow = "hidden"
    document.documentElement.style.overflow = "hidden"
    return () => {
      document.body.style.overflow = bodyOverflow
      document.documentElement.style.overflow = htmlOverflow
    }
  }, [])
  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() =>
      rootRef.current
        ?.querySelector<HTMLElement>("h1")
        ?.focus({ preventScroll: true }),
    )
    return () => cancelAnimationFrame(frame)
  }, [category, open])
  async function copyEmail() {
    if (!contactDetails.email) return
    try {
      await navigator.clipboard.writeText(contactDetails.email)
      setCopyStatus("이메일을 복사했습니다.")
    } catch {
      setCopyStatus("복사하지 못했습니다. 이메일 주소를 선택해 복사해 주세요.")
    }
  }
  return (
    <div
      className={`orb-editorial orb-editorial-${category}`}
      {...background}
      data-open={open}
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={category === "contact" ? "Lounge" : undefined}
      aria-labelledby={
        category === "contact" ? undefined : "orb-editorial-title"
      }
      inert={!open}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return
        if ((event.target as HTMLElement).closest("dialog")) return
        const targets = Array.from(
          rootRef.current!.querySelectorAll<HTMLElement>(
            'a[href]:not([tabindex="-1"]),button:not(:disabled):not([tabindex="-1"]),input:not(:disabled),textarea:not(:disabled),summary,select:not(:disabled),[tabindex="0"]',
          ),
        ).filter((element) => element.getClientRects().length > 0)
        const first = targets[0],
          last = targets[targets.length - 1]
        if (
          event.shiftKey &&
          (document.activeElement === first ||
            document.activeElement?.tagName === "H1")
        ) {
          event.preventDefault()
          last?.focus()
        } else if (
          !event.shiftKey &&
          (document.activeElement === last ||
            document.activeElement?.tagName === "H1")
        ) {
          event.preventDefault()
          first?.focus()
        }
      }}
    >
      <button
        className={
          category === "contact" ? "orb-editorial-dim" : "orb-about-backdrop"
        }
        data-navigation-background
        aria-label={`${category === "contact" ? "Lounge" : "About"} 배경 닫기`}
        tabIndex={-1}
      />
      <button
        className="orb-editorial-close"
        aria-label={`${category === "about" ? "소개" : "Lounge"} 닫기`}
        onClick={onClose}
      >
        ×
      </button>
      {isAdmin && category === "about" && (
        <Link className="cms-edit-link cms-editorial-edit" href="/admin/about">
          소개 편집
        </Link>
      )}
      <div className="orb-editorial-content" data-navigation-content>
        {category === "contact" ? (
          <Lounge />
        ) : (
          <div className="orb-about-type">
            <p className="orb-editorial-eyebrow">
              {content.categories.find((item) => item.id === "about")?.label}
            </p>
            <h1 id="orb-editorial-title" tabIndex={-1}>
              {about.name || "소개 등록 예정"}
            </h1>
            <p className="orb-about-lead">{about.lead}</p>
            <section>
              <h2>{about.bioTitle}</h2>
              <p>{about.bio}</p>
            </section>
            <section>
              <h2>{about.interestsTitle}</h2>
              <p>{about.interests}</p>
            </section>
            <section>
              <h2>{about.workStyleTitle}</h2>
              <p>{about.workStyle}</p>
            </section>
            <section>
              <h2>이력서</h2>
              {about.resume ? (
                <a href={about.resume} target="_blank" rel="noreferrer">
                  이력서 보기 ↗
                </a>
              ) : (
                <p className="orb-pending">등록 예정</p>
              )}
            </section>
            <section className="orb-about-contact">
              <h2>{contactDetails.heading || "함께 이야기해요."}</h2>
              <p className="orb-about-contact-intro">{contactDetails.intro}</p>
              <div className="orb-about-email">
                {contactDetails.email ? (
                  <>
                    <a href={`mailto:${contactDetails.email}`}>
                      {contactDetails.email}
                    </a>
                    <button onClick={copyEmail}>이메일 복사</button>
                  </>
                ) : (
                  <p>
                    이메일 <span>등록 예정</span>
                  </p>
                )}
                <span role="status" aria-live="polite">
                  {copyStatus}
                </span>
              </div>
              <nav aria-label="외부 연락 링크">
                {contactDetails.github && (
                  <a
                    href={contactDetails.github}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {contactDetails.githubLabel || "GitHub"}{" "}
                    <span>새 탭 ↗</span>
                  </a>
                )}
                {contactDetails.blog && (
                  <a
                    href={contactDetails.blog}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {contactDetails.blogLabel || "Blog"} <span>새 탭 ↗</span>
                  </a>
                )}
                {(contactDetails.links ?? []).map((link) => (
                  <a
                    key={link.url}
                    href={link.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {link.label} <span>새 탭 ↗</span>
                  </a>
                ))}
              </nav>
              {isAdmin && (
                <Link
                  className="cms-edit-link"
                  href="/admin/about?section=contact"
                >
                  연락 정보 편집
                </Link>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  )
}
