import type { ListOptions, RequestOptions } from '../../api/contracts'
import type { Pagina } from '../../api/types'

// Forma común de marcas y fabricantes/laboratorios: nombre y estado activo.
export interface NombradoBase {
  id: number
  negocio_id: number
  nombre: string
  activo: boolean
}

export interface FiltrosNombrados {
  search?: string
  activo?: boolean
}

// Adaptador de la API de cada catálogo (ver features/marcas y features/fabricantes).
export interface ApiCatalogoNombrado<T extends NombradoBase> {
  listar(negocioId: number, opciones: ListOptions & FiltrosNombrados): Promise<Pagina<T>>
  crear(negocioId: number, entrada: { nombre: string }, opciones?: RequestOptions): Promise<T>
  actualizar(
    negocioId: number,
    id: number,
    cambios: { nombre?: string; activo?: boolean },
    opciones?: RequestOptions,
  ): Promise<T>
}

export interface ConfigCatalogoNombrado<T extends NombradoBase> {
  titulo: string // "Marcas"
  singular: string // "marca"
  permisos: { listar: string; crear: string; editar: string }
  api: ApiCatalogoNombrado<T>
}
