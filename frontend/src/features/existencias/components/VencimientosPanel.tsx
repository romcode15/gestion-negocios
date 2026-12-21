import { useCallback, useState } from 'react'
import type { FormEvent } from 'react'
import { useConsultaContexto } from '../../../app/providers/useConsultaContexto'
import type { ContextoConsulta } from '../../../app/providers/useConsultaContexto'
import { FilterBar } from '../../../components/ui/FilterBar'
import { PaginatedTable } from '../../../components/ui/PaginatedTable'
import { SelectField } from '../../../components/ui/SelectField'
import { StatusBadge } from '../../../components/ui/StatusBadge'
import type { StatusTone } from '../../../components/ui/StatusBadge'
import { TextField } from '../../../components/ui/TextField'
import { listarVencimientos } from '../api'
import type { LoteSaldo } from '../types'

function estadoInfo(estado: string): { label: string; tone: StatusTone } {
  if (estado === 'proximo') return { label: 'Próximo a vencer', tone: 'warning' }
  if (estado === 'vencido') return { label: 'Vencido (no vendible)', tone: 'danger' }
  if (estado === 'sin_fecha') return { label: 'Sin fecha', tone: 'neutral' }
  return { label: 'Vigente', tone: 'success' }
}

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

  return (
    <section aria-label="Alertas de vencimiento">
      <h2>Alertas de vencimiento</h2>
      <p role="note">Muestra lotes próximos/vencidos según el umbral real del negocio (calculado por el servidor). El stock vencido no es vendible.</p>
      <FilterBar ariaLabel="Filtrar vencimientos" onSubmit={filtrar} submitLabel="Aplicar">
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
      </FilterBar>
      <PaginatedTable
        title="Vencimientos"
        loadingLabel="Cargando vencimientos…"
        emptyTitle="No hay lotes para este filtro"
        page={page}
        pagina={data}
        pending={pending}
        error={error}
        onPage={setPage}
        onRetry={reintentar}
        rowKey={(l: LoteSaldo) => l.id}
        columns={[
          { key: 'producto', header: 'Producto', render: (l: LoteSaldo) => l.producto_id },
          { key: 'lote', header: 'Lote', render: (l: LoteSaldo) => l.codigo },
          { key: 'vencimiento', header: 'Vencimiento', render: (l: LoteSaldo) => l.fecha_vencimiento ?? 'Sin fecha' },
          { key: 'estado', header: 'Estado', render: (l: LoteSaldo) => { const info = estadoInfo(l.estado); return <StatusBadge label={info.label} tone={info.tone} /> } },
          { key: 'cantidad', header: 'Saldo', render: (l: LoteSaldo) => l.cantidad },
          { key: 'vendible', header: 'Vendible', render: (l: LoteSaldo) => l.vendible },
        ]}
      />
    </section>
  )
}
