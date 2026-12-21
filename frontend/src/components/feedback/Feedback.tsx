import type { ReactNode } from 'react'

function SpinnerIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"
      style={{ animation: 'feedback-spin 0.9s linear infinite', flexShrink: 0 }}>
      <style>{`@keyframes feedback-spin { to { transform: rotate(360deg); } }`}</style>
      <path d="M21 12a9 9 0 1 1-6.219-8.56" />
    </svg>
  )
}

export function Loading({ children = 'Cargando…' }: { children?: ReactNode }) {
  return (
    <div role="status" style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '1.1rem 1.3rem', color: 'var(--muted)', fontSize: '.8rem', fontWeight: 500 }}>
      <SpinnerIcon />
      {children}
    </div>
  )
}

export function EmptyState({ title = 'No hay resultados', children }: { title?: string; children?: ReactNode }) {
  return (
    <section className="feedback" style={{ textAlign: 'center', padding: '2.5rem 1.5rem' }}>
      <div style={{ display: 'inline-grid', placeItems: 'center', width: '52px', height: '52px', borderRadius: '50%', background: 'var(--border)', marginBottom: '1rem' }}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35M11 8v3m0 3h.01" />
        </svg>
      </div>
      <h2 style={{ margin: '0 0 .5rem', fontSize: '.95rem', color: 'var(--text)', fontWeight: 700 }}>{title}</h2>
      {children && <div style={{ fontSize: '.78rem', color: 'var(--muted)', lineHeight: 1.6 }}>{children}</div>}
    </section>
  )
}

export function ErrorMessage({ children }: { children: ReactNode }) {
  return (
    <div className="feedback error" role="alert" style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0, marginTop: '1px' }}>
        <circle cx="12" cy="12" r="10" /><path d="m9 9 6 6m0-6-6 6" />
      </svg>
      <span>{children}</span>
    </div>
  )
}

export function AccessDenied() {
  return (
    <div className="feedback error" role="alert" style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0, marginTop: '1px' }}>
        <rect x="3" y="11" width="18" height="11" rx="2" />
        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
      </svg>
      <span>No tienes permiso para acceder a esta sección.</span>
    </div>
  )
}
