import type { ConfiguracionProductos } from './types'

// Señal local: la pantalla de configuración publica la respuesta confirmada
// por Django para que los consumidores montados la usen sin otra consulta.
const listeners = new Set<(configuracion: ConfiguracionProductos) => void>()

export function suscribirConfiguracionActualizada(listener: (configuracion: ConfiguracionProductos) => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function notificarConfiguracionActualizada(configuracion: ConfiguracionProductos): void {
  for (const listener of [...listeners]) listener(configuracion)
}
