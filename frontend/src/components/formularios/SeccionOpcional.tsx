import type { ReactNode } from 'react'
import type { CapacidadesProductos } from '../../features/configuracion/types'
export function SeccionOpcional({ configuracion, capacidad, permitido, title, children }: {
  configuracion: CapacidadesProductos; capacidad: keyof CapacidadesProductos; permitido: boolean; title: string; children: ReactNode
}) {
  return configuracion[capacidad] && permitido ? <fieldset className="configurable-section"><legend>{title}</legend>{children}</fieldset> : null
}
