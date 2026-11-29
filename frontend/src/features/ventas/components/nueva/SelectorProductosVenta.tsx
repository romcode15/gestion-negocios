import { useCallback, useState } from 'react'
import type { FormEvent } from 'react'
import type { Pagina } from '../../../../api/types'
import { useConsultaContexto } from '../../../../app/providers/useConsultaContexto'
import type { ContextoConsulta } from '../../../../app/providers/useConsultaContexto'
import { ApiFeedback } from '../../../../components/feedback/ApiFeedback'
import { EmptyState, Loading } from '../../../../components/feedback/Feedback'
import { Button } from '../../../../components/ui/Button'
import { TextField } from '../../../../components/ui/TextField'
import { listarProductosVentaOpciones } from '../../api'
import type { VentaProductoOpcion } from '../../types'
import type { SelectorProductosVentaProps } from '../shared/contracts'
import { ProductoVentaOpcion } from './ProductoVentaOpcion'

export function SelectorProductosVenta({ onAgregar, busy = false }: SelectorProductosVentaProps) {
  const [page, setPage] = useState(1)
  const [texto, setTexto] = useState('')
  const [search, setSearch] = useState('')
  const [agregados, setAgregados] = useState<ReadonlySet<number>>(new Set())

  const cargar = useCallback(
    ({ negocioId, signal }: ContextoConsulta): Promise<Pagina<VentaProductoOpcion> | null> => {
      if (negocioId === null) return Promise.resolve(null)
      return listarProductosVentaOpciones(negocioId, { page, signal, ...(search ? { search } : {}) })
    },
    [page, search],
  )
  const { data, error, pending, reintentar } = useConsultaContexto(cargar)

  function buscar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    setSearch(texto.trim())
    setPage(1)
  }

  function agregar(producto: VentaProductoOpcion) {
    onAgregar(producto)
    setAgregados((previos) => new Set(previos).add(producto.id))
  }

  return (
    <section aria-label="Productos para vender">
      <h2>Productos para vender</h2>
      <form onSubmit={buscar} role="search" aria-label="Buscar productos">
        <TextField label="Buscar por nombre o SKU" name="search" value={texto}
          onChange={(e) => setTexto(e.target.value)} maxLength={150} autoComplete="off" />
        <Button type="submit">Buscar</Button>
      </form>

      {pending && <Loading>Cargando productos…</Loading>}
      {!pending && error && <ApiFeedback error={error} onRetry={reintentar} />}
      {!pending && !error && data && (data.results.length === 0
        ? <EmptyState title="No hay productos para vender con esta búsqueda" />
        : <ul>
            {data.results.map((p) => (
              <ProductoVentaOpcion key={p.id} producto={p} enCarrito={agregados.has(p.id)} busy={busy} onAgregar={agregar} />
            ))}
          </ul>)}

      {data && (data.previous !== null || data.next !== null) && (
        <p>
          <Button type="button" disabled={data.previous === null || pending} onClick={() => setPage((p) => p - 1)}>Anterior</Button>{' '}
          <span>Página {page}</span>{' '}
          <Button type="button" disabled={data.next === null || pending} onClick={() => setPage((p) => p + 1)}>Siguiente</Button>
        </p>
      )}
    </section>
  )
}