import { LoginForm } from '../components/LoginForm'
import { useSesion } from '../../../app/providers/SessionContext'
import { ApiFeedback } from '../../../components/feedback/ApiFeedback'
import { Button } from '../../../components/ui/Button'
import { BrandSymbol } from '../../../components/ui/BrandSymbol'
import { LandingPage } from '../../landing/pages/LandingPage'

/** Portada pública con el acceso integrado: es lo que ve toda visita sin sesión. */
export function AuthPage() {
  const { error, logoutUnconfirmed, store } = useSesion()
  return <LandingPage acceso={
    <section className="login-card landing-login" aria-labelledby="login-title">
      <div className="login-card-heading">
        <span className="login-logo"><BrandSymbol /></span>
        <p className="login-product">Gestión de Negocios</p>
        <h2 id="login-title">Acceso a la plataforma</h2>
        <p>Introduce tus credenciales para acceder a tus negocios y permisos autorizados.</p>
      </div>
      {error && error.code !== 'not_authenticated' && <ApiFeedback error={error} />}
      {logoutUnconfirmed && <div className="feedback"><p>La sesión local se limpió, pero el servidor no confirmó el cierre. Reintenta cerrarla.</p><Button onClick={() => void store.logout()}>Reintentar cierre de sesión</Button></div>}
      <LoginForm />
      <div className="login-card-note">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="11" width="18" height="11" rx="2" />
          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
        </svg>
        Una cuenta, acceso a todos tus negocios según tus permisos.
      </div>
    </section>
  } />
}
