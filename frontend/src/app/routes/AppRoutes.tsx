import { useEffect, useRef } from 'react'
import { modules } from './modules'
import { AccessDenied, EmptyState, Loading } from '../../components/feedback/Feedback'
import { ApiFeedback } from '../../components/feedback/ApiFeedback'
import { useSesion } from '../providers/SessionContext'
import { AppShell } from '../layouts/AppShell'
import { LoginLayout } from '../layouts/Layouts'
import { puedeAcceder } from './access'
import { AppLink } from './AppLink'
import { navegar, useRuta } from './navigation'
import { AuthPage } from '../../features/auth/pages'
import { ModuleIcon } from '../../components/ui/ModuleIcon'
export function AppRoutes() {
  const path = useRuta()
  const { status, sesion, negocioId, revision, error, store } = useSesion()
  const content = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (status === 'anonymous' && path !== '/') navegar('/', true)
  }, [status, path])
  useEffect(() => { content.current?.focus() }, [path, status, revision])
  const entry = modules.find((module) => module.path === path)
  let page
  if (status === 'restoring') page = <LoginLayout><Loading>Verificando sesión…</Loading></LoginLayout>
  else if (status === 'restore_error') page = <LoginLayout>{error && <ApiFeedback error={error} onRetry={() => void store.restaurar()} />}</LoginLayout>
  else if (!sesion) page = <AuthPage />
  else {
    let section
    if (path === '/') section = <section>
      <div className="page-heading page-heading-bar" style={{ marginBottom: '24px' }}>
        <div className="page-heading-copy">
          <p className="page-eyebrow">INICIO</p>
          <h1 style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            Bienvenido, {sesion.usuario.username}
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ color: 'var(--primary)', opacity: .7 }}><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78Z"/></svg>
          </h1>
          <p className="page-description">Selecciona una sección del menú para comenzar a trabajar.</p>
        </div>
      </div>
      {sesion.negocios.length === 0
        ? <div className="feedback" role="note" style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', padding: '18px 20px' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0, marginTop: '1px', color: 'var(--primary)' }}><circle cx="12" cy="12" r="10" /><path d="M12 7v1m0 3v6" /></svg>
            <div><strong style={{ display: 'block', marginBottom: '4px' }}>Sin negocios disponibles</strong><span style={{ fontSize: '.78rem', color: 'var(--muted)' }}>Tu sesión no tiene negocios autorizados. Puedes usar las secciones de plataforma si dispones de sus permisos.</span></div>
          </div>
        : <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px', marginTop: '8px' }}>
            {modules.filter(e => e.id !== 'auth' && puedeAcceder(e, sesion, negocioId)).slice(0, 8).map(entry => (
              <AppLink key={entry.id} href={entry.path} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '16px 18px', background: 'var(--surface)', border: '1.5px solid var(--border)', borderRadius: '12px', textDecoration: 'none', color: 'var(--text)', fontSize: '.8rem', fontWeight: 600, transition: 'all 160ms', boxShadow: 'var(--shadow-sm)' }}
                onMouseEnter={e => { (e.currentTarget as HTMLElement).style.borderColor = 'var(--primary)'; (e.currentTarget as HTMLElement).style.boxShadow = '0 4px 14px color-mix(in srgb, var(--primary) 20%, transparent)'; (e.currentTarget as HTMLElement).style.transform = 'translateY(-2px)'; }}
                onMouseLeave={e => { (e.currentTarget as HTMLElement).style.borderColor = ''; (e.currentTarget as HTMLElement).style.boxShadow = ''; (e.currentTarget as HTMLElement).style.transform = ''; }}>
                <span style={{ display: 'grid', placeItems: 'center', width: '36px', height: '36px', borderRadius: '9px', background: 'var(--primary-light)', color: 'var(--primary)', flexShrink: 0 }}>
                  <ModuleIcon name={entry.id as Parameters<typeof ModuleIcon>[0]['name']} />
                </span>
                {entry.label}
              </AppLink>
            ))}
          </div>
      }
    </section>
    else if (!entry) section = <EmptyState title="Página no disponible"><AppLink href="/">Volver al inicio</AppLink></EmptyState>
    else if (!puedeAcceder(entry, sesion, negocioId)) section = <><h1>Acceso denegado</h1><AccessDenied /></>
    else section = <entry.Page />
    // Remonta formularios y selecciones locales incluso al volver al mismo negocio.
    page = <AppShell><div key={path + ':' + revision} style={{ animation: 'content-enter 280ms cubic-bezier(.22,1,.36,1) both' }}>{section}</div></AppShell>
  }
  return <><a className="skip-link" href="#contenido">Saltar al contenido</a><div ref={content} tabIndex={-1}>{page}</div></>
}
