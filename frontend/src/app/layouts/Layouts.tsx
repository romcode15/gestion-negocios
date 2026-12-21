import { ThemeToggle } from '../../components/ui/ThemeToggle'
import { BrandSymbol } from '../../components/ui/BrandSymbol'
import type { ReactNode } from 'react'
import { Navbar } from '../../components/ui/Navbar'
import { Footer } from '../../components/ui/Footer'

export function LoginLayout({ children }: { children: ReactNode }) {
  return (
    <main id="contenido" className="login-layout">
      <div className="login-center">
        <section className="login-card" aria-labelledby="login-title">
          <div className="login-theme"><ThemeToggle /></div>

          <div className="login-card-heading">
            <span className="login-logo">
              <BrandSymbol />
            </span>
            <p className="login-product">Gestión de Negocios</p>
            <h1 id="login-title">Acceso a la plataforma</h1>
            <p>Introduce tus credenciales para acceder a tus negocios y permisos autorizados.</p>
          </div>

          {children}

          <div className="login-card-note">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="11" width="18" height="11" rx="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
            Una cuenta, acceso a todos tus negocios según tus permisos.
          </div>
        </section>

        <footer className="login-caption">
          Tu equipo, tus negocios y tus accesos en un mismo lugar.
        </footer>
      </div>
    </main>
  )
}

type PanelProps = { children: ReactNode; navigation?: ReactNode; title: string }
function PanelLayout({ children, navigation, title }: PanelProps) {
  return (
    <div className="panel-layout">
      <header><strong>Gestión de negocios</strong></header>
      {navigation && <Navbar label={title}>{navigation}</Navbar>}
      <main id="contenido" className="card" tabIndex={-1}><h1>{title}</h1>{children}</main>
      <Footer />
    </div>
  )
}
export function PlataformaLayout(props: Omit<PanelProps, 'title'>) { return <PanelLayout {...props} title="Panel de plataforma" /> }
export function NegocioLayout(props: Omit<PanelProps, 'title'>) { return <PanelLayout {...props} title="Panel de negocio" /> }
