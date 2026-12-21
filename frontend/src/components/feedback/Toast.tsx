import { useEffect, useRef, useState } from 'react'
import type { ToastOptions } from './ToastContext'

const icons = {
  success: (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="m7 12 3 3 7-7" />
    </svg>
  ),
  error: (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="m9 9 6 6m0-6-6 6" />
    </svg>
  ),
  warning: (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
      <path d="M12 9v4m0 4h.01" />
    </svg>
  ),
  info: (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="M12 7v1m0 3v6" />
    </svg>
  ),
}

export function Toast({ type, title, message, duration = 7000, onClose }: ToastOptions & { onClose: () => void }) {
  const [paused, setPaused] = useState(false)
  const [exiting, setExiting] = useState(false)
  const startRef = useRef<number>(Date.now())
  const remainingRef = useRef<number>(duration)

  function close() {
    setExiting(true)
    setTimeout(onClose, 220)
  }

  useEffect(() => {
    if (duration <= 0 || paused) return
    const timer = setTimeout(close, remainingRef.current)
    return () => clearTimeout(timer)
  }, [duration, paused]) // eslint-disable-line

  function handlePause() {
    remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startRef.current))
    setPaused(true)
  }
  function handleResume() {
    startRef.current = Date.now()
    setPaused(false)
  }

  return (
    <div
      className={`toast toast-${type}`}
      style={exiting ? { animation: 'toast-leave 220ms ease both' } : undefined}
      onMouseEnter={handlePause}
      onMouseLeave={handleResume}
      onFocus={handlePause}
      onBlur={handleResume}
    >
      <style>{`@keyframes toast-leave { from { opacity:1; transform:translateY(0) scale(1); } to { opacity:0; transform:translateY(-8px) scale(.95); } }`}</style>
      <span className="toast-icon">{icons[type] ?? icons.info}</span>
      <div className="toast-content" role={type === 'error' || type === 'warning' ? 'alert' : 'status'}>
        <strong>{title}</strong>
        {message && <p>{message}</p>}
      </div>
      <button type="button" className="toast-close" aria-label="Cerrar notificación" onClick={close}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
          <path d="m6 6 12 12M18 6 6 18" />
        </svg>
      </button>
      {/* Progress bar */}
      {duration > 0 && !paused && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute', bottom: 0, left: 0,
            height: '3px', borderRadius: '0 0 12px 12px',
            background: 'currentColor', opacity: .35,
            animation: `toast-progress ${remainingRef.current}ms linear both`,
            transformOrigin: 'left',
          }}
        />
      )}
      <style>{`@keyframes toast-progress { from { width: 100%; } to { width: 0%; } }`}</style>
    </div>
  )
}
