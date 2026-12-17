import { CatalogoNombradoPage } from '../../catalogos/components/CatalogoNombrado'
import type { ConfigCatalogoNombrado } from '../../catalogos/tipos'
import { actualizarMarca, crearMarca, listarMarcas } from '../api'
import type { Marca } from '../types'

const config: ConfigCatalogoNombrado<Marca> = {
  titulo: 'Marcas',
  singular: 'marca',
  permisos: { listar: 'listar_marcas', crear: 'crear_marca', editar: 'editar_marca' },
  api: {
    listar: listarMarcas,
    crear: (negocioId, entrada, opciones) => crearMarca(negocioId, entrada, opciones),
    actualizar: (negocioId, id, cambios, opciones) => actualizarMarca(negocioId, id, cambios, opciones),
  },
}

export function MarcasPage() {
  return <CatalogoNombradoPage config={config} />
}
