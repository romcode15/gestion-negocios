import { useLayoutEffect, useRef } from 'react'
import type { FormEventHandler } from 'react'
import type { ApiError } from '../../api/types'
import { ApiFeedback } from '../feedback/ApiFeedback'
import { Modal } from './Modal'
import type { ModalProps } from './Modal'
import { Button } from './Button'
export interface FormModalProps extends Omit<ModalProps, 'busy'> {
  onSubmit: FormEventHandler<HTMLFormElement>
  pending?: boolean
  actionText: string
  pendingText?: string
  cancelText?: string
  error?: ApiError | null
  submitDisabled?: boolean
}
export function FormModal({ onSubmit, pending = false, actionText, pendingText = 'Guardando…', cancelText = 'Cancelar', error, submitDisabled = false, children, ...modalProps }: FormModalProps) {
  const form = useRef<HTMLFormElement>(null)
  const summary = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (error && !pending) (form.current?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? summary.current)?.focus()
  }, [error, pending])
  return <Modal {...modalProps} busy={pending}>
    <form ref={form} className="form-modal" noValidate aria-busy={pending} onSubmit={(event) => {
      event.preventDefault()
      if (!pending && !submitDisabled) onSubmit(event)
    }}>
      {error && <div ref={summary} tabIndex={-1} aria-label="Errores del formulario"><ApiFeedback error={error} /></div>}
      <fieldset className="form-modal-fields" disabled={pending}>{children}</fieldset>
      <footer className="modal-actions">
        <Button type="button" variant="secondary" className="modal-cancel" disabled={pending} onClick={modalProps.onClose}>{cancelText}</Button>
        <Button type="submit" variant="primary" disabled={submitDisabled} pending={pending} pendingLabel={pendingText}>{actionText}</Button>
      </footer>
    </form>
  </Modal>
}
