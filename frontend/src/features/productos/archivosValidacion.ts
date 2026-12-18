import type { TipoArchivoProducto } from './archivos'

// Límites de referencia para mostrar y validar antes de enviar. Django revalida todo.
export const LIMITES_ARCHIVO: Record<TipoArchivoProducto, { maximo: number; tipos: string[]; accept: string; texto: string }> = {
  imagen: { maximo: 5 * 1024 * 1024, tipos: ['image/jpeg', 'image/png', 'image/webp'], accept: 'image/jpeg,image/png,image/webp', texto: 'Imagen JPEG, PNG o WebP de hasta 5 MiB.' },
  documento: { maximo: 10 * 1024 * 1024, tipos: ['application/pdf'], accept: 'application/pdf', texto: 'Documento PDF de hasta 10 MiB.' },
}

export function validarArchivoLocal(archivo: { type: string; size: number }, tipo: TipoArchivoProducto): string | null {
  const limite = LIMITES_ARCHIVO[tipo]
  if (!limite.tipos.includes(archivo.type)) return `Formato no permitido. ${limite.texto}`
  if (archivo.size === 0) return 'El archivo está vacío.'
  if (archivo.size > limite.maximo) return `El archivo supera el tamaño máximo. ${limite.texto}`
  return null
}

export function tamanoLegible(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
}

export function nuevaClaveOperacion(): string {
  return crypto.randomUUID()
}
