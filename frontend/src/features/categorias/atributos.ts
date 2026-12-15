export type TipoAtributo = 'texto' | 'decimal' | 'booleano' | 'seleccion'
export interface OpcionAtributo { codigo: string; etiqueta: string; activo: boolean }
export interface DefinicionAtributo { id: number; negocio_id: number; categoria_id: number; codigo: string; etiqueta: string; tipo: TipoAtributo; obligatorio: boolean; activo: boolean; opciones: OpcionAtributo[] }
export interface CrearAtributoSolicitud { codigo: string; etiqueta: string; tipo: TipoAtributo; obligatorio?: boolean; opciones?: OpcionAtributo[] }
export interface ActualizarAtributoSolicitud extends Partial<CrearAtributoSolicitud> { activo?: boolean }
export interface FiltrosAtributos { search?: string; activo?: boolean; tipo?: TipoAtributo; obligatorio?: boolean }
export type ValorAtributo = { atributo_id: number; codigo: string; etiqueta: string; opcion_etiqueta: string } & (
  { tipo: 'booleano'; valor: boolean } | { tipo: 'texto' | 'decimal' | 'seleccion'; valor: string }
)
// El discriminante pertenece a la definición/respuesta; el cuerpo solo incluye ID y valor.
export interface ValorAtributoSolicitud { atributo_id: number; valor: string | boolean }
