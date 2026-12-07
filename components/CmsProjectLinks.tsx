"use client"

import type { Project } from "@/lib/projects/types"

export type CmsProjectOption = Pick<Project, "id" | "title" | "visibility">

function selectedIds(value: string) {
  return new Set(
    value
      .split(/[,，\n]/)
      .map(Number)
      .filter((id) => Number.isSafeInteger(id) && id > 0),
  )
}

export function CmsProjectLinks({
  projects,
  value,
  disabled,
  error,
  hint,
  onChange,
}: {
  projects: CmsProjectOption[]
  value: string
  disabled: boolean
  error?: string
  hint?: string
  onChange: (value: string) => void
}) {
  const selected = selectedIds(value)
  const available = new Set(projects.map((project) => project.id))
  const options: (CmsProjectOption & { unavailable?: boolean })[] = [
    ...projects,
    ...[...selected]
      .filter((id) => !available.has(id))
      .map((id) => ({ id, title: `프로젝트 #${id}`, unavailable: true })),
  ]
  return (
    <fieldset
      className="cms-project-links cms-field-wide"
      id="cms-projectIds"
      tabIndex={-1}
      disabled={disabled}
      aria-invalid={!!error}
      aria-describedby="hint-projectIds"
    >
      <legend>관련 프로젝트 링크</legend>
      <div className="cms-project-options">
        {options.map((project) => (
          <label className="cms-project-option" key={project.id}>
            <input
              type="checkbox"
              value={project.id}
              checked={selected.has(project.id)}
              onChange={(event) => {
                const next = new Set(selected)
                if (event.target.checked) next.add(project.id)
                else next.delete(project.id)
                onChange([...next].join(", "))
              }}
            />
            <span>
              {project.title}
              {project.unavailable ? (
                <small>현재 목록에 없음 · 연결 유지 중</small>
              ) : project.visibility === "private" ? (
                <small>비공개</small>
              ) : null}
            </span>
          </label>
        ))}
        {!options.length && (
          <p>
            등록된 프로젝트가 없습니다. 아래 추가 링크에 직접 주소를 입력할 수
            있습니다.
          </p>
        )}
      </div>
      <p id="hint-projectIds" className={error ? "cms-field-error" : ""}>
        {error || hint}
      </p>
    </fieldset>
  )
}
