import { forwardRef, useEffect, useImperativeHandle, useMemo, useState } from 'react'
import { isAbortError } from '../../../api/errors'
import { ErrorMessage } from '../../../components/feedback/Feedback'
import { SelectField } from '../../../components/ui/SelectField'
import { TextField } from '../../../components/ui/TextField'
import { listarAtributosOpciones } from '../../categorias/api'
import type { DefinicionAtributo } from '../../categorias/atributos'
import { listarFabricantesOpciones } from '../../fabricantes/api'
import type { CapacidadesProductos } from '../../configuracion/types'
import { listarMarcasOpciones } from '../../marcas/api'
import type { EstadoAvanzado } from '../avanzados'
import { leerTodasLasPaginas } from '../../../api/pagination'

interface Opcion { id: number; nombre: string }

export interface CamposAvanzadosRef {
  // Devuelve los errores de validación local (atributos obligatorios sin valor).
  validar: () => Record<string, string[]>
}

interface Props {
  negocioId: number
  categoriaId: number | null
  capacidades: CapacidadesProductos
  valor: EstadoAvanzado
  errores: Record<string, string[]>
  mostrarArchivar: boolean
  bloquearLotes: boolean
  archivarAnteriores: boolean
  onCambiar: (parcial: Partial<EstadoAvanzado>) => void
  onArchivar: (valor: boolean) => void
}

function sinValor(valor: string | boolean | undefined): boolean {
  return valor === undefined || valor === null || valor === ''
}

