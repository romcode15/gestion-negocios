import type { DefinicionAtributo, ValorAtributoSolicitud } from '../../features/categorias/types'
import { TextField } from '../ui/TextField'
import { SelectField } from '../ui/SelectField'
import { ErrorMessage } from '../feedback/Feedback'
export function CamposAtributos({ definiciones, value, onChange, errors = {}, disabled = false, name = 'atributos' }: {
  definiciones: DefinicionAtributo[]; value: ValorAtributoSolicitud[]; onChange: (value: ValorAtributoSolicitud[]) => void
  errors?: Record<string, string[]>; disabled?: boolean; name?: string
}) {
  function cambiar(id: number, valor: string | boolean | undefined) {
    const siguientes = value.filter((v) => v.atributo_id !== id)
    if (valor !== undefined) siguientes.push({ atributo_id: id, valor })
    onChange(siguientes)
  }
  return <fieldset disabled={disabled} className="configurable-section"><legend>Atributos de la categoría</legend>
    {errors[name]?.length > 0 && <ErrorMessage>{errors[name].join(' ')}</ErrorMessage>}
    {definiciones.filter((d) => d.activo).map((d) => {
      const actual = value.find((v) => v.atributo_id === d.id)
      const indice = value.findIndex((v) => v.atributo_id === d.id)
      const fallos = errors[name + '.' + indice + '.valor'] ?? errors[name + '.' + indice + '.atributo_id'] ?? errors[name + '.' + d.id] ?? []
      const props = { label: d.etiqueta, name: name + '-' + d.id, required: d.obligatorio, errors: fallos }
      if (d.tipo === 'booleano') return <SelectField key={d.id} {...props} value={actual === undefined ? '' : String(actual.valor)}
        onChange={(e) => cambiar(d.id, e.target.value === '' ? undefined : e.target.value === 'true')}>
        <option value="">Sin especificar</option><option value="true">Sí</option><option value="false">No</option>
      </SelectField>
      if (d.tipo === 'seleccion') return <SelectField key={d.id} {...props} value={actual?.valor as string ?? ''} onChange={(e) => cambiar(d.id, e.target.value || undefined)}>
        <option value="">Selecciona una opción</option>
        {d.opciones.filter((o) => o.activo || o.codigo === actual?.valor).map((o) => <option key={o.codigo} value={o.codigo}>{o.etiqueta}{o.activo ? '' : ' (archivada)'}</option>)}
      </SelectField>
      return <TextField key={d.id} {...props} value={actual?.valor as string ?? ''} inputMode={d.tipo === 'decimal' ? 'decimal' : 'text'} maxLength={d.tipo === 'texto' ? 255 : undefined}
        onChange={(e) => cambiar(d.id, e.target.value === '' ? undefined : e.target.value)} />
    })}
  </fieldset>
}
