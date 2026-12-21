import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiException, isAbortError } from '../../../api/errors'
import { usePermiso, useSesion } from '../../../app/providers/SessionContext'
import { useConsultaContexto } from '../../../app/providers/useConsultaContexto'
import type { ContextoConsulta } from '../../../app/providers/useConsultaContexto'
import { ApiFeedback } from '../../../components/feedback/ApiFeedback'
import { EmptyState, Loading } from '../../../components/feedback/Feedback'
import { useToast } from '../../../components/feedback/ToastContext'
import { Button } from '../../../components/ui/Button'
import { FormModal } from '../../../components/ui/FormModal'
import { PageHeading } from '../../../components/ui/PageHeading'
import { obtenerPlanes, solicitarPlan } from '../api'
import type { PlanMembresia } from '../types'
import '../suscripciones.css'

export function SuscripcionesPage() {
  const { negocioId, revision } = useSesion()
  return negocioId === null ? <EmptyState title="Selecciona tu negocio" /> : <PlanesNegocio key={negocioId + ':' + revision} negocioId={negocioId} />
}

function PlanesNegocio({ negocioId }: { negocioId: number }) {
  const { store } = useSesion()
  const { notify } = useToast()
  const puedeSolicitar = usePermiso('solicitar_suscripcion')
  const consulta = useConsultaContexto(useCallback(({ signal }: ContextoConsulta) => obtenerPlanes(negocioId, { signal }), [negocioId]))
  const [seleccion, setSeleccion] = useState<PlanMembresia | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<ApiException | null>(null)
  const bloqueo = useRef(false)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  async function enviar() {
    if (bloqueo.current || !seleccion) return
    bloqueo.current = true; setPending(true); setError(null)
    const actual = new AbortController(); controller.current = actual
    try {
      await store.enContexto(({ signal }) => solicitarPlan(negocioId, seleccion.id, { signal: AbortSignal.any([actual.signal, signal]) }))
      if (actual.signal.aborted) return
      setSeleccion(null); consulta.reintentar()
      notify({ type: 'success', title: 'Solicitud registrada', message: 'Tu solicitud de plan quedó pendiente de revisión. No se realizó ningún cobro.' })
    } catch (cause) {
      if (!actual.signal.aborted && !isAbortError(cause)) setError(cause instanceof ApiException ? cause : new ApiException('network_error', 'No se pudo enviar la solicitud.'))
    } finally { bloqueo.current = false; if (!actual.signal.aborted) setPending(false) }
  }
  return <section>
    <PageHeading title="Membresías y planes" description="Elige el paquete mensual que mejor se adapte a tu negocio." />
    <p className="planes-nota">Precios propuestos en dólares estadounidenses. Solicitar un plan no realiza cobros ni activa pagos automáticos.</p>
    {consulta.pending && <Loading>Cargando planes…</Loading>}
    {!consulta.pending && consulta.error && <ApiFeedback error={consulta.error} onRetry={consulta.reintentar} />}
    {!consulta.pending && !consulta.error && consulta.data && <>
      {consulta.data.solicitud && <p role="status" className="feedback">Solicitud pendiente: <strong>{consulta.data.solicitud.plan.nombre}</strong>. Puedes solicitar otro plan para reemplazarla.</p>}
      {consulta.data.planes.length === 0 ? <EmptyState title="No hay planes disponibles" /> : <div className="planes-grid">
        {consulta.data.planes.map((plan) => <article className={'plan-card' + (plan.codigo === 'pro' ? ' plan-recomendado' : '')} key={plan.id}>
          <div className="plan-card-heading"><h2>{plan.nombre}</h2>{plan.codigo === 'pro' && <span className="plan-etiqueta">Recomendado</span>}</div>
          <p className="plan-precio"><strong>${plan.precio_mensual.replace(/\.00$/, '')}</strong><span>USD / mes</span></p>
          <p>{plan.descripcion}</p>
          <ul>{plan.beneficios.map((beneficio) => <li key={beneficio}><span aria-hidden="true">✓</span>{beneficio}</li>)}</ul>
          {puedeSolicitar && <Button variant={plan.codigo === 'pro' ? 'primary' : 'secondary'} disabled={consulta.data?.solicitud?.plan.id === plan.id} onClick={() => { setError(null); setSeleccion(plan) }}>{consulta.data?.solicitud?.plan.id === plan.id ? 'Solicitud pendiente' : 'Solicitar ' + plan.nombre}</Button>}
        </article>)}
      </div>}
    </>}
    {seleccion && <FormModal open title={'Solicitar plan ' + seleccion.nombre} pending={pending} error={error} actionText="Enviar solicitud" onClose={() => { if (!bloqueo.current) { setSeleccion(null); setError(null) } }} onSubmit={() => { void enviar() }}>
      <p>Plan <strong>{seleccion.nombre}</strong>: <strong>${seleccion.precio_mensual} {seleccion.moneda} al mes</strong>.</p>
      <p>Registraremos tu interés para su revisión. No se realizará ningún cobro.</p>
    </FormModal>}
  </section>
}
