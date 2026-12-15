import { CAPACIDADES } from '../capacidades'
import type { ConfiguracionProductos } from '../types'

// Configuración efectiva confirmada por Django (no el borrador en edición).
export function ResumenConfiguracion({ configuracion }: { configuracion: ConfiguracionProductos }) {
  const unidades = configuracion.unidades_disponibles.filter((u) => configuracion.unidades_habilitadas.includes(u.codigo))
  const habilitadas = CAPACIDADES.filter((c) => configuracion[c.codigo])
  return <section className="configuracion-resumen" aria-labelledby="configuracion-resumen-titulo">
    <h2 id="configuracion-resumen-titulo">Configuración efectiva</h2>
    <dl>
      <div><dt>Versión</dt><dd data-campo="version">{configuracion.version}</dd></div>
      <div><dt>Unidades habilitadas</dt><dd data-campo="unidades">{unidades.map((u) => u.nombre + ' (' + u.codigo + ')').join(', ')}</dd></div>
      <div><dt>Capacidades habilitadas</dt><dd data-campo="capacidades">{habilitadas.length ? habilitadas.map((c) => c.nombre).join(', ') : 'Ninguna: el formulario de producto usa solo los campos básicos.'}</dd></div>
      <div><dt>Alerta de vencimiento</dt><dd data-campo="dias">{configuracion.vencimientos ? configuracion.dias_alerta_vencimiento + ' días antes' : 'No aplica: vencimientos deshabilitados (valor guardado: ' + configuracion.dias_alerta_vencimiento + ' días).'}</dd></div>
    </dl>
  </section>
}
