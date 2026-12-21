import { useCallback, useId, useState } from 'react'
import type { FormEvent } from 'react'
import type { Pagina } from '../../../../api/types'
import { useConsultaContexto } from '../../../../app/providers/useConsultaContexto'
import type { ContextoConsulta } from '../../../../app/providers/useConsultaContexto'
import { ApiFeedback } from '../../../../components/feedback/ApiFeedback'
import { EmptyState, Loading } from '../../../../components/feedback/Feedback'
import { Button } from '../../../../components/ui/Button'
import { listarProductosVentaOpciones } from '../../api'
import type { VentaProductoOpcion } from '../../types'
import type { SelectorProductosVentaProps } from '../shared/contracts'
import { ProductoVentaOpcion } from './ProductoVentaOpcion'

export function SelectorProductosVenta({ onAgregar, busy = false, productosEnCarrito = [] }: SelectorProductosVentaProps) {
  const busquedaId = useId()
  const [page, setPage] = useState(1)
  const [texto, setTexto] = useState('')
  const [search, setSearch] = useState('')
  const enCarrito = new Set(productosEnCarrito)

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

  return (
    <section className="nv-search-card" aria-label="Productos para vender">
      <div className="nv-search-header">
        <span className="nv-search-icon">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" />
          </svg>
        </span>
        <h2>Catálogo de productos</h2>
        {data && !pending && (
          <span style={{ fontSize: '.64rem', color: 'var(--muted)', fontWeight: 600 }}>
            {data.count} disponibles
          </span>
        )}
      </div>

      <div className="nv-search-body">
        {/* Buscador */}
        <form
          onSubmit={buscar}
          role="search"
          aria-label="Buscar productos"
          style={{ display: 'flex', gap: '8px', marginBottom: '14px' }}
        >
          <div style={{ flex: 1, position: 'relative' }}>
            <label className="sr-only" htmlFor={busquedaId}>Buscar por nombre, SKU o código de barras</label>
            <svg
              width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
              style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)', pointerEvents: 'none' }}
            >
              <circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" />
            </svg>
            <input
              id={busquedaId} type="search" name="search" value={texto} maxLength={150} autoComplete="off"
              placeholder="Buscar por nombre, SKU o código…"
              onChange={(e) => setTexto(e.target.value)}
              style={{ width: '100%', padding: '9px 10px 9px 34px', fontSize: '.8rem', border: '1.5px solid var(--border)', borderRadius: '8px', background: 'var(--surface-raised)', color: 'var(--text)' }}
            />
          </div>
          <Button type="submit" variant="primary" size="sm" pending={pending} pendingLabel="Buscando…">
            Buscar
          </Button>
          {search && (
            <Button type="button" variant="secondary" size="sm" onClick={() => { setTexto(''); setSearch(''); setPage(1) }}
              aria-label="Limpiar búsqueda">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
            </Button>
          )}
        </form>

        {/* Resultados */}
        {pending && <Loading>Buscando productos…</Loading>}
        {!pending && error && <ApiFeedback error={error} onRetry={reintentar} />}
        {!pending && !error && data && (
          data.results.length === 0
            ? <EmptyState title="Sin resultados">
                Ningún producto coincide con «{search}».
              </EmptyState>
            : <ul className="nv-products-grid">
                {data.results.map((p) => (
                  <ProductoVentaOpcion
                    key={p.id + ':' + search}
                    producto={p}
                    codigoBuscado={search}
                    enCarrito={enCarrito.has(p.id)}
                    busy={busy}
                    onAgregar={onAgregar}
                  />
                ))}
              </ul>
        )}

        {/* Paginación */}
        {data && (data.previous !== null || data.next !== null) && (
          <div className="nv-pagination" style={{ marginTop: '12px' }}>
            <Button type="button" variant="secondary" size="sm" aria-label="Anterior" disabled={data.previous === null || pending} onClick={() => setPage((p) => p - 1)}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
              Anterior
            </Button>
            <span>Página {page}</span>
            <Button type="button" variant="secondary" size="sm" aria-label="Siguiente" disabled={data.next === null || pending} onClick={() => setPage((p) => p + 1)}>
              Siguiente
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
            </Button>
          </div>
        )}
      </div>
    </section>
  )
}
