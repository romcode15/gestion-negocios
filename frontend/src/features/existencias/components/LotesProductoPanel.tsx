import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiException } from '../../../api/errors'
import { usePermiso } from '../../../app/providers/SessionContext'
import { useConsultaContexto } from '../../../app/providers/useConsultaContexto'
import type { ContextoConsulta } from '../../../app/providers/useConsultaContexto'
import { ApiFeedback } from '../../../components/feedback/ApiFeedback'
import { EmptyState, Loading } from '../../../components/feedback/Feedback'
import { Button } from '../../../components/ui/Button'
import { SelectField } from '../../../components/ui/SelectField'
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

function etiquetaEstado(estado: string) {
  if (estado === 'proximo') return 'Próximo a vencer'
  if (estado === 'vencido') return 'Vencido'
  if (estado === 'sin_fecha') return 'Sin fecha'
  return 'Vigente'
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
            <Button type="button" onClick={() => onTransicionar(existencia)}>Transicionar a lotes</Button>
          )}
        </>
      )}
      {existencia.control_lotes && (
        <>
          <p role="note">Disponibilidad vendible determinada por el servidor (FEFO). Los lotes vencidos o sin fecha cuando el producto exige vencimiento no son vendibles.</p>
          {transicion === 'cargando' && <Loading>Cargando transición…</Loading>}
          {transicion && transicion !== 'cargando' && transicion !== 'error' && (
            <p role="note">Transición registrada: {transicion.cantidad} {existencia.producto.unidad} distribuidos (versión {transicion.version_anterior} → {transicion.version_posterior}).</p>
          )}
          <form onSubmit={filtrar} aria-label="Filtrar lotes">
            <TextField label="Buscar lote por código" name="search_lote" value={search} onChange={(ev) => setSearch(ev.target.value)} maxLength={150} />
            <SelectField label="Estado" name="estado_lote" value={estado} onChange={(ev) => { setEstado(ev.target.value as FiltrosLotes['estado'] | ''); setPage(1) }}>
              {ESTADOS.map((op) => <option key={op.value} value={op.value}>{op.label}</option>)}
            </SelectField>
            <SelectField label="Stock" name="con_stock" value={conStock} onChange={(ev) => { setConStock(ev.target.value as 'true' | 'false'); setPage(1) }}>
              <option value="true">Con stock</option>
              <option value="false">Incluye en cero</option>
            </SelectField>
            <Button type="submit">Aplicar</Button>
          </form>
          {pending && <Loading>Cargando lotes…</Loading>}
          {!pending && error && <ApiFeedback error={error} onRetry={reintentar} />}
          {!pending && !error && data && data.results.length === 0 && <EmptyState title="Sin lotes para este filtro" />}
          {!pending && !error && data && data.results.length > 0 && (
            <div className="table-scroll" role="region" aria-label="Lotes" tabIndex={0}>
              <table>
                <thead><tr><th>Código</th><th>Vencimiento</th><th>Estado</th><th>Saldo físico</th><th>Vendible</th></tr></thead>
                <tbody>
                  {data.results.map((lote: LoteSaldo) => (
                    <tr key={lote.id}>
                      <td>{lote.codigo}</td>
                      <td>{lote.fecha_vencimiento ?? 'Sin fecha'}</td>
                      <td>{etiquetaEstado(lote.estado)}{lote.estado === 'vencido' ? ' (no vendible)' : ''}{lote.estado === 'proximo' ? ' (alerta)' : ''}</td>
                      <td>{lote.cantidad}</td>
                      <td>{lote.vendible}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {data && (data.previous || data.next) && (
            <p>
              <Button type="button" disabled={!data.previous || pending} onClick={() => setPage((p) => Math.max(1, p - 1))}>Anterior</Button>{' '}
              <span>Página {page}</span>{' '}
              <Button type="button" disabled={!data.next || pending} onClick={() => setPage((p) => p + 1)}>Siguiente</Button>
            </p>
          )}
        </>
      )}
    </section>
  )
}
