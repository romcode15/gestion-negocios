import type { ReactNode } from 'react'
import { useSesion } from '../providers/SessionContext'
import { puedeAcceder } from './access'
import { AppLink } from './AppLink'
import { modules } from './modules'
import type { EntradaModulo } from './types'

// Enlace a otro módulo solo si está registrado y la sesión puede abrirlo en el
// negocio activo. Un módulo aún no publicado o sin permiso no muestra enlace.
export function EnlaceModulo({ modulo, children }: { modulo: EntradaModulo['id'] | string; children: ReactNode }) {
  const { sesion, negocioId } = useSesion()
  const entry = modules.find((item) => item.id === modulo)
  if (!entry || !sesion || !puedeAcceder(entry, sesion, negocioId)) return null
  return <AppLink href={entry.path}>{children}</AppLink>
}
