import type { ReactNode } from 'react'

export interface PageHeadingProps {
  title: string
  description?: string
  eyebrow?: string
  actions?: ReactNode
}

export function PageHeading({ title, description, eyebrow = 'ADMINISTRACIÓN', actions }: PageHeadingProps) {
  return (
    <div className="page-heading page-heading-bar">
      <div className="page-heading-copy">
        {eyebrow && <p className="page-eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="page-description">{description}</p>}
      </div>
      {actions && <div className="page-heading-actions">{actions}</div>}
    </div>
  )
}
