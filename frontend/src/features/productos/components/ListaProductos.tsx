import { useCallback, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiException } from '../../../api/errors'
import type { Pagina } from '../../../api/types'
import { useConsultaContexto } from '../../../app/providers/useConsultaContexto'
import type { ContextoConsulta } from '../../../app/providers/useConsultaContexto'
import { FilterBar } from '../../../components/ui/FilterBar'
import { PaginatedTable } from '../../../components/ui/PaginatedTable'
import { SelectField } from '../../../components/ui/SelectField'
import { StatusBadge } from '../../../components/ui/StatusBadge'
import { TextField } from '../../../components/ui/TextField'
import { listarProductos } from '../api'
import type { FiltrosProductos, Producto } from '../types'

type EstadoFiltro = '' | 'true' | 'false'

interface Props {
  onEditar: ((producto: Producto) => void) | null
  onPresentaciones?: ((producto: Producto) => void) | null
  onFicha?: ((producto: Producto) => void) | null
  refresco?: number
}

export function ListaProductos({ onEditar, onPresentaciones = null, onFicha = null, refresco = 0 }: Props) {
  const [page, setPage] = useState(1)
  const [busqueda, setBusqueda] = useState('')
  const [categoriaTexto, setCategoriaTexto] = useState('')
  const [marcaTexto, setMarcaTexto] = useState('')
  const [fabricanteTexto, setFabricanteTexto] = useState('')
  const [codigoBarras, setCodigoBarras] = useState('')
  const [errorIds, setErrorIds] = useState<{ marca_id?: string[]; fabricante_id?: string[] }>({})
  const [estado, setEstado] = useState<EstadoFiltro>('')
  const [errorCategoria, setErrorCategoria] = useState<string[]>([])
  const [filtros, setFiltros] = useState<FiltrosProductos>({})

  const cargar = useCallback(
    async ({ negocioId, signal }: ContextoConsulta): Promise<Pagina<Producto> | null> => {
      if (negocioId === null) return null
      try {
        return await listarProductos(negocioId, { page, signal, ...filtros })
      } catch (error) {
        // Una edición puede sacar del filtro la última fila de esta página.
        if (!signal.aborted && error instanceof ApiException && error.status === 404 && page > 1) setPage(1)
        throw error
      }
    },
    [page, filtros],
  )
  const { data, error, pending, reintentar } = useConsultaContexto(cargar, refresco)

  function aplicar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const f: FiltrosProductos = {}
    const s = busqueda.trim()
    if (s) f.search = s
    const c = categoriaTexto.trim()
    const marca = marcaTexto.trim(), fabricante = fabricanteTexto.trim()
    const enteroPositivo = (t: string) => /^[1-9]\d*$/.test(t)
    const errores = {
      categoria: c !== '' && !enteroPositivo(c),
      marca: marca !== '' && !enteroPositivo(marca),
      fabricante: fabricante !== '' && !enteroPositivo(fabricante),
    }
    if (errores.categoria || errores.marca || errores.fabricante) {
      setErrorCategoria(errores.categoria ? ['Usa un ID entero positivo.'] : [])
      setErrorIds({ marca_id: errores.marca ? ['Usa un ID entero positivo.'] : undefined, fabricante_id: errores.fabricante ? ['Usa un ID entero positivo.'] : undefined })
      return
    }
    if (c) f.categoria_id = Number(c)
    if (marca) f.marca_id = Number(marca)
    if (fabricante) f.fabricante_id = Number(fabricante)
    const barras = codigoBarras.trim()
    if (barras) f.codigo_barras = barras
    setErrorCategoria([])
    setErrorIds({})
    if (estado) f.activo = estado === 'true'
    setFiltros(f)
    setPage(1)
  }

  return (
    <>
      <FilterBar ariaLabel="Filtrar productos" onSubmit={aplicar}>
        <TextField label="Buscar por nombre o SKU" name="search" value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)} maxLength={150} autoComplete="off" />
        <TextField label="ID de categoría" name="categoria_id" inputMode="numeric" value={categoriaTexto}
          onChange={(e) => setCategoriaTexto(e.target.value)} errors={errorCategoria} autoComplete="off" />
        <TextField label="ID de marca" name="marca_id" inputMode="numeric" value={marcaTexto}
          onChange={(e) => setMarcaTexto(e.target.value)} errors={errorIds.marca_id} autoComplete="off" />
        <TextField label="ID de fabricante" name="fabricante_id" inputMode="numeric" value={fabricanteTexto}
          onChange={(e) => setFabricanteTexto(e.target.value)} errors={errorIds.fabricante_id} autoComplete="off" />
        <TextField label="Código de barras" name="codigo_barras" value={codigoBarras}
          onChange={(e) => setCodigoBarras(e.target.value)} maxLength={64} autoComplete="off" />
        <SelectField label="Estado" name="activo" value={estado} onChange={(e) => setEstado(e.target.value as EstadoFiltro)}>
          <option value="">Todos</option>
          <option value="true">Activos</option>
          <option value="false">Inactivos</option>
        </SelectField>
      </FilterBar>

      <PaginatedTable
        title="Productos del negocio activo"
        loadingLabel="Cargando productos…"
        emptyTitle="No hay productos"
        page={page}
        pagina={data}
        pending={pending}
        error={error}
        onPage={setPage}
        onRetry={reintentar}
        rowKey={(p) => p.id}
        columns={[
          { key: 'sku', header: 'SKU', render: (p) => p.sku },
          { key: 'nombre', header: 'Nombre', render: (p) => p.nombre },
          { key: 'categoria', header: 'Categoría', render: (p) => p.categoria_nombre },
          { key: 'unidad', header: 'Unidad', render: (p) => p.unidad },
          { key: 'precio', header: 'Precio', render: (p) => p.precio_venta },
          { key: 'minimo', header: 'Mínimo', render: (p) => p.stock_minimo },
          { key: 'estado', header: 'Estado', render: (p) => <StatusBadge active={p.activo} /> },
          ...(onEditar || onPresentaciones || onFicha
            ? [{
                key: 'acciones',
                header: 'Acciones',
                render: (p: Producto) => (
                  <div className="table-actions">
                    {onFicha && (
                      <button type="button" className="btn-icon" onClick={() => onFicha(p)} aria-label={`Ver ficha de ${p.nombre}`} title="Ver ficha">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                          <circle cx="12" cy="12" r="3" />
                        </svg>
                      </button>
                    )}
                    {onEditar && (
                      <button type="button" className="btn-icon" onClick={() => onEditar(p)} aria-label={`Editar ${p.nombre}`} title="Editar">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5Z" />
                        </svg>
                      </button>
                    )}
                    {onPresentaciones && (
                      <button type="button" className="btn-icon" onClick={() => onPresentaciones(p)} aria-label={`Presentaciones de ${p.nombre}`} title="Presentaciones">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <rect x="2" y="7" width="20" height="14" rx="2" />
                          <path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" />
                          <line x1="12" y1="12" x2="12" y2="17" />
                          <line x1="9.5" y1="14.5" x2="14.5" y2="14.5" />
                        </svg>
                      </button>
                    )}
                  </div>
                ),
              }]
            : []),
        ]}
      />
    </>
  )
}
