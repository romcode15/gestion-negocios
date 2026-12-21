import { PageHeading } from '../../../components/ui/PageHeading'
import { VentaDraftProvider, useVentaDraft } from '../draft'
import { SelectorProductosVenta } from '../components/nueva/SelectorProductosVenta'
import { CarritoVenta } from '../components/nueva/CarritoVenta'
import { ConfirmarVenta } from '../components/nueva/ConfirmarVenta'
import '../components/nueva/nueva-venta.css'

export function NuevaVentaPage() {
  return (
    <VentaDraftProvider>
      <ContenidoNuevaVenta />
    </VentaDraftProvider>
  )
}

function ContenidoNuevaVenta() {
  const {
    draft, busy,
    agregar, cambiarCantidad, quitar, vaciar,
    cambiarObservaciones, revisarProducto,
    iniciarEnvio, terminarEnvio,
  } = useVentaDraft()

  return (
    <section>
      <PageHeading
        title="Nueva venta"
        description="Busca productos, arma el carrito y confirma la venta del negocio activo."
        eyebrow="VENTAS"
      />

      {/* Aviso local */}
      <div style={{
        display: 'flex', alignItems: 'flex-start', gap: '10px',
        padding: '10px 14px', marginBottom: '18px',
        background: 'color-mix(in srgb, var(--primary) 6%, transparent)',
        border: '1.5px solid color-mix(in srgb, var(--primary) 20%, transparent)',
        borderRadius: '9px', fontSize: '.74rem', color: 'var(--muted)',
      }}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0, marginTop: '1px' }}>
          <circle cx="12" cy="12" r="10" /><path d="M12 7v1m0 3v6" />
        </svg>
        Carrito local — no reserva existencias. El precio y el saldo se validan al confirmar.
      </div>

      {/* Layout de dos columnas */}
      <div className="nv-layout">
        {/* Columna izquierda: catálogo */}
        <SelectorProductosVenta
          onAgregar={(producto, presentacion) => agregar(producto, '1', presentacion ?? null)}
          busy={busy}
          productosEnCarrito={draft.lineas.map((l) => l.producto.id)}
        />

        {/* Columna derecha: carrito + confirmar */}
        <div className="nv-right-col">
          <CarritoVenta
            draft={draft}
            onCambiarCantidad={cambiarCantidad}
            onQuitar={quitar}
            onVaciar={vaciar}
            busy={busy}
          />
          <ConfirmarVenta
            draft={draft}
            busy={busy}
            onCambiarObservaciones={cambiarObservaciones}
            onRevisarProducto={revisarProducto}
            onIniciarEnvio={iniciarEnvio}
            onTerminarEnvio={terminarEnvio}
          />
        </div>
      </div>
    </section>
  )
}