export const CamposAvanzados = forwardRef<CamposAvanzadosRef, Props>(function CamposAvanzados(
  { negocioId, categoriaId, capacidades, valor, errores, mostrarArchivar, bloquearLotes, archivarAnteriores, onCambiar, onArchivar },
  ref,
) {
  const [marcas, setMarcas] = useState<Opcion[]>([])
  const [fabricantes, setFabricantes] = useState<Opcion[]>([])
  const [cargadas, setCargadas] = useState<{ categoriaId: number; items: DefinicionAtributo[] } | null>(null)
  const definiciones = useMemo(() => (cargadas !== null && cargadas.categoriaId === categoriaId ? cargadas.items : []), [cargadas, categoriaId])
  const [errorCarga, setErrorCarga] = useState<string | null>(null)

  useEffect(() => {
    if (!capacidades.marcas) return
    const controller = new AbortController()
    leerTodasLasPaginas((page) => listarMarcasOpciones(negocioId, { page, signal: controller.signal }), controller.signal)
      .then(setMarcas)
      .catch((e) => { if (!isAbortError(e)) setErrorCarga('No se pudieron cargar las marcas.') })
    return () => controller.abort()
  }, [negocioId, capacidades.marcas])

  useEffect(() => {
    if (!capacidades.fabricantes) return
    const controller = new AbortController()
    leerTodasLasPaginas((page) => listarFabricantesOpciones(negocioId, { page, signal: controller.signal }), controller.signal)
      .then(setFabricantes)
      .catch((e) => { if (!isAbortError(e)) setErrorCarga('No se pudieron cargar los fabricantes.') })
    return () => controller.abort()
  }, [negocioId, capacidades.fabricantes])

  useEffect(() => {
    if (!capacidades.atributos || categoriaId === null) return
    const controller = new AbortController()
    leerTodasLasPaginas((page) => listarAtributosOpciones(negocioId, categoriaId, { page, signal: controller.signal }), controller.signal)
      .then((items) => setCargadas({ categoriaId, items }))
      .catch((e) => { if (!isAbortError(e)) setErrorCarga('No se pudieron cargar los atributos de la categoría.') })
    return () => controller.abort()
  }, [negocioId, categoriaId, capacidades.atributos])

  useImperativeHandle(ref, () => ({
    validar() {
      const salida: Record<string, string[]> = {}
      if (!capacidades.atributos) return salida
      const faltan = definiciones.filter((d) => d.activo && d.obligatorio && sinValor(valor.atributos[d.id]))
      if (faltan.length > 0) salida.atributos = faltan.map((d) => `Falta el atributo obligatorio ${d.etiqueta}.`)
      return salida
    },
  }), [definiciones, valor.atributos, capacidades.atributos])

  const hayCampos = capacidades.marcas || capacidades.fabricantes || capacidades.codigos_barras || capacidades.lotes || capacidades.atributos
  if (!hayCampos) return null

  const cambiarAtributo = (id: number, nuevo: string | boolean) => onCambiar({ atributos: { ...valor.atributos, [id]: nuevo } })

  return (
    <section aria-label="Datos avanzados">
      <h3>Datos avanzados</h3>
      {errorCarga && <ErrorMessage>{errorCarga}</ErrorMessage>}
      {capacidades.marcas && (
        <SelectField label="Marca" name="marca_id" value={valor.marcaId} errors={errores.marca_id ?? []}
          onChange={(e) => onCambiar({ marcaId: e.target.value })}>
          <option value="">Sin marca</option>
          {marcas.map((m) => <option key={m.id} value={String(m.id)}>{m.nombre}</option>)}
        </SelectField>
      )}
      {capacidades.fabricantes && (
        <SelectField label="Fabricante o laboratorio" name="fabricante_id" value={valor.fabricanteId} errors={errores.fabricante_id ?? []}
          onChange={(e) => onCambiar({ fabricanteId: e.target.value })}>
          <option value="">Sin fabricante</option>
          {fabricantes.map((f) => <option key={f.id} value={String(f.id)}>{f.nombre}</option>)}
        </SelectField>
      )}
      {capacidades.codigos_barras && (
        <TextField label="Código de barras" name="codigo_barras" value={valor.codigoBarras} errors={errores.codigo_barras ?? []}
          hint="Conserva los ceros iniciales." autoComplete="off"
          onChange={(e) => onCambiar({ codigoBarras: e.target.value })} />
      )}
      {capacidades.lotes && (
        <div className="field">
          <label>
            <input type="checkbox" name="control_lotes" checked={valor.controlLotes} disabled={bloquearLotes}
              onChange={(e) => onCambiar({ controlLotes: e.target.checked, controlVencimiento: e.target.checked ? valor.controlVencimiento : false })} />{' '}
            Controla lotes
          </label>
          {bloquearLotes && <p className="hint">Solo se define al crear el producto.</p>}
        </div>
      )}
      {capacidades.vencimientos && valor.controlLotes && (
        <div className="field">
          <label>
            <input type="checkbox" name="control_vencimiento" checked={valor.controlVencimiento} disabled={bloquearLotes}
              onChange={(e) => onCambiar({ controlVencimiento: e.target.checked })} />{' '}
            Controla vencimiento
          </label>
        </div>
      )}
      {capacidades.atributos && definiciones.map((d) => {
        const actual = valor.atributos[d.id]
        const nombre = `atributo-${d.codigo}`
        const etiqueta = d.obligatorio ? `${d.etiqueta} *` : d.etiqueta
        if (d.tipo === 'booleano' && d.obligatorio) {
          return (
            <SelectField key={d.id} label={etiqueta} name={nombre} value={actual === true ? 'true' : actual === false ? 'false' : ''} errors={[]}
              onChange={(e) => cambiarAtributo(d.id, e.target.value === '' ? '' : e.target.value === 'true')}>
              <option value="">Sin valor</option>
              <option value="true">Sí</option>
              <option value="false">No</option>
            </SelectField>
          )
        }
        if (d.tipo === 'booleano') {
          return (
            <div className="field" key={d.id}>
              <label>
                <input type="checkbox" name={nombre} checked={actual === true}
                  onChange={(e) => cambiarAtributo(d.id, e.target.checked)} />{' '}
                {d.etiqueta}
              </label>
            </div>
          )
        }
        if (d.tipo === 'seleccion') {
          return (
            <SelectField key={d.id} label={etiqueta} name={nombre} value={typeof actual === 'string' ? actual : ''} errors={[]}
              onChange={(e) => cambiarAtributo(d.id, e.target.value)}>
              <option value="">Sin valor</option>
              {d.opciones.filter((o) => o.activo).map((o) => <option key={o.codigo} value={o.codigo}>{o.etiqueta}</option>)}
            </SelectField>
          )
        }
        return (
          <TextField key={d.id} label={etiqueta} name={nombre} value={typeof actual === 'string' ? actual : ''} errors={[]}
            inputMode={d.tipo === 'decimal' ? 'decimal' : undefined} autoComplete="off"
            onChange={(e) => cambiarAtributo(d.id, e.target.value)} />
        )
      })}
      {(errores.atributos ?? []).map((m) => <ErrorMessage key={m}>{m}</ErrorMessage>)}
      {mostrarArchivar && (
        <div className="field">
          <label>
            <input type="checkbox" name="archivar_atributos_anteriores" checked={archivarAnteriores}
              onChange={(e) => onArchivar(e.target.checked)} />{' '}
            Archivar los atributos de la categoría anterior
          </label>
        </div>
      )}
    </section>
  )
})
