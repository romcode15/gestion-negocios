import type { Unidad } from '../../features/productos/types'
import type { PresentacionOperacion } from '../../features/productos/presentaciones'
import { SelectField } from '../ui/SelectField'
import { TextField } from '../ui/TextField'
export type SeleccionCantidad = { modo: 'unidad'; unidad: Unidad; cantidad: string } | { modo: 'presentacion'; presentacion_id: number; cantidad: string }
export function SelectorCantidad({ unidadBase, unidades, presentaciones, value, onChange, equivalenteBase, errors = {}, disabled }: {
  unidadBase: Unidad; unidades: Unidad[]; presentaciones: PresentacionOperacion[]; value: SeleccionCantidad
  onChange: (value: SeleccionCantidad) => void; equivalenteBase?: string; errors?: Record<string, string[]>; disabled?: boolean
}) {
  return <fieldset disabled={disabled} className="configurable-section"><legend>Cantidad y unidad de operación</legend>
    <SelectField label="Unidad o presentación" value={value.modo === 'unidad' ? 'u:' + value.unidad : 'p:' + value.presentacion_id}
      errors={errors.presentacion_id ?? errors.unidad_operacion} onChange={(e) => {
        const [modo, id] = e.target.value.split(':')
        if (modo === 'p') { const presentacion = presentaciones.find((p) => p.id === Number(id)); if (presentacion) onChange({ modo: 'presentacion', presentacion_id: presentacion.id, cantidad: value.cantidad }) }
        else { const unidad = unidades.find((u) => u === id); if (unidad) onChange({ modo: 'unidad', unidad, cantidad: value.cantidad }) }
      }}>
      {unidades.map((u) => <option key={u} value={'u:' + u}>{u}{u === unidadBase ? ' (base)' : ''}</option>)}
      {presentaciones.map((p) => <option key={p.id} value={'p:' + p.id}>{p.nombre} · factor {p.factor}</option>)}
    </SelectField>
    <TextField label="Cantidad operativa" name="cantidad" required inputMode="decimal" value={value.cantidad} errors={errors.cantidad} onChange={(e) => onChange({ ...value, cantidad: e.target.value })} />
    {equivalenteBase !== undefined && <p role="status">Equivalente base: {equivalenteBase} {unidadBase}</p>}
  </fieldset>
}
