import { useState } from 'react'
import { Button } from '../../../../components/ui/Button'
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
  const [presentacionId, setPresentacionId] = useState<number | ''>(() => presentaciones.find((p) => p.codigo_barras === codigoBuscado)?.id ?? '')
  const sinStock = /^0(?:\.0+)?$/.test(producto.disponible)
  const seleccion = presentaciones.find((item) => item.id === presentacionId) ?? null
  const precio = seleccion?.precio_venta ?? producto.precio_venta
  const unidad = seleccion ? `presentación (${seleccion.nombre})` : producto.unidad

  return (
    <li>
      <strong>{producto.nombre}</strong> <span>({producto.sku})</span>
      {producto.codigo_barras && <div>Código: {producto.codigo_barras}</div>}
      <div>
        Precio: {precio} · Unidad: {unidad} ·{' '}
        {producto.control_lotes
          ? (sinStock ? <strong>Sin disponibilidad vendible (0)</strong> : <>Disponible vendible: {producto.disponible} {producto.unidad}</>)
          : (sinStock ? <strong>Sin existencias (0)</strong> : <>Disponible: {producto.disponible} {producto.unidad}</>)}
      </div>
      {producto.control_lotes && <div role="note">Producto con lotes/FEFO: el backend asigna lotes y excluye vencidos.</div>}
      {presentaciones.length > 0 && (
        <label>
          Presentación{' '}
          <select aria-label={`Presentación de ${producto.nombre}`} value={presentacionId} onChange={(e) => setPresentacionId(e.target.value ? Number(e.target.value) : '')}>
            <option value="">Unidad base ({producto.unidad})</option>
            {presentaciones.map((p) => <option key={p.id} value={p.id}>{p.nombre} · x{p.factor} · {p.precio_venta}{p.codigo_barras ? ` · ${p.codigo_barras}` : ''}</option>)}
          </select>
        </label>
      )}
      {enCarrito && <div role="note">Ya está en el carrito: añadir suma cantidad a la misma línea.</div>}
      <Button type="button" disabled={busy} onClick={() => onAgregar(producto, seleccion)}
        aria-label={`Añadir ${producto.nombre}${seleccion ? ` (${seleccion.nombre})` : ''} al carrito`}>
        Añadir
      </Button>
    </li>
  )
}
