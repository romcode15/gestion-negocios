import { useCallback, useState } from 'react'
import type { FormEvent } from 'react'
import type { Pagina } from '../../../api/types'
import { useConsultaContexto } from '../../../app/providers/useConsultaContexto'
import type { ContextoConsulta } from '../../../app/providers/useConsultaContexto'
import { Button } from '../../../components/ui/Button'
import { SelectField } from '../../../components/ui/SelectField'
import { TextField } from '../../../components/ui/TextField'
import { ApiFeedback } from '../../../components/feedback/ApiFeedback'
import { EmptyState, Loading } from '../../../components/feedback/Feedback'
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
      <form onSubmit={aplicar} role="search" aria-label="Filtrar existencias">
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
        <Button type="submit">Filtrar</Button>
      </form>

      {pending && <Loading>Cargando existencias…</Loading>}
      {!pending && error && <ApiFeedback error={error} onRetry={reintentar} />}
      {!pending && !error && data && data.results.length === 0 && <EmptyState title="No hay existencias" />}
      {!pending && !error && data && data.results.length > 0 && (
        <div className="table-scroll" role="region" aria-label="Existencias del negocio activo" tabIndex={0}>
          <table>
            <caption className="sr-only">Existencias del negocio activo</caption>
            <thead><tr><th>Producto</th><th>SKU</th><th>Categoría</th><th>Saldo</th><th>Vendible</th><th>Mínimo</th><th>Alerta</th><th>Estado</th><th>Acciones</th></tr></thead>
            <tbody>
              {data.results.map((e) => (
                <tr key={e.id}>
                  <td>{e.producto.nombre}</td>
                  <td>{e.producto.sku}</td>
                  <td>{e.producto.categoria_nombre}</td>
                  <td>{e.cantidad} {ETIQUETA_UNIDAD[e.producto.unidad]}</td>
                  <td>{e.control_lotes ? `${e.vendible} ${ETIQUETA_UNIDAD[e.producto.unidad]}` : '—'}</td>
                  <td>{e.stock_minimo} {ETIQUETA_UNIDAD[e.producto.unidad]}</td>
                  <td>{e.bajo_minimo ? <strong>Bajo el mínimo</strong> : 'Normal'}</td>
                  <td>{e.producto.activo ? 'Activo' : 'Inactivo'}</td>
                  <td><Button type="button" onClick={() => setSeleccionada((cur) => cur?.id === e.id ? null : e)} aria-expanded={seleccionada?.id === e.id}>{seleccionada?.id === e.id ? 'Ocultar lotes' : 'Ver lotes'}</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && (data.previous !== null || data.next !== null) && (
        <p>
          <Button type="button" disabled={data.previous === null || pending} onClick={() => setPage((p) => p - 1)}>Anterior</Button>{' '}
          <span>Página {page}</span>{' '}
          <Button type="button" disabled={data.next === null || pending} onClick={() => setPage((p) => p + 1)}>Siguiente</Button>
        </p>
      )}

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
