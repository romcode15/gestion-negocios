import { usePermiso, useSesion } from '../../../app/providers/SessionContext'
import { AccessDenied, EmptyState } from '../../../components/feedback/Feedback'
import { PageHeading } from '../../../components/ui/PageHeading'
import { ListaExistencias } from '../components/ListaExistencias'
import { VencimientosPanel } from '../components/VencimientosPanel'

export function ExistenciasPage() {
  const { negocioId } = useSesion()
  return (
    <section>
      <PageHeading title="Existencias" description="Consulta saldos físicos, stock vendible, lotes y alertas de vencimiento." eyebrow="INVENTARIO" />
      {negocioId === null
        ? <EmptyState title="Sin negocio activo">Selecciona un negocio para ver sus existencias.</EmptyState>
        : <ExistenciasNegocio key={negocioId} />}
    </section>
  )
}

function ExistenciasNegocio() {
  const puedeConsultar = usePermiso('consultar_existencias')
  if (!puedeConsultar) return <AccessDenied />
  return <>
    <ListaExistencias />
    <VencimientosPanel />
  </>
}
