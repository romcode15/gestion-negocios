import '../configuracion.css'
import { useState } from 'react'
import { usePermiso, useSesion } from '../../../app/providers/SessionContext'
import { ApiFeedback } from '../../../components/feedback/ApiFeedback'
import { AccessDenied, EmptyState, Loading } from '../../../components/feedback/Feedback'
import { PageHeading } from '../../../components/ui/PageHeading'
import { claveConfiguracion } from '../capacidades'
import { FormularioConfiguracion } from '../components/FormularioConfiguracion'
import { ResumenConfiguracion } from '../components/ResumenConfiguracion'
import type { ActualizarConfiguracionProductosSolicitud } from '../types'
import { useConfiguracionProductos } from '../useConfiguracionProductos'

export function ConfiguracionPage() {
  const { negocioId, sesion } = useSesion()
  const negocio = sesion?.negocios.find((n) => n.id === negocioId)
  return <section className="configuracion-page">
    <PageHeading
      title="Configuración de productos"
      eyebrow="CONFIGURACIÓN"
      description={`Unidades y capacidades del catálogo${negocio ? ' de ' + negocio.nombre : ''}. Cada negocio decide qué datos adicionales usa; no hay perfiles predefinidos por tipo de negocio.`}
    />
    {negocioId === null
      ? <EmptyState title="Sin negocio activo"><p>Selecciona un negocio para revisar su configuración.</p></EmptyState>
      // La key descarta borradores, mensajes y conflictos al cambiar de negocio.
      : <ConfiguracionNegocio key={negocioId} />}
  </section>
}

function ConfiguracionNegocio() {
  const puedeEditar = usePermiso('editar_configuracion_productos')
  const consulta = useConfiguracionProductos()
  const [pendientes, setPendientes] = useState<ActualizarConfiguracionProductosSolicitud | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)
  if (!consulta.permitido) return <AccessDenied />
  if (consulta.error) return <ApiFeedback error={consulta.error} onRetry={consulta.reintentar} />
  if (!consulta.data) return <Loading>Cargando configuración…</Loading>
  const configuracion = consulta.data
  return <>
    {mensaje && <p role="status" className="configuracion-mensaje">{mensaje}</p>}
    <ResumenConfiguracion configuracion={configuracion} />
    {/* Cada versión confirmada reinicia el borrador con los datos del servidor. */}
    <FormularioConfiguracion key={claveConfiguracion(configuracion)} configuracion={configuracion} puedeEditar={puedeEditar} pendientes={pendientes}
      onGuardada={(guardada) => { setPendientes(null); setMensaje('Configuración guardada. Versión ' + guardada.version + '.') }}
      onConflicto={(cambios) => { setMensaje(null); setPendientes(cambios); consulta.recargar() }}
      onDescartarPendientes={() => setPendientes(null)} />
  </>
}
