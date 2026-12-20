import { useEffect, useMemo, useRef, useState } from 'react'
import { useSesion } from '../../../app/providers/SessionContext'
import { crearOperacionInventario } from '../../../api/operacionInventario'
import { ApiException, isAbortError } from '../../../api/errors'
import { useConfiguracionProductos } from '../../configuracion/useConfiguracionProductos'
import { ApiFeedback } from '../../../components/feedback/ApiFeedback'
import { Button } from '../../../components/ui/Button'
import { FormModal } from '../../../components/ui/FormModal'
import { SelectField } from '../../../components/ui/SelectField'
import { TextField } from '../../../components/ui/TextField'
import { aEnteroEscalado, normalizarDecimal, sumarDecimales } from '../../../lib/decimales'
import { transicionarLotes } from '../api'
import type { Existencia, LoteTransicionSolicitud, TransicionarLotesSolicitud } from '../types'

type Fila = { key: number; codigo: string; fecha_vencimiento: string; cantidad: string }
type Errores = Record<string, string[]>


export function TransicionarLotesModal({ existencia, onClose, onDone }: { existencia: Existencia; onClose: () => void; onDone: () => void }) {
  const { store } = useSesion()
  const lock = useRef(false)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  const config = useConfiguracionProductos()
  const [motivo, setMotivo] = useState('Transición de stock existente a lotes')
  const [controlVencimiento, setControlVencimiento] = useState(false)
  const [filas, setFilas] = useState<Fila[]>(/^0(?:\.0+)?$/.test(existencia.cantidad) ? [] : [{ key: 1, codigo: '', fecha_vencimiento: '', cantidad: existencia.cantidad }])
  const [next, setNext] = useState(2)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<ApiException | null>(null)
  const [errores, setErrores] = useState<Errores>({})
  const [operacion] = useState(() => crearOperacionInventario<Omit<TransicionarLotesSolicitud, 'clave_operacion'>>())
  const unidad = existencia.producto.unidad
  const opcionesCantidad = useMemo(() => ({ escala: 3, precision: 14, campo: 'cantidad', unidad } as const), [unidad])

  const total = useMemo(() => {
    try {
      const vals = filas.map((f) => f.cantidad.trim()).filter(Boolean)
      if (!vals.length) return '0.000'
      return sumarDecimales(vals.map((v) => normalizarDecimal(v, opcionesCantidad)), opcionesCantidad)
    } catch { return '—' }
  }, [filas, opcionesCantidad])

  function setFila(key: number, patch: Partial<Fila>) { setFilas((cur) => cur.map((f) => f.key === key ? { ...f, ...patch } : f)) }
  function add() { setFilas((cur) => [...cur, { key: next, codigo: '', fecha_vencimiento: '', cantidad: '' }]); setNext((n) => n + 1) }
  function remove(key: number) { setFilas((cur) => cur.filter((f) => f.key !== key)) }

  async function submit() {
    if (lock.current) return
    const local: Errores = {}
    if (!motivo.trim()) local.motivo = ['El motivo es requerido.']
    if (motivo.trim().length > 255) local.motivo = ['Máximo 255 caracteres.']
    if (filas.length === 0 && !/^0(?:\.0+)?$/.test(existencia.cantidad)) local.lotes = ['Identifica al menos un lote real para distribuir el saldo.']
    const lotes: LoteTransicionSolicitud[] = []
    const codigos = new Set<string>()
    filas.forEach((fila, idx) => {
      const pref = `lotes.${idx}`
      const codigo = fila.codigo.trim()
      if (!codigo) local[`${pref}.codigo`] = ['El código es requerido.']
      else if (codigo.length > 100) local[`${pref}.codigo`] = ['Máximo 100 caracteres.']
      else if (codigos.has(codigo.toLowerCase())) local[`${pref}.codigo`] = ['No repitas el código.']
      codigos.add(codigo.toLowerCase())
      if (controlVencimiento && !fila.fecha_vencimiento) local[`${pref}.fecha_vencimiento`] = ['La fecha es requerida cuando el control de vencimiento está activo.']
      try {
        const cant = normalizarDecimal(fila.cantidad.trim(), { ...opcionesCantidad, campo: `${pref}.cantidad` })
        if (aEnteroEscalado(cant, opcionesCantidad) <= 0n) local[`${pref}.cantidad`] = ['Debe ser mayor que cero.']
        lotes.push({ codigo, fecha_vencimiento: fila.fecha_vencimiento || null, cantidad: cant })
      } catch (err) {
        local[`${pref}.cantidad`] = [err instanceof ApiException ? err.detail : 'Cantidad inválida.']
      }
    })
    if (!local.lotes) {
      try {
        const suma = total
        if (suma !== '—' && suma !== normalizarDecimal(existencia.cantidad, opcionesCantidad)) {
          local.lotes = [`La suma (${suma}) debe coincidir exactamente con el stock actual a repartir (${existencia.cantidad} ${unidad}).`]
        }
      } catch { /* ya reportado por campo */ }
    }
    setErrores(local)
    if (Object.keys(local).length > 0) { setError(new ApiException('validation_error', 'Revisa los campos.', local, 400)); return }

    const conf = config.data
    if (!conf) { setError(new ApiException('unknown_error', 'Carga la configuración del negocio antes de transicionar.', {}, 0)); return }

    setPending(true); setError(null)
    lock.current = true
    const vigente = new AbortController()
    controller.current = vigente
    try {
      const payload = operacion.preparar({
        version_esperada: existencia.version,
        configuracion_version_esperada: conf.version,
        unidad_esperada: existencia.producto.unidad,
        motivo: motivo.trim(),
        control_vencimiento: controlVencimiento,
        lotes,
      })
      await store.enContexto(({ signal }) => transicionarLotes(existencia.negocio_id, existencia.producto.id, payload, { signal: AbortSignal.any([signal, vigente.signal]) }))
      if (!vigente.signal.aborted) onDone()
    } catch (err) {
      if (isAbortError(err)) return
      const apiErr = err instanceof ApiException ? err : new ApiException('unknown_error', 'No se pudo transicionar.', {}, 0)
      setError(apiErr)
      setErrores(apiErr.errors ?? {})
    } finally { lock.current = false; if (!vigente.signal.aborted) setPending(false) }
  }

  return (
    <FormModal open title={`Transicionar a lotes: ${existencia.producto.nombre}`} description="Distribuye el saldo actual entre lotes. No ingresa stock nuevo. La suma debe coincidir exactamente con el stock actual." pending={pending}
      actionText="Confirmar transición" pendingText="Transicionando…" submitDisabled={config.pending || !config.data || !!config.error} onClose={() => { if (!lock.current) onClose() }} onSubmit={() => void submit()}>
      <p>Stock actual a repartir: <strong>{existencia.cantidad} {unidad}</strong> (versión {existencia.version}).</p>
      {config.pending && <p role="note">Cargando configuración…</p>}
      {config.error && <ApiFeedback error={config.error} onRetry={config.recargar} />}
      <TextField label="Motivo" name="motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={255} errors={errores.motivo} />
      <SelectField label="Control de vencimiento" name="control_vencimiento" value={controlVencimiento ? 'true' : 'false'} onChange={(e) => setControlVencimiento(e.target.value === 'true')}>
        <option value="false">No exigir fecha de vencimiento</option>
        <option value="true">Exigir fecha de vencimiento por lote</option>
      </SelectField>
      <p role="note">Si activas/desactivas control de vencimiento, debe coincidir con la política que definas aquí; no se completan fechas ficticias. Los lotes vencidos no serán vendibles.</p>
      {filas.map((fila, idx) => {
        const pref = `lotes.${idx}`
        return (
          <fieldset key={fila.key}>
            <legend>Lote {idx + 1}</legend>
            <TextField label="Código" name={`${pref}.codigo`} value={fila.codigo} onChange={(e) => setFila(fila.key, { codigo: e.target.value })} maxLength={100} errors={errores[`${pref}.codigo`]} />
            <TextField label="Fecha de vencimiento" name={`${pref}.fecha_vencimiento`} type="date" value={fila.fecha_vencimiento} onChange={(e) => setFila(fila.key, { fecha_vencimiento: e.target.value })} errors={errores[`${pref}.fecha_vencimiento`]} />
            <TextField label={`Cantidad (${unidad})`} name={`${pref}.cantidad`} value={fila.cantidad} onChange={(e) => setFila(fila.key, { cantidad: e.target.value })} inputMode="decimal" errors={errores[`${pref}.cantidad`]} />
            <Button type="button" disabled={pending || filas.length <= 1} onClick={() => remove(fila.key)}>Quitar lote</Button>
          </fieldset>
        )
      })}
      <Button type="button" disabled={pending} onClick={add}>Agregar lote</Button>
      <p>Total distribuido: <strong>{total}</strong> {unidad} / esperado {existencia.cantidad} {unidad}</p>
      {errores.lotes && <p role="alert">{errores.lotes.join(' ')}</p>}
      {error && <ApiFeedback error={error} />}
      <p role="note">La clave de operación se mantiene para este envío; si hay conflicto de versión/suma/fecha, actualiza y revisa antes de reintentar.</p>
    </FormModal>
  )
}

