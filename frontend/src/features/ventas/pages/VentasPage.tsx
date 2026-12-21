import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { usePermiso, useSesion } from '../../../app/providers/SessionContext'
import { PageHeading } from '../../../components/ui/PageHeading'
import { Button } from '../../../components/ui/Button'
import { TextField } from '../../../components/ui/TextField'
import { DetalleVentaPanel } from '../components/consulta/DetalleVentaPanel'
import { ListaVentas } from '../components/consulta/ListaVentas'
import { AnularVentaModal } from '../components/consulta/AnularVentaModal'
import type { VentaDetalle, VentaResumen } from '../types'

// Kelvin es dueño de esta página desde F7. Contratos: shared/contracts.ts.
// El detalle es panel (F8) y AnularVentaModal será el único diálogo (F9).
export function VentasPage() {
  const { negocioId, sesion, revision } = useSesion()
  const puedeListar = usePermiso('listar_ventas')
  const puedeRegistrar = usePermiso('registrar_venta')
  const puedeAnular = usePermiso('anular_venta')
  const puedeAbrirPorId = puedeRegistrar || puedeAnular

  const [seleccionadoId, setSeleccionadoId] = useState<number | null>(null)
  const [seleccionado, setSeleccionado] = useState<VentaResumen | null>(null)
  const [detalle, setDetalle] = useState<VentaDetalle | null>(null)
  const [solicitudAnulacion, setSolicitudAnulacion] = useState<VentaDetalle | null>(null)
  const [idTexto, setIdTexto] = useState('')
  const [erroresId, setErroresId] = useState<string[]>([])
  const [refreshKey, setRefreshKey] = useState(0)
  const [mensaje, setMensaje] = useState('')

  const contexto = revision + ':' + negocioId + ':' + (sesion?.usuario.id ?? '')
  const contextoAnterior = useRef(contexto)
  useEffect(() => {
    if (contextoAnterior.current === contexto) return
    contextoAnterior.current = contexto
    setSeleccionadoId(null)
    setSeleccionado(null)
    setDetalle(null)
    setSolicitudAnulacion(null)
    setIdTexto('')
    setErroresId([])
    setRefreshKey(0)
    setMensaje('')
  }, [contexto])

  function abrirPorId(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const valor = idTexto.trim()
    if (!/^[1-9]\d*$/.test(valor) || !Number.isSafeInteger(Number(valor))) {
      setErroresId(['Usa un ID entero positivo y seguro.'])
      return
    }
    setErroresId([])
    setSeleccionado(null)
    setDetalle(null)
    setSolicitudAnulacion(null)
    setSeleccionadoId(Number(valor))
  }

  function alSeleccionar(venta: VentaResumen) {
    setErroresId([])
    setIdTexto('')
    setDetalle(null)
    setSolicitudAnulacion(null)
    setSeleccionadoId(venta.id)
    setSeleccionado(venta)
  }

  function cerrarDetalle() {
    setSeleccionadoId(null)
    setSeleccionado(null)
    setDetalle(null)
    setSolicitudAnulacion(null)
    setIdTexto('')
    setErroresId([])
  }

  return <section>
    <PageHeading title="Ventas" description="Consulta, detalle y anulación de ventas del negocio activo." />
    {mensaje && <p role="status">{mensaje}</p>}
    {!puedeListar && <p role="note">{puedeAbrirPorId
      ? 'No tienes permiso para listar ventas. Puedes abrir una venta por su ID conocido.'
      : 'No tienes permiso para listar ventas.'}</p>}
    {puedeListar && negocioId !== null && <ListaVentas
      seleccionadoId={seleccionadoId}
      refreshKey={refreshKey}
      onSeleccionar={alSeleccionar}
    />}
    {puedeAbrirPorId && <form className="inline-id-form" onSubmit={abrirPorId} aria-label="Abrir venta por ID">
      <h2>Abrir una venta por ID conocido</h2>
      <TextField id="venta-id-conocida" name="venta_id" label="ID de venta" inputMode="numeric"
        value={idTexto} autoComplete="off" errors={erroresId}
        onChange={(evento) => { setIdTexto(evento.target.value); setErroresId([]) }} />
      <div className="filtros-acciones"><Button type="submit" variant="primary" size="sm">Abrir detalle</Button></div>
    </form>}
    {seleccionadoId !== null && <output aria-live="polite">
      {detalle
        ? 'Venta #' + detalle.id + ' cargada (' + detalle.estado + ') para ver el detalle.'
        : seleccionado
          ? 'Venta #' + seleccionado.id + ' seleccionada para ver el detalle.'
          : 'Venta #' + seleccionadoId + ' solicitada para ver el detalle.'}
    </output>}
    {seleccionadoId !== null && <DetalleVentaPanel
      key={seleccionadoId}
      ventaId={seleccionadoId}
      refreshKey={refreshKey}
      onCargada={setDetalle}
      onSolicitarAnulacion={setSolicitudAnulacion}
      onCerrar={cerrarDetalle}
    />}
    {solicitudAnulacion && puedeAnular && <AnularVentaModal key={contexto + ':' + solicitudAnulacion.id}
      venta={solicitudAnulacion} onClose={() => setSolicitudAnulacion(null)}
      onAnulada={(venta) => {
        setDetalle(venta); setSolicitudAnulacion(null)
        setMensaje(`Venta #${venta.id}: ${venta.estado}. Motivo: ${venta.anulacion?.motivo ?? ''}`)
        setRefreshKey((valor) => valor + 1)
      }}
      onActualizada={(venta) => {
        setDetalle(venta); setSolicitudAnulacion(null)
        setMensaje(`Estado consultado de venta #${venta.id}: ${venta.estado}.`)
        setRefreshKey((valor) => valor + 1)
      }} />}
  </section>
}
