import { useCallback, useEffect, useState } from 'react'
import { useSesion } from '../../app/providers/SessionContext'
import { useConsultaContexto } from '../../app/providers/useConsultaContexto'
import type { ContextoConsulta } from '../../app/providers/useConsultaContexto'
import { obtenerConfiguracionProductos } from './api'
import { puedeLeerConfiguracion } from './capacidades'
import { suscribirConfiguracionActualizada } from './eventos'
import type { ConfiguracionProductos } from './types'

async function cargar({ negocioId, signal }: ContextoConsulta): Promise<ConfiguracionProductos | null> {
  if (negocioId === null) return null
  return obtenerConfiguracionProductos(negocioId, { signal })
}

// Configuración efectiva del negocio activo para pantallas y formularios.
// - Basta cualquier permiso operativo (B1, conjunto C); no exige editar.
// - Cambiar de negocio descarta respuestas y actualizaciones del anterior.
// - Una actualización confirmada del mismo negocio sustituye los datos sin
//   recargar; usar claveConfiguracion() como key para reiniciar formularios.
export function useConfiguracionProductos() {
  const { sesion, negocioId, revision } = useSesion()
  const permitido = puedeLeerConfiguracion(sesion?.negocios.find((n) => n.id === negocioId)?.permisos)
  const [refresco, setRefresco] = useState(0)
  const [publicada, setPublicada] = useState<{ revision: number; configuracion: ConfiguracionProductos } | null>(null)
  const consulta = useConsultaContexto(useCallback((contexto: ContextoConsulta) => permitido ? cargar(contexto) : Promise.resolve(null), [permitido]), refresco)

  useEffect(() => suscribirConfiguracionActualizada((configuracion) => {
    if (configuracion.negocio_id !== negocioId) return
    setPublicada((actual) => actual && actual.revision === revision && actual.configuracion.version > configuracion.version ? actual : { revision, configuracion })
  }), [negocioId, revision])

  const leida = consulta.data
  const vigente = publicada?.revision === revision && publicada.configuracion.negocio_id === negocioId ? publicada.configuracion : null
  const data = vigente && (!leida || vigente.version >= leida.version) ? vigente : leida
  return {
    permitido,
    data: data?.negocio_id === negocioId ? data : null,
    error: consulta.error,
    pending: consulta.pending && !vigente,
    reintentar: consulta.reintentar,
    // Lectura nueva desde Django (p. ej. tras un 409); descarta la publicada.
    recargar: () => { setPublicada(null); setRefresco((n) => n + 1) },
  }
}
