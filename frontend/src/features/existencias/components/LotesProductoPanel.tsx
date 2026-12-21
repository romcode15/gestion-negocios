import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiException } from '../../../api/errors'
import { usePermiso } from '../../../app/providers/SessionContext'
import { useConsultaContexto } from '../../../app/providers/useConsultaContexto'
import type { ContextoConsulta } from '../../../app/providers/useConsultaContexto'
import { Loading } from '../../../components/feedback/Feedback'
import { Button } from '../../../components/ui/Button'
import { FilterBar } from '../../../components/ui/FilterBar'
import { PaginatedTable } from '../../../components/ui/PaginatedTable'
import { SelectField } from '../../../components/ui/SelectField'
import { StatusBadge } from '../../../components/ui/StatusBadge'
import type { StatusTone } from '../../../components/ui/StatusBadge'
import { TextField } from '../../../components/ui/TextField'
import { listarLotes, obtenerTransicionLotes } from '../api'
import type { Existencia, FiltrosLotes, LoteSaldo, TransicionLotes } from '../types'

type Props = { existencia: Existencia; refreshKey: number; onTransicionar: (e: Existencia) => void }

const ESTADOS = [
  { value: '', label: 'Todos' },
  { value: 'vigente', label: 'Vigente' },
  { value: 'proximo', label: 'Próximo a vencer' },
  { value: 'vencido', label: 'Vencido' },
  { value: 'sin_fecha', label: 'Sin fecha' },
] as const

function estadoInfo(estado: string): { label: string; tone: StatusTone } {
  if (estado === 'proximo') return { label: 'Próximo a vencer (alerta)', tone: 'warning' }
  if (estado === 'vencido') return { label: 'Vencido (no vendible)', tone: 'danger' }
  if (estado === 'sin_fecha') return { label: 'Sin fecha', tone: 'neutral' }
  return { label: 'Vigente', tone: 'success' }
}

export function LotesProductoPanel({ existencia, refreshKey, onTransicionar }: Props) {
  const puedeTransicionar = usePermiso('transicionar_lotes')
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [searchAplicado, setSearchAplicado] = useState('')
  const [estado, setEstado] = useState<FiltrosLotes['estado'] | ''>('')
  const [conStock, setConStock] = useState<'true' | 'false'>('true')
  const [transicion, setTransicion] = useState<TransicionLotes | null | 'cargando' | 'error'>(existencia.control_lotes ? 'cargando' : null)

  useEffect(() => {
    let vivo = true
    if (!existencia.control_lotes) return () => { vivo = false }
    obtenerTransicionLotes(existencia.negocio_id, existencia.producto.id)
      .then((res) => { if (vivo) setTransicion(res) })
      .catch((err) => {
        if (!vivo) return
        if (err instanceof ApiException && err.status === 404) setTransicion(null)
        else setTransicion('error')
      })
    return () => { vivo = false }
  }, [existencia.negocio_id, existencia.producto.id, existencia.control_lotes, refreshKey])

  const cargar = useCallback(
    ({ negocioId, signal }: ContextoConsulta) => {
      if (negocioId === null || !existencia.control_lotes) return Promise.resolve(null)
      const filtros: FiltrosLotes = { con_stock: conStock === 'true' }
      if (searchAplicado) filtros.search = searchAplicado
      if (estado) filtros.estado = estado
      return listarLotes(negocioId, existencia.producto.id, { page, signal, ...filtros })
    },
    [existencia.control_lotes, existencia.producto.id, page, searchAplicado, estado, conStock],
  )
  const { data, error, pending, reintentar } = useConsultaContexto(cargar)

  function filtrar(e: FormEvent) {
    e.preventDefault()
    setPage(1)
    setSearchAplicado(search.trim())
  }

  return (
    <section aria-label={`Lotes de ${existencia.producto.nombre}`}>
      <h3>Lotes y vencimientos</h3>
      <p>
        Stock físico: <strong>{existencia.cantidad}</strong> {existencia.producto.unidad} ·{' '}
        Vendible: <strong>{existencia.vendible}</strong> · No vendible (vencido/no vendible): <strong>{existencia.no_vendible}</strong>
      </p>
      {!existencia.control_lotes && (
        <>
          <p role="note">Este producto aún no controla lotes. La transición distribuye el saldo actual en lotes sin ingresar stock nuevo.</p>
          {puedeTransicionar && (
            <Button type="button" variant="primary" size="sm" onClick={() => onTransicionar(existencia)}>Transicionar a lotes</Button>
          )}
        </>
      )}
      {existencia.control_lotes && (
        <>
          <p role="note">Disponibilidad vendible determinada por el servidor (FEFO). Los lotes vencidos o sin fecha cuando el producto exige vencimiento no son vendibles.</p>
          {transicion === 'cargando' && <Loading>Cargando transición…</Loading>}
          {transicion && transicion !== 'cargando' && transicion !== 'error' && (
            <p role="note">
              Transición registrada: {transicion.cantidad} {existencia.producto.unidad} distribuidos (versión {transicion.version_anterior}
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: 'inline', margin: '0 3px', verticalAlign: 'middle' }}><path d="M5 12h14M12 5l7 7-7 7"/></svg>
              {transicion.version_posterior}).
            </p>
          )}
          <FilterBar ariaLabel="Filtrar lotes" onSubmit={filtrar} submitLabel="Aplicar">
            <TextField label="Buscar lote por código" name="search_lote" value={search} onChange={(ev) => setSearch(ev.target.value)} maxLength={150} />
            <SelectField label="Estado" name="estado_lote" value={estado} onChange={(ev) => { setEstado(ev.target.value as FiltrosLotes['estado'] | ''); setPage(1) }}>
              {ESTADOS.map((op) => <option key={op.value} value={op.value}>{op.label}</option>)}
            </SelectField>
            <SelectField label="Stock" name="con_stock" value={conStock} onChange={(ev) => { setConStock(ev.target.value as 'true' | 'false'); setPage(1) }}>
              <option value="true">Con stock</option>
              <option value="false">Incluye en cero</option>
            </SelectField>
          </FilterBar>
          <PaginatedTable
            title="Lotes"
            loadingLabel="Cargando lotes…"
            emptyTitle="Sin lotes para este filtro"
            page={page}
            pagina={data}
            pending={pending}
            error={error}
            onPage={setPage}
            onRetry={reintentar}
            rowKey={(lote: LoteSaldo) => lote.id}
            columns={[
              { key: 'codigo', header: 'Código', render: (lote: LoteSaldo) => lote.codigo },
              { key: 'vencimiento', header: 'Vencimiento', render: (lote: LoteSaldo) => lote.fecha_vencimiento ?? 'Sin fecha' },
              { key: 'estado', header: 'Estado', render: (lote: LoteSaldo) => { const info = estadoInfo(lote.estado); return <StatusBadge label={info.label} tone={info.tone} /> } },
              { key: 'cantidad', header: 'Saldo físico', render: (lote: LoteSaldo) => lote.cantidad },
              { key: 'vendible', header: 'Vendible', render: (lote: LoteSaldo) => lote.vendible },
            ]}
          />
        </>
      )}
    </section>
  )
}
