import type { PresentacionVentaOpcion, VentaProductoOpcion } from '../types'
export type { PresentacionVentaOpcion }

export type ProductoVentaDraft = VentaProductoOpcion
export interface LineaVentaDraft {
  producto: ProductoVentaDraft
  cantidad: string
  precio_unitario_esperado: string
  presentacion: PresentacionVentaOpcion | null
}
export interface VentaDraft {
  lineas: readonly LineaVentaDraft[]
  observaciones: string
  configuracion_version_esperada: number | null
}
export interface VentaDraftActions {
  agregar(producto: ProductoVentaDraft, cantidad?: string, presentacion?: PresentacionVentaOpcion | null): void
  cambiarCantidad(productoId: number, cantidad: string, presentacionId?: number | null): void
  revisarProducto(producto: ProductoVentaDraft): void
  quitar(productoId: number, presentacionId?: number | null): void
  cambiarObservaciones(observaciones: string): void
  vaciar(): void
}
export interface VentaDraftValue extends VentaDraftActions {
  negocioId: number
  busy: boolean
  draft: VentaDraft
  snapshot(): VentaDraft
  iniciarEnvio(): VentaDraft
  terminarEnvio(exito?: boolean): void
}

