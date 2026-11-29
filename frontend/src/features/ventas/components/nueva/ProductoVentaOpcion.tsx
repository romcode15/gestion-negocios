import { Button } from '../../../../components/ui/Button'
import type { VentaProductoOpcion } from '../../types'

interface Props {
  producto: VentaProductoOpcion
  enCarrito: boolean
  busy: boolean
  onAgregar: (producto: VentaProductoOpcion) => void
}

export function ProductoVentaOpcion({ producto, enCarrito, busy, onAgregar }: Props) {
  const sinStock = /^0(?:\.0+)?$/.test(producto.disponible)
  return (
    <li>
      <strong>{producto.nombre}</strong> <span>({producto.sku})</span>
      <div>
        Precio: {producto.precio_venta} · Unidad: {producto.unidad} ·{' '}
        {sinStock ? <strong>Sin existencias (0)</strong> : <>Disponible: {producto.disponible} {producto.unidad}</>}
      </div>
      {enCarrito && <div role="note">Ya está en el carrito: añadir suma 1 a su cantidad.</div>}
      <Button type="button" disabled={busy} onClick={() => onAgregar(producto)}
        aria-label={`Añadir ${producto.nombre} al carrito`}>
        Añadir
      </Button>
    </li>
  )
}