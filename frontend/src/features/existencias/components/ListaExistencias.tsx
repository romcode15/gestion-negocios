import { useCallback, useState } from 'react'
import type { FormEvent } from 'react'
import type { Pagina } from '../../../api/types'
import { useConsultaContexto } from '../../../app/providers/useConsultaContexto'
import type { ContextoConsulta } from '../../../app/providers/useConsultaContexto'
import { FilterBar } from '../../../components/ui/FilterBar'
import { PaginatedTable } from '../../../components/ui/PaginatedTable'
import { SelectField } from '../../../components/ui/SelectField'
import { StatusBadge } from '../../../components/ui/StatusBadge'
import { TextField } from '../../../components/ui/TextField'
import { listarExistencias } from '../api'
import type { Existencia, FiltrosExistencias } from '../types'
import { LotesProductoPanel } from './LotesProductoPanel'
import { TransicionarLotesModal } from './TransicionarLotesModal'

type Tri = '' | 'true' | 'false'

const ETIQUETA_UNIDAD = { unidad: 'unidad', kg: 'kg', g: 'g', litro: 'litro', ml: 'ml', m: 'm', cm: 'cm', mm: 'mm', m2: 'm²', m3: 'm³' } as const

export function ListaExistencias() {
  const [page, setPage] = useState(1)
  const [busqueda, setBusqueda] = useState('')
  const [categoriaTexto, setCategoriaTexto] = useState('')
  const [estado, setEstado] = useState<Tri>('')
  const [bajo, setBajo] = useState<Tri>('')
  const [errorCategoria, setErrorCategoria] = useState<string[]>([])
  const [filtros, setFiltros] = useState<FiltrosExistencias>({})
  const [seleccionada, setSeleccionada] = useState<Existencia | null>(null)
  const [transicion, setTransicion] = useState<Existencia | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)

  const cargar = useCallback(
    ({ negocioId, signal }: ContextoConsulta): Promise<Pagina<Existencia> | null> =>
      negocioId === null ? Promise.resolve(null) : listarExistencias(negocioId, { page, signal, ...filtros }),
    [page, filtros],
  )
  const { data, error, pending, reintentar } = useConsultaContexto(cargar)

  function aplicar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const f: FiltrosExistencias = {}
    const s = busqueda.trim()
    if (s) f.search = s
    const c = categoriaTexto.trim()
    if (c) {
      if (!/^[1-9]\d*$/.test(c) || !Number.isSafeInteger(Number(c))) { setErrorCategoria(['Usa un ID entero positivo válido.']); return }
      f.categoria_id = Number(c)
    }
    setErrorCategoria([])
    if (estado) f.activo = estado === 'true'
    if (bajo) f.bajo_minimo = bajo === 'true'
    setFiltros(f)
    setPage(1)
  }

  const seleccionadaActual = seleccionada && data?.results.find((e) => e.id === seleccionada.id) ? { ...seleccionada, ...data.results.find((e) => e.id === seleccionada.id) } : seleccionada

  return (
    <>
      <FilterBar ariaLabel="Filtrar existencias" onSubmit={aplicar}>
        <TextField label="Buscar por nombre o SKU" name="search" value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)} maxLength={150} autoComplete="off" />
        <TextField label="ID de categoría" name="categoria_id" inputMode="numeric" value={categoriaTexto}
          onChange={(e) => setCategoriaTexto(e.target.value)} errors={errorCategoria} autoComplete="off" />
        <SelectField label="Estado del producto" name="activo" value={estado}
          onChange={(e) => setEstado(e.target.value as Tri)}>
          <option value="">Todos</option>
          <option value="true">Activos</option>
          <option value="false">Inactivos</option>
        </SelectField>
        <SelectField label="Stock" name="bajo_minimo" value={bajo}
          onChange={(e) => setBajo(e.target.value as Tri)}>
          <option value="">Todos</option>
          <option value="true">Bajo el mínimo</option>
          <option value="false">En o sobre el mínimo</option>
        </SelectField>
      </FilterBar>

      <PaginatedTable
        title="Existencias del negocio activo"
        loadingLabel="Cargando existencias…"
        emptyTitle="No hay existencias"
        page={page}
        pagina={data}
        pending={pending}
        error={error}
        onPage={setPage}
        onRetry={reintentar}
        rowKey={(e) => e.id}
        columns={[
          { key: 'producto', header: 'Producto', render: (e) => e.producto.nombre },
          { key: 'sku', header: 'SKU', render: (e) => e.producto.sku },
          { key: 'categoria', header: 'Categoría', render: (e) => e.producto.categoria_nombre },
          { key: 'saldo', header: 'Saldo', render: (e) => `${e.cantidad} ${ETIQUETA_UNIDAD[e.producto.unidad]}` },
          { key: 'vendible', header: 'Vendible', render: (e) => (e.control_lotes ? `${e.vendible} ${ETIQUETA_UNIDAD[e.producto.unidad]}` : '—') },
          { key: 'minimo', header: 'Mínimo', render: (e) => `${e.stock_minimo} ${ETIQUETA_UNIDAD[e.producto.unidad]}` },
          { key: 'alerta', header: 'Alerta', render: (e) => e.bajo_minimo ? <StatusBadge label="Bajo el mínimo" tone="warning" /> : <StatusBadge label="Normal" tone="neutral" /> },
          { key: 'estado', header: 'Estado', render: (e) => <StatusBadge active={e.producto.activo} /> },
          { key: 'acciones', header: 'Acciones', render: (e) => (
            <button
              type="button"
              className={`btn-icon ${seleccionada?.id === e.id ? 'btn-icon-success' : ''}`}
              onClick={() => setSeleccionada((cur) => cur?.id === e.id ? null : e)}
              aria-expanded={seleccionada?.id === e.id}
              aria-label={seleccionada?.id === e.id ? `Ocultar lotes de ${e.producto.nombre}` : `Ver lotes de ${e.producto.nombre}`}
              title={seleccionada?.id === e.id ? 'Ocultar lotes' : 'Ver lotes'}
            >
              {seleccionada?.id === e.id
                ? <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" /><line x1="2" y1="2" x2="22" y2="22" /></svg>
                : <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></svg>
              }
            </button>
          ) },
        ]}
      />

      {seleccionadaActual && (
        <LotesProductoPanel key={seleccionadaActual.id} existencia={seleccionadaActual} refreshKey={refreshKey}
          onTransicionar={(e) => setTransicion(e)} />
      )}

      {transicion && (
        <TransicionarLotesModal existencia={transicion}
          onClose={() => setTransicion(null)}
          onDone={() => { setTransicion(null); setRefreshKey((k) => k + 1); reintentar() }} />
      )}
    </>
  )
}
