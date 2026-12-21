export type StatusTone = 'success' | 'danger' | 'warning' | 'info' | 'neutral'

export type StatusBadgeProps =
  | { active: boolean; label?: string; tone?: StatusTone }
  | { active?: never; label: string; tone?: StatusTone }

export function StatusBadge({ active, label, tone }: StatusBadgeProps) {
  const resolvedTone: StatusTone = tone ?? (active ? 'success' : 'danger')
  const toneClass =
    resolvedTone === 'success' ? 'is-active'
      : resolvedTone === 'danger' ? 'is-inactive'
        : 'is-' + resolvedTone
  const text = label ?? (active ? 'Activo' : 'Inactivo')
  return <span className={'status-badge ' + toneClass}><span aria-hidden="true" />{text}</span>
}
