import { useEffect, useRef, useState } from 'react'
import { ApiException, isAbortError } from '../../../api/errors'
import { useSesion } from '../../../app/providers/SessionContext'
import { ErrorMessage } from '../../../components/feedback/Feedback'
import { ApiFeedback } from '../../../components/feedback/ApiFeedback'
import { FormModal } from '../../../components/ui/FormModal'
import { SelectField } from '../../../components/ui/SelectField'
import { TextField } from '../../../components/ui/TextField'
import { useConfiguracionProductos } from '../../configuracion/useConfiguracionProductos'
import { actualizarProducto, crearProducto } from '../api'
import type { ActualizarProductoSolicitud, Producto, Unidad } from '../types'
import { normalizarSku, validarProducto } from '../validacion'
import { CamposAvanzados } from './CamposAvanzados'
import type { CamposAvanzadosRef } from './CamposAvanzados'
import { payloadAvanzado, valoresAvanzadosIniciales } from '../avanzados'
import type { EstadoAvanzado } from '../avanzados'
import { SelectorCategoria } from './SelectorCategoria'

interface Props {
  inicial: Producto | null
  onClose: () => void
  onGuardado: (producto: Producto) => void
}

export function FormularioProducto({ inicial, onClose, onGuardado }: Props) {
  const { negocioId } = useSesion()
  const configuracion = useConfiguracionProductos()
  const capacidades = configuracion.data
  const [categoriaId, setCategoriaId] = useState<number | null>(inicial?.categoria_id ?? null)
  const [sku, setSku] = useState(inicial?.sku ?? '')
  const [nombre, setNombre] = useState(inicial?.nombre ?? '')
  const [descripcion, setDescripcion] = useState(inicial?.descripcion ?? '')
  const [unidadElegida, setUnidad] = useState<Unidad>(inicial?.unidad ?? 'unidad')
  const unidad = !inicial && capacidades && !capacidades.unidades_habilitadas.includes(unidadElegida)
    ? capacidades.unidades_disponibles.find((opcion) => capacidades.unidades_habilitadas.includes(opcion.codigo))?.codigo ?? unidadElegida
    : unidadElegida
  const [precio, setPrecio] = useState(inicial?.precio_venta ?? '')
  const [minimo, setMinimo] = useState(inicial?.stock_minimo ?? '0.000')
  const [activo, setActivo] = useState(inicial?.activo ?? true)
  const [avanzado, setAvanzado] = useState<EstadoAvanzado>(() => valoresAvanzadosIniciales(inicial))
  const [archivarAnteriores, setArchivarAnteriores] = useState(false)
  const [errores, setErrores] = useState<Record<string, string[]>>({})
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const enviando = useRef(false)
  const controller = useRef<AbortController | null>(null)
  const avanzadoRef = useRef<CamposAvanzadosRef>(null)
  const contenedor = useRef<HTMLDivElement>(null)
  const cambiaCategoria = inicial !== null && categoriaId !== inicial.categoria_id
  const mostrarArchivar = cambiaCategoria && (inicial?.atributos.length ?? 0) > 0

  useEffect(() => () => controller.current?.abort(), [])
  useEffect(() => {
    if (Object.keys(errores).length > 0) {
      contenedor.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
    }
  }, [errores])

  // Los atributos pertenecen a una categoría: al cambiarla no se arrastran los
  // valores de la anterior; si se vuelve a la original se restauran.
  function cambiarCategoria(id: number | null) {
    setCategoriaId(id)
    setAvanzado((actual) => ({
      ...actual,
      atributos: id === inicial?.categoria_id ? valoresAvanzadosIniciales(inicial).atributos : {},
    }))
  }

  async function enviar() {
    if (enviando.current || negocioId === null || configuracion.pending || configuracion.error || !capacidades) return
    setErrorGeneral(null)
    const invalidos = validarProducto({
      categoria_id: categoriaId, sku, nombre, descripcion, unidad, precio_venta: precio, stock_minimo: minimo,
    })
    const faltantes = avanzadoRef.current?.validar() ?? {}
    const todos = { ...invalidos, ...faltantes }
    if (Object.keys(todos).length > 0) { setErrores(todos); return }
    setErrores({})

    const datos = {
      categoria_id: categoriaId as number,
      sku: normalizarSku(sku),
      nombre: nombre.trim(),
      descripcion: descripcion.trim(),
      unidad,
      precio_venta: precio.trim(),
      stock_minimo: minimo.trim() || '0',
    }
    // Solo se envían los campos avanzados de capacidades activas.
    const avanzadoPayload = payloadAvanzado(avanzado, capacidades ?? null)

    let cambios: ActualizarProductoSolicitud | null = null
    if (inicial) {
      cambios = {}
      if (datos.categoria_id !== inicial.categoria_id) cambios.categoria_id = datos.categoria_id
      if (datos.sku !== inicial.sku) cambios.sku = datos.sku
      if (datos.nombre !== inicial.nombre) cambios.nombre = datos.nombre
      if (datos.descripcion !== inicial.descripcion) cambios.descripcion = datos.descripcion
      if (datos.unidad !== inicial.unidad) cambios.unidad = datos.unidad
      if (datos.precio_venta !== inicial.precio_venta) cambios.precio_venta = datos.precio_venta
      if (datos.stock_minimo !== inicial.stock_minimo) cambios.stock_minimo = datos.stock_minimo
      if (activo !== inicial.activo) cambios.activo = activo
      const registro = cambios as Record<string, unknown>
      const actual = inicial as unknown as Record<string, unknown>
      for (const [clave, valorNuevo] of Object.entries(avanzadoPayload)) {
        // El control de lotes solo se define al crear: no se edita con PATCH.
        if (clave === 'control_lotes' || clave === 'control_vencimiento') continue
        if (clave === 'atributos' || valorNuevo !== actual[clave]) registro[clave] = valorNuevo
      }
      if (mostrarArchivar && archivarAnteriores) cambios.archivar_atributos_anteriores = true
      if (Object.keys(cambios).length === 0) { onClose(); return }
    } else {
      Object.assign(datos, avanzadoPayload)
    }

    enviando.current = true
    controller.current?.abort()
    const actualSolicitud = new AbortController()
    controller.current = actualSolicitud
    setPending(true)
    try {
      const guardado = inicial && cambios
        ? await actualizarProducto(negocioId, inicial.id, cambios, { signal: actualSolicitud.signal })
        : await crearProducto(negocioId, datos, { signal: actualSolicitud.signal })
      if (actualSolicitud.signal.aborted) return
      onGuardado(guardado)
    } catch (error) {
      if (actualSolicitud.signal.aborted || isAbortError(error)) return
      if (error instanceof ApiException) {
        setErrores(error.errors ?? {})
        setErrorGeneral(error.detail)
      } else {
        setErrorGeneral('No se pudo guardar el producto.')
      }
    } finally {
      enviando.current = false
      if (!actualSolicitud.signal.aborted) setPending(false)
    }
  }

  return (
    <FormModal
      open
      title={inicial ? 'Editar producto' : 'Crear producto'}
      onClose={onClose}
      onSubmit={() => void enviar()}
      pending={pending}
      submitDisabled={configuracion.pending || !!configuracion.error || !capacidades}
      actionText={inicial ? 'Guardar cambios' : 'Crear producto'}
    >
      <div ref={contenedor}>
        {configuracion.pending && <p role="status">Cargando configuración del producto…</p>}
        {configuracion.error && <ApiFeedback error={configuracion.error} onRetry={configuracion.recargar} />}
        <TextField label="SKU" name="sku" value={sku} onChange={(e) => setSku(e.target.value)}
          errors={errores.sku ?? []} required autoComplete="off" hint="Se guarda en mayúsculas." />
        <TextField label="Nombre" name="nombre" value={nombre} onChange={(e) => setNombre(e.target.value)}
          errors={errores.nombre ?? []} required autoComplete="off" />
        <TextField label="Descripción" name="descripcion" value={descripcion}
          onChange={(e) => setDescripcion(e.target.value)} errors={errores.descripcion ?? []} autoComplete="off" />
        <SelectorCategoria value={categoriaId} nombreActual={inicial?.categoria_nombre}
          onChange={cambiarCategoria} errors={errores.categoria_id} />
        <SelectField label="Unidad" name="unidad" value={unidad} errors={errores.unidad} disabled={configuracion.pending || !capacidades}
          onChange={(e) => setUnidad(e.target.value as Unidad)}>
          {(capacidades?.unidades_disponibles ?? []).filter((u) => capacidades?.unidades_habilitadas.includes(u.codigo) || u.codigo === inicial?.unidad).map((u) => <option key={u.codigo} value={u.codigo}>{u.nombre} ({u.codigo})</option>)}
          {!capacidades && <option value={unidad}>{unidad}</option>}
        </SelectField>
        <TextField label="Precio de venta" name="precio_venta" inputMode="decimal" value={precio}
          onChange={(e) => setPrecio(e.target.value)} errors={errores.precio_venta ?? []} required
          hint="Hasta 2 decimales, con punto." autoComplete="off" />
        <TextField label="Stock mínimo" name="stock_minimo" inputMode="decimal" value={minimo}
          onChange={(e) => setMinimo(e.target.value)} errors={errores.stock_minimo ?? []}
          hint="Hasta 3 decimales; entero si la unidad es «unidad»." autoComplete="off" />
        {inicial && (
          <div className="field">
            <label>
              <input type="checkbox" name="activo" checked={activo} onChange={(e) => setActivo(e.target.checked)}
                aria-invalid={(errores.activo ?? []).length > 0} />{' '}Producto activo
            </label>
            {(errores.activo ?? []).map((m) => <p key={m} role="alert">{m}</p>)}
          </div>
        )}
        {capacidades && categoriaId !== null && (
          <CamposAvanzados
            ref={avanzadoRef}
            negocioId={negocioId ?? 0}
            categoriaId={categoriaId}
            capacidades={capacidades}
            valor={avanzado}
            errores={errores}
            mostrarArchivar={mostrarArchivar}
            bloquearLotes={inicial !== null}
            archivarAnteriores={archivarAnteriores}
            onCambiar={(parcial) => setAvanzado((actual) => ({ ...actual, ...parcial }))}
            onArchivar={setArchivarAnteriores}
          />
        )}
        {errorGeneral && <ErrorMessage>{errorGeneral}</ErrorMessage>}
      </div>
    </FormModal>
  )
}
