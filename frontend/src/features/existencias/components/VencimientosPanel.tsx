import { useCallback, useState } from 'react'
import type { FormEvent } from 'react'
import { useConsultaContexto } from '../../../app/providers/useConsultaContexto'
import type { ContextoConsulta } from '../../../app/providers/useConsultaContexto'
import { ApiFeedback } from '../../../components/feedback/ApiFeedback'
import { EmptyState, Loading } from '../../../components/feedback/Feedback'
import { Button } from '../../../components/ui/Button'
import { SelectField } from '../../../components/ui/SelectField'
import { TextField } from '../../../components/ui/TextField'
import { listarVencimientos } from '../api'
import type { LoteSaldo } from '../types'

export function VencimientosPanel() {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [searchAplicado, setSearchAplicado] = useState('')
  const [estado, setEstado] = useState<'vigente'|'proximo'|'vencido'|'sin_fecha'|''>('')
  const [conStock, setConStock] = useState<'true'|'false'>('true')

  const cargar = useCallback(({ negocioId, signal }: ContextoConsulta) => {
    if (negocioId === null) return Promise.resolve(null)
    return listarVencimientos(negocioId, { page, signal, con_stock: conStock === 'true', ...(searchAplicado ? { search: searchAplicado } : {}), ...(estado ? { estado } : {}) })
  }, [page, searchAplicado, estado, conStock])
  const { data, error, pending, reintentar } = useConsultaContexto(cargar)

  function filtrar(e: FormEvent) { e.preventDefault(); setPage(1); setSearchAplicado(search.trim()) }
  function etiqueta(estado: string) { return estado === 'proximo' ? 'Próximo a vencer' : estado === 'vencido' ? 'Vencido' : estado === 'sin_fecha' ? 'Sin fecha' : 'Vigente' }

  return (
    <section aria-label="Alertas de vencimiento">
      <h2>Alertas de vencimiento</h2>
      <p role="note">Muestra lotes próximos/vencidos según el umbral real del negocio (calculado por el servidor). El stock vencido no es vendible.</p>
      <form onSubmit={filtrar} aria-label="Filtrar vencimientos">
        <TextField label="Buscar por código/SKU/nombre" name="search_venc" value={search} onChange={(e) => setSearch(e.target.value)} maxLength={150} />
        <SelectField label="Estado" name="estado_venc" value={estado} onChange={(e) => { setEstado(e.target.value as typeof estado); setPage(1) }}>
          <option value="">Próximos y vencidos</option>
          <option value="proximo">Próximo</option>
          <option value="vencido">Vencido</option>
          <option value="vigente">Vigente</option>
          <option value="sin_fecha">Sin fecha</option>
        </SelectField>
        <SelectField label="Stock" name="stock_venc" value={conStock} onChange={(e) => { setConStock(e.target.value as 'true'|'false'); setPage(1) }}>
          <option value="true">Con stock</option>
          <option value="false">Incluye en cero</option>
        </SelectField>
        <Button type="submit">Aplicar</Button>
      </form>
      {pending && <Loading>Cargando vencimientos…</Loading>}
      {!pending && error && <ApiFeedback error={error} onRetry={reintentar} />}
      {!pending && !error && data && data.results.length === 0 && <EmptyState title="No hay lotes para este filtro" />}
      {!pending && !error && data && data.results.length > 0 && (
        <div className="table-scroll" role="region" aria-label="Vencimientos" tabIndex={0}>
          <table>
            <thead><tr><th>Producto</th><th>Lote</th><th>Vencimiento</th><th>Estado</th><th>Saldo</th><th>Vendible</th></tr></thead>
            <tbody>
              {data.results.map((l: LoteSaldo) => (
                <tr key={l.id}>
                  <td>{l.producto_id}</td>
                  <td>{l.codigo}</td>
                  <td>{l.fecha_vencimiento ?? 'Sin fecha'}</td>
                  <td>{etiqueta(l.estado)}{l.estado === 'vencido' ? ' (no vendible)' : ''}</td>
                  <td>{l.cantidad}</td>
                  <td>{l.vendible}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && (data.previous || data.next) && (
        <p><Button type="button" disabled={!data.previous || pending} onClick={() => setPage((p) => Math.max(1, p-1))}>Anterior</Button> <span>Página {page}</span> <Button type="button" disabled={!data.next || pending} onClick={() => setPage((p) => p+1)}>Siguiente</Button></p>
      )}
    </section>
  )
}
