import type { LoteSaldo, LoteEntradaSolicitud } from '../../features/existencias/lotes'
import type { Unidad } from '../../features/productos/types'
import { useSesion } from '../../app/providers/SessionContext'
import { TextField } from '../ui/TextField'
import { SelectField } from '../ui/SelectField'
import { Button } from '../ui/Button'
import { ErrorMessage } from '../feedback/Feedback'
import { aEnteroEscalado, formatearDecimal } from '../../lib/decimales'

export type FilaLote = LoteEntradaSolicitud
export function DistribucionLotes({ productoId, lotes, value, onChange, unidad, modo = 'cantidad', permitirNuevos = true, requiereFecha = false, errors = {}, name = 'lotes', disabled }: {
  productoId: number; lotes: LoteSaldo[]; value: FilaLote[]; onChange: (value: FilaLote[]) => void; unidad: Unidad
  modo?: 'cantidad' | 'stock_objetivo'; permitirNuevos?: boolean; requiereFecha?: boolean; errors?: Record<string, string[]>; name?: string; disabled?: boolean
}) {
  const { negocioId } = useSesion()
  const opciones = lotes.filter((l) => l.negocio_id === negocioId && l.producto_id === productoId)
  function editar(index: number, next: FilaLote) { onChange(value.map((fila, i) => i === index ? next : fila)) }
  let suma: string | null = null
  try { suma = formatearDecimal(value.reduce((total, fila) => total + aEnteroEscalado(fila.cantidad, { escala: 3, precision: 14, unidad }), 0n)) } catch { /* Campos incompletos: no presentar una suma engañosa. */ }
  return <fieldset className="configurable-section" disabled={disabled}><legend>{modo === 'stock_objetivo' ? 'Objetivos por lote' : 'Distribución por lote'} · unidad base {unidad}</legend>
    {errors[name]?.length > 0 && <ErrorMessage>{errors[name].join(' ')}</ErrorMessage>}
    {value.map((fila, i) => <fieldset key={i}><legend>Lote {i + 1}</legend>
      <SelectField label={'Identificación del lote ' + (i + 1)} value={fila.lote_id !== undefined ? String(fila.lote_id) : ''} errors={errors[name + '.' + i + '.lote_id']}
        onChange={(e) => {
          if (!e.target.value && permitirNuevos) editar(i, { codigo: '', fecha_vencimiento: null, cantidad: fila.cantidad })
          else { const id = Number(e.target.value); if (opciones.some((o) => o.id === id)) editar(i, { lote_id: id, cantidad: fila.cantidad }) }
        }}>
        {permitirNuevos && <option value="">Identificar nuevo lote</option>}
        {!permitirNuevos && <option value="" disabled>Selecciona un lote</option>}
        {opciones.map((l) => <option key={l.id} value={l.id} disabled={value.some((v, j) => j !== i && 'lote_id' in v && v.lote_id === l.id)}>{l.codigo} · {l.fecha_vencimiento ?? 'sin fecha'} · {l.estado}</option>)}
      </SelectField>
      {fila.lote_id === undefined && <>
        <TextField label={'Código del lote ' + (i + 1)} value={fila.codigo} maxLength={100} required errors={errors[name + '.' + i + '.codigo']} onChange={(e) => editar(i, { ...fila, codigo: e.target.value })} />
        <TextField label={'Vencimiento del lote ' + (i + 1)} type="date" value={fila.fecha_vencimiento ?? ''} required={requiereFecha} errors={errors[name + '.' + i + '.fecha_vencimiento']} onChange={(e) => editar(i, { ...fila, fecha_vencimiento: e.target.value || null })} />
      </>}
      <TextField required label={(modo === 'stock_objetivo' ? 'Stock objetivo base del lote ' : 'Cantidad base del lote ') + (i + 1)} inputMode="decimal" value={fila.cantidad} errors={errors[name + '.' + i + '.' + modo]} onChange={(e) => editar(i, { ...fila, cantidad: e.target.value })} />
      <Button aria-label={'Quitar lote ' + (i + 1)} onClick={() => onChange(value.filter((_, j) => j !== i))}>Quitar</Button>
    </fieldset>)}
    <Button disabled={value.length >= 100 || (!permitirNuevos && !opciones.some((o) => !value.some((v) => 'lote_id' in v && v.lote_id === o.id)))} onClick={() => {
      const existente = opciones.find((o) => !value.some((v) => 'lote_id' in v && v.lote_id === o.id))
      if (permitirNuevos) onChange([...value, { codigo: '', fecha_vencimiento: null, cantidad: '' }])
      else if (existente) onChange([...value, { lote_id: existente.id, cantidad: '' }])
    }}>Añadir lote</Button>
    {suma !== null && <p role="status">{modo === 'stock_objetivo' ? 'Suma de objetivos editados' : 'Suma asignada'}: {suma} {unidad}</p>}
    <p>Django valida asignaciones y saldos. No se asignan lotes automáticamente.</p>
  </fieldset>
}
