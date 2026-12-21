import { useState } from 'react'
import type { PresentacionVentaOpcion, VentaProductoOpcion } from '../../types'

interface Props {
  producto: VentaProductoOpcion
  enCarrito: boolean
  busy: boolean
  codigoBuscado?: string
  onAgregar: (producto: VentaProductoOpcion, presentacion?: PresentacionVentaOpcion | null) => void
}

export function ProductoVentaOpcion({ producto, enCarrito, busy, onAgregar, codigoBuscado }: Props) {
  const presentaciones = producto.presentaciones ?? []
  const [presentacionId, setPresentacionId] = useState<number | ''>(() =>
    presentaciones.find((p) => p.codigo_barras === codigoBuscado)?.id ?? '',
  )
  const sinStock = /^0(?:\.0+)?$/.test(producto.disponible)
  const seleccion = presentaciones.find((item) => item.id === presentacionId) ?? null
  const precio = seleccion?.precio_venta ?? producto.precio_venta
  const unidad = seleccion ? `${seleccion.nombre}` : producto.unidad

  return (
    <li className={`nv-product-card${enCarrito ? ' in-cart' : ''}`}>
      {enCarrito && (
        <span className="nv-product-badge in-cart-badge" aria-label="Ya en carrito">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m7 12 3 3 7-7"/></svg>
          En carrito
        </span>
      )}
      {!enCarrito && sinStock && (
        <span className="nv-product-badge no-stock-badge" aria-label="Sin stock">
          Sin stock
        </span>
      )}

      <div>
        <div className="nv-product-name">{producto.nombre}</div>
        <div className="nv-product-sku">{producto.sku}</div>
      </div>

      <div className="nv-product-meta">
        <span className="nv-product-price">${precio}</span>
        <span className="nv-product-meta-item">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M20 7H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2Z" />
            <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
          </svg>
          {unidad}
        </span>
        <span className={`nv-product-stock${sinStock ? ' low' : ''}`}>
          {producto.control_lotes
            ? sinStock ? 'Sin disp.' : `${producto.disponible} disp.`
            : sinStock ? 'Sin existencias (0)' : `${producto.disponible}`}
        </span>
      </div>

      {producto.control_lotes && (
        <div className="nv-product-lotes-note">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10" /><path d="M12 7v1m0 3v6" />
          </svg>
          FEFO — el backend asigna lotes automáticamente
        </div>
      )}

      {presentaciones.length > 0 && (
        <div>
          <label style={{ fontSize: '.68rem', fontWeight: 600, color: 'var(--muted)', display: 'block', marginBottom: '4px' }}>
            Presentación
          </label>
          <select
            className="nv-product-select"
            aria-label={`Presentación de ${producto.nombre}`}
            value={presentacionId}
            style={{ width: '100%', padding: '6px 8px', fontSize: '.75rem', border: '1.5px solid var(--border)', borderRadius: '6px', background: 'var(--surface-raised)', color: 'var(--text)' }}
            onChange={(e) => setPresentacionId(e.target.value ? Number(e.target.value) : '')}
          >
            <option value="">Base — {producto.unidad}</option>
            {presentaciones.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre} · ×{p.factor} · ${p.precio_venta}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="nv-product-actions">
        <button
          type="button"
          className={`nv-add-btn${enCarrito ? ' added' : ''}`}
          disabled={busy}
          onClick={() => onAgregar(producto, seleccion)}
          aria-label={`Añadir ${producto.nombre}${seleccion ? ` (${seleccion.nombre})` : ''} al carrito`}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {enCarrito
              ? <><path d="m12 5 7 7-7 7M5 12h14" /></>
              : <><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" /><line x1="3" y1="6" x2="21" y2="6" /><path d="M12 11v6m-3-3h6" /></>
            }
          </svg>
          {enCarrito ? 'Añadir más' : 'Añadir al carrito'}
        </button>
      </div>
    </li>
  )
}
