import type { ButtonHTMLAttributes, ReactNode } from 'react'

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost'
export type ButtonSize = 'sm' | 'md'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  pending?: boolean
  pendingLabel?: ReactNode
  variant?: ButtonVariant
  size?: ButtonSize
}

export function Button({
  pending = false,
  pendingLabel = 'Guardando…',
  variant = 'primary',
  size = 'md',
  className,
  disabled,
  children,
  type = 'button',
  ...props
}: Props) {
  const classes = ['btn', 'btn-' + variant, 'btn-' + size, className].filter(Boolean).join(' ')
  return <button {...props} type={type} className={classes} disabled={disabled || pending} aria-busy={pending}>{pending ? pendingLabel : children}</button>
}
