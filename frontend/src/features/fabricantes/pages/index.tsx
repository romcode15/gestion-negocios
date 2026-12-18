import { CatalogoNombradoPage } from '../../catalogos/components/CatalogoNombrado'
import type { ConfigCatalogoNombrado } from '../../catalogos/tipos'
import { actualizarFabricante, crearFabricante, listarFabricantes } from '../api'
import type { Fabricante } from '../types'

const config: ConfigCatalogoNombrado<Fabricante> = {
  titulo: 'Fabricantes y laboratorios',
  singular: 'fabricante',
  permisos: { listar: 'listar_fabricantes', crear: 'crear_fabricante', editar: 'editar_fabricante' },
  api: {
    listar: listarFabricantes,
    crear: (negocioId, entrada, opciones) => crearFabricante(negocioId, entrada, opciones),
    actualizar: (negocioId, id, cambios, opciones) => actualizarFabricante(negocioId, id, cambios, opciones),
  },
}

export function FabricantesPage() {
  return <CatalogoNombradoPage config={config} />
}
