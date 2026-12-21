import type { ReactNode } from 'react'
import { useSesion } from '../providers/SessionContext'
import { modules } from '../routes/modules'
import { puedeAcceder } from '../routes/access'
import { AppLink } from '../routes/AppLink'
import { Button } from '../../components/ui/Button'
import { Navbar } from '../../components/ui/Navbar'
import { Footer } from '../../components/ui/Footer'
import { ModuleIcon } from '../../components/ui/ModuleIcon'
import { ThemeToggle } from '../../components/ui/ThemeToggle'
import { BrandSymbol } from '../../components/ui/BrandSymbol'
import { AssetIcon } from '../../components/ui/AssetIcon'

function HomeIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 10 12 3l9 7M5 9v12h5v-7h4v7h5V9" />
    </svg>
  )
}

function ChevronIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m9 18 6-6-6-6" />
    </svg>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const { sesion, negocioId, pending, store } = useSesion()
  if (!sesion) return null
  const path = window.location.pathname
  const available = modules.filter((entry) => entry.id !== 'auth' && puedeAcceder(entry, sesion, negocioId))
  const current = modules.find((entry) => entry.path === path)
  const business = sesion.negocios.find((item) => item.id === negocioId)

  const isHome = path === '/'
  const sectionLabel = current?.ambito === 'plataforma' ? 'Plataforma' : 'Negocio'

  return (
    <div className="app-workspace">
      {/* ── SIDEBAR ── */}
      <aside className="workspace-sidebar">
        <AppLink href="/" className="workspace-brand">
          <span className="workspace-brand-mark"><BrandSymbol /></span>
          <span>
            Gestión de negocios
            <small>ESPACIO DE ADMINISTRACIÓN</small>
          </span>
        </AppLink>

        <div className="context-selector sidebar-context">
          <label htmlFor="negocio-activo">LOCAL ACTIVO</label>
          <select
            id="negocio-activo"
            disabled={pending || sesion.negocios.length === 0}
            value={negocioId ?? ''}
            onChange={(e) => store.cambiarNegocio(Number(e.target.value))}
          >
            {sesion.negocios.length === 0 && <option value="">Sin negocios disponibles</option>}
            {sesion.negocios.map((n) => <option key={n.id} value={n.id}>{n.matriz_id ? (n.matriz_nombre + ' · ' + n.nombre) : n.nombre + (n.matriz_id === null ? ' · Principal' : '')}</option>)}
          </select>
        </div>

        <p className="sidebar-label">NAVEGACIÓN</p>
        <Navbar>
          <AppLink href="/" aria-current={isHome ? 'page' : undefined}>
            <ModuleIcon name="home" />Inicio
          </AppLink>
          {available.map((entry) => (
            <AppLink key={entry.id} href={entry.path} aria-current={path === entry.path ? 'page' : undefined}>
              <ModuleIcon name={entry.id === 'auth' ? 'home' : entry.id as Parameters<typeof ModuleIcon>[0]['name']} />
              {entry.label}
            </AppLink>
          ))}
        </Navbar>

        <div className="sidebar-bottom">
          <span className="sidebar-session"><i /> Sesión activa</span>
          <Footer />
        </div>
      </aside>

      {/* ── TOPBAR ── */}
      <header className="workspace-topbar">
        {/* Breadcrumb */}
        <nav className="workspace-breadcrumb" aria-label="Ruta de navegación">
          <AppLink href="/" className="breadcrumb-home" aria-label="Ir al inicio">
            <HomeIcon />
            <span>Inicio</span>
          </AppLink>
          {!isHome && current && (
            <>
              <span className="breadcrumb-sep" aria-hidden="true"><ChevronIcon /></span>
              <span className="breadcrumb-section" style={{ color: 'var(--muted)', fontSize: '.68rem' }}>{sectionLabel}</span>
              <span className="breadcrumb-sep" aria-hidden="true"><ChevronIcon /></span>
              <strong aria-current="page">{current.label}</strong>
            </>
          )}
          {!isHome && !current && (
            <>
              <span className="breadcrumb-sep" aria-hidden="true"><ChevronIcon /></span>
              <strong>Página no disponible</strong>
            </>
          )}
        </nav>

        {/* Account */}
        <div className="workspace-account">
          <ThemeToggle />

          {/* Context dot + business chip */}
          {business && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '4px 10px', background: 'var(--surface-raised)', border: '1.5px solid var(--border)', borderRadius: '20px', fontSize: '.67rem', color: 'var(--muted)', flexShrink: 0 }}>
              <span className="context-dot" />
              <span style={{ fontWeight: 600, color: 'var(--text)', maxWidth: '100px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{business.nombre}</span>
            </div>
          )}

          <span className="account-avatar" aria-hidden="true">
            {sesion.usuario.username.slice(0, 2).toUpperCase()}
          </span>
          <div className="account-info" style={{ lineHeight: 1.3 }}>
            <strong>{sesion.usuario.username}</strong>
            <small>Cuenta activa</small>
          </div>

          <Button
            className="logout-button"
            aria-label="Cerrar sesión"
            title="Cerrar sesión"
            disabled={pending}
            onClick={() => void store.logout()}
          >
            <AssetIcon name="logout" />
          </Button>
        </div>
      </header>

      {/* ── MAIN ── */}
      <main id="contenido" className="workspace-main" tabIndex={-1}>
        {/* Context banner */}
        <div className="workspace-context">
          <div>
            <span className="context-dot" />
            <span>CONTEXTO</span>
            <strong>
              {current?.ambito === 'plataforma' ? 'Plataforma' : business?.nombre ?? 'Sin negocio'}
            </strong>
            {current?.ambito !== 'plataforma' && business?.matriz_nombre && <small>Sucursal de {business.matriz_nombre}</small>}
            {current?.ambito !== 'plataforma' && business && (
              <small style={{ background: 'var(--border)', borderRadius: '4px', padding: '1px 6px' }}>ID {business.id}</small>
            )}
          </div>
          <span className="context-hint">Acceso según tus permisos activos</span>
        </div>

        <div className="workspace-content">
          {children}
        </div>
      </main>
    </div>
  )
}
