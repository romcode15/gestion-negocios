import type { FormEventHandler, ReactNode } from 'react'
import { Button } from './Button'

export interface FilterBarProps {
  ariaLabel: string
  title?: string
  onSubmit: FormEventHandler<HTMLFormElement>
  submitLabel?: string
  onReset?: () => void
  resetLabel?: string
  extraActions?: ReactNode
  children: ReactNode
}

export function FilterBar({
  ariaLabel,
  title,
  onSubmit,
  submitLabel = 'Filtrar',
  onReset,
  resetLabel = 'Limpiar filtros',
  extraActions,
  children,
}: FilterBarProps) {
  return (
    <form className="filter-bar" onSubmit={onSubmit} role="search" aria-label={ariaLabel} noValidate>
      {title && <h2 className="filter-bar-title">{title}</h2>}
      <div className="filter-bar-fields">{children}</div>
      <div className="filter-bar-actions">
        <Button type="submit" variant="primary" size="sm">{submitLabel}</Button>
        {onReset && <Button type="button" variant="secondary" size="sm" onClick={onReset}>{resetLabel}</Button>}
        {extraActions}
      </div>
    </form>
  )
}
