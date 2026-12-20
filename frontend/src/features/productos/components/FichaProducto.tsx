import { useEffect, useState } from 'react'
import { usePermiso, useSesion } from '../../../app/providers/SessionContext'
import { ApiException, isAbortError } from '../../../api/errors'
import { ApiFeedback } from '../../../components/feedback/ApiFeedback'
import { Modal } from '../../../components/ui/Modal'
import { useConfiguracionProductos } from '../../configuracion/useConfiguracionProductos'
import { listarPresentaciones, obtenerProducto } from '../api'
import type { Presentacion } from '../presentaciones'
import type { Producto } from '../types'
import type { ValorAtributo } from '../../categorias/atributos'
import { ArchivosFicha } from './ArchivosFicha'
import { leerTodasLasPaginas } from '../../../api/pagination'

interface Props {
  producto: Pick<Producto, 'id' | 'nombre'>
  onClose: () => void
}

const si = (valor: boolean) => (valor ? 'Sí' : 'No')

function textoAtributo(v: ValorAtributo): string {
  if (v.tipo === 'booleano') return si(v.valor)
  if (v.tipo === 'seleccion') return v.opcion_etiqueta
  return v.valor
}

export function FichaProducto({ producto, onClose }: Props) {
  const { negocioId } = useSesion()
  const puedeEditar = usePermiso('editar_producto')
  const configuracion = useConfiguracionProductos()
  const [detalle, setDetalle] = useState<Producto | null>(null)
  const [presentaciones, setPresentaciones] = useState<Presentacion[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<ApiException | null>(null)
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    if (negocioId === null) return
    const controller = new AbortController()
    Promise.all([
      obtenerProducto(negocioId, producto.id, { signal: controller.signal }),
      leerTodasLasPaginas((page) => listarPresentaciones(negocioId, producto.id, { page, signal: controller.signal }), controller.signal),
    ])
      .then(([p, pres]) => { setDetalle(p); setPresentaciones(pres) })
      .catch((e) => {
        if (isAbortError(e)) return
        setError(e instanceof ApiException ? e : new ApiException('network_error', 'No se pudo cargar la ficha.'))
      })
      .finally(() => { if (!controller.signal.aborted) setCargando(false) })
    return () => controller.abort()
  }, [negocioId, producto.id])

  const capacidades = {
    imagenes: configuracion.data?.imagenes === true,
    documentos: configuracion.data?.documentos === true,
  }

  return (
    <Modal open title={`Ficha de ${producto.nombre}`} busy={ocupado} onClose={() => { if (!ocupado) onClose() }}>
      {error && <ApiFeedback error={error} />}
      {cargando || !detalle ? (!error && <p>Cargando ficha…</p>) : (
        <>
          <section aria-label="Datos básicos">
            <h3>Datos básicos</h3>
            <dl>
              <dt>SKU</dt><dd>{detalle.sku}</dd>
              <dt>Nombre</dt><dd>{detalle.nombre}</dd>
              <dt>Categoría</dt><dd>{detalle.categoria_nombre}</dd>
              <dt>Unidad</dt><dd>{detalle.unidad}</dd>
              <dt>Precio de venta</dt><dd>{detalle.precio_venta}</dd>
              <dt>Stock mínimo</dt><dd>{detalle.stock_minimo}</dd>
              <dt>Estado</dt><dd>{detalle.activo ? 'Activo' : 'Inactivo'}</dd>
            </dl>
          </section>

          <section aria-label="Datos opcionales">
            <h3>Datos opcionales</h3>
            <dl>
              <dt>Marca</dt><dd>{detalle.marca_nombre ?? 'Sin marca'}</dd>
              <dt>Fabricante</dt><dd>{detalle.fabricante_nombre ?? 'Sin fabricante'}</dd>
              <dt>Código de barras</dt><dd>{detalle.codigo_barras ?? 'Sin código'}</dd>
            </dl>
          </section>

          <section aria-label="Control por lote">
            <h3>Control por lote</h3>
            <dl>
              <dt>Control de lotes</dt><dd>{si(detalle.control_lotes)}</dd>
              <dt>Control de vencimiento</dt><dd>{si(detalle.control_vencimiento)}</dd>
            </dl>
            <p>Se define al crear el producto.</p>
          </section>

          <section aria-label="Atributos">
            <h3>Atributos</h3>
            {detalle.atributos.length === 0 ? <p>Sin atributos.</p> : (
              <ul>{detalle.atributos.map((v) => <li key={v.atributo_id}>{v.etiqueta}: {textoAtributo(v)}</li>)}</ul>
            )}
            {detalle.atributos_archivados.length > 0 && (
              <>
                <h4>Archivados (solo lectura)</h4>
                <ul>{detalle.atributos_archivados.map((v) => <li key={v.atributo_id}>{v.etiqueta}: {textoAtributo(v)}</li>)}</ul>
              </>
            )}
          </section>

          <section aria-label="Presentaciones de la ficha">
            <h3>Presentaciones</h3>
            {presentaciones.length === 0 ? <p>Sin presentaciones.</p> : (
              <ul>{presentaciones.map((p) => (
                <li key={p.id}>{p.nombre} · factor {p.factor} · precio {p.precio_venta}{p.codigo_barras ? ` · código ${p.codigo_barras}` : ''}{p.activo ? '' : ' · inactiva'}</li>
              ))}</ul>
            )}
          </section>

          {!configuracion.pending && (
            <ArchivosFicha productoId={detalle.id} puedeEditar={puedeEditar} capacidades={capacidades} onBusyChange={setOcupado} />
          )}
        </>
      )}
    </Modal>
  )
}
