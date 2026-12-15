import type { ReactNode } from 'react'
import { Button } from '../../../components/ui/Button'
import { SelectField } from '../../../components/ui/SelectField'
import { TextField } from '../../../components/ui/TextField'
import type { LoteSaldo } from '../../existencias/lotes'

type Errores = Record<string, string[]>

export interface FilaLoteMovimiento {
  key: number
  modo: 'existente' | 'nuevo'
  loteId: string
  codigo: string
  fechaVencimiento: string
  cantidad: string
}

export interface FilaLoteAjuste {
  key: number
  modo: 'existente' | 'nuevo'
  loteId: string
  codigo: string
  fechaVencimiento: string
  stockObjetivo: string
  cantidadActual: string
}

function erroresDe(errores: Errores, campo: string): string[] {
  return errores[campo] ?? []
}

function etiquetaLote(lote: LoteSaldo, unidad: string): string {
  const vencimiento = lote.fecha_vencimiento ? `vence ${lote.fecha_vencimiento}` : 'sin fecha'
  return `${lote.codigo} — ${lote.cantidad} ${unidad} — ${vencimiento}`
}

function OpcionesLote({ lotes, unidad }: { lotes: LoteSaldo[]; unidad: string }) {
  return <>
    <option value="">Selecciona un lote</option>
    {lotes.map((lote) => <option key={lote.id} value={lote.id}>{etiquetaLote(lote, unidad)}</option>)}
  </>
}

function CamposNuevoLote({
  prefijo, codigo, fechaVencimiento, controlVencimiento, permitirVencimiento, errores, onCambiar,
}: {
  prefijo: string
  codigo: string
  fechaVencimiento: string
  controlVencimiento: boolean
  permitirVencimiento: boolean
  errores: Errores
  onCambiar: (cambios: { codigo?: string; fechaVencimiento?: string }) => void
}) {
  return <>
    <TextField id={prefijo + 'codigo'} name={prefijo + 'codigo'} label="Código del lote"
      value={codigo} maxLength={100} autoComplete="off"
      errors={erroresDe(errores, prefijo + 'codigo')}
      onChange={(event) => onCambiar({ codigo: event.target.value })} />
    {permitirVencimiento && <TextField id={prefijo + 'fecha_vencimiento'} name={prefijo + 'fecha_vencimiento'} label="Vencimiento"
      type="date" value={fechaVencimiento}
      hint={controlVencimiento ? 'El producto exige fecha de vencimiento.' : 'Opcional si el producto no exige vencimiento.'}
      errors={erroresDe(errores, prefijo + 'fecha_vencimiento')}
      onChange={(event) => onCambiar({ fechaVencimiento: event.target.value })} />}
  </>
}

export function DistribucionLotesMovimiento({
  tipo, filas, lotes, unidad, controlVencimiento, permitirVencimiento, errores, resumen,
  onCambiar, onAgregarExistente, onAgregarNuevo, onQuitar,
}: {
  tipo: 'entrada' | 'salida'
  filas: FilaLoteMovimiento[]
  lotes: LoteSaldo[]
  unidad: string
  controlVencimiento: boolean
  permitirVencimiento: boolean
  errores: Errores
  resumen?: ReactNode
  onCambiar: (key: number, cambios: Partial<FilaLoteMovimiento>) => void
  onAgregarExistente: () => void
  onAgregarNuevo?: () => void
  onQuitar: (key: number) => void
}) {
  return <fieldset className="lotes-inventario">
    <legend>Distribución por lote (unidad base: {unidad})</legend>
    {filas.length === 0 && <p role="note">Agrega al menos un lote para distribuir la cantidad base.</p>}
    {filas.map((fila) => {
      const prefijo = `lote_${fila.key}_`
      return <fieldset key={fila.key} className="lote-fila">
        <legend>Lote {fila.key}</legend>
        {fila.modo === 'existente'
          ? <SelectField id={prefijo + 'lote_id'} name={prefijo + 'lote_id'} label="Lote existente"
            value={fila.loteId} errors={erroresDe(errores, prefijo + 'lote_id')}
            onChange={(event) => onCambiar(fila.key, { loteId: event.target.value })}>
            <OpcionesLote lotes={lotes} unidad={unidad} />
          </SelectField>
          : <CamposNuevoLote prefijo={prefijo} codigo={fila.codigo}
            fechaVencimiento={fila.fechaVencimiento} controlVencimiento={controlVencimiento}
            permitirVencimiento={permitirVencimiento}
            errores={errores}
            onCambiar={(cambios) => onCambiar(fila.key, cambios)} />}
        <TextField id={prefijo + 'cantidad'} name={prefijo + 'cantidad'} label="Cantidad base"
          inputMode="decimal" value={fila.cantidad}
          hint={fila.modo === 'existente' ? `Saldo del lote: ${lotes.find((lote) => String(lote.id) === fila.loteId)?.cantidad ?? '—'} ${unidad}.` : `Se registrará en ${unidad} base.`}
          errors={erroresDe(errores, prefijo + 'cantidad')}
          onChange={(event) => onCambiar(fila.key, { cantidad: event.target.value })} />
        <Button type="button" aria-label="Quitar lote" onClick={() => onQuitar(fila.key)}>Quitar</Button>
      </fieldset>
    })}
    <div className="movimientos-acciones">
      <Button type="button" onClick={onAgregarExistente}>Añadir lote</Button>
      {tipo === 'entrada' && onAgregarNuevo && <Button type="button" onClick={onAgregarNuevo}>Añadir lote nuevo</Button>}
    </div>
    {resumen && <p className="feedback" role="note">{resumen}</p>}
    {erroresDe(errores, 'lotes').length > 0 && <ul className="field-errors">{erroresDe(errores, 'lotes').map((mensaje, index) => <li key={index}>{mensaje}</li>)}</ul>}
  </fieldset>
}

export function ObjetivosLotesAjuste({
  filas, lotes, unidad, controlVencimiento, permitirVencimiento, errores, resumen,
  onCambiar, onAgregarNuevo, onQuitar,
}: {
  filas: FilaLoteAjuste[]
  lotes: LoteSaldo[]
  unidad: string
  controlVencimiento: boolean
  permitirVencimiento: boolean
  errores: Errores
  resumen?: ReactNode
  onCambiar: (key: number, cambios: Partial<FilaLoteAjuste>) => void
  onAgregarNuevo: () => void
  onQuitar: (key: number) => void
}) {
  return <fieldset className="lotes-inventario">
    <legend>Objetivos por lote (unidad base: {unidad})</legend>
    {filas.length === 0 && <p role="note">El producto controla lotes; agrega al menos un lote si el objetivo es mayor que cero.</p>}
    {filas.map((fila) => {
      const prefijo = `lote_${fila.key}_`
      return <fieldset key={fila.key} className="lote-fila">
        <legend>Lote {fila.modo === 'existente' ? fila.codigo || fila.loteId : 'nuevo ' + fila.key}</legend>
        {fila.modo === 'existente'
          ? <SelectField id={prefijo + 'lote_id'} name={prefijo + 'lote_id'} label="Lote existente"
            value={fila.loteId} disabled errors={erroresDe(errores, prefijo + 'lote_id')}
            onChange={(event) => onCambiar(fila.key, { loteId: event.target.value })}>
            <OpcionesLote lotes={lotes} unidad={unidad} />
          </SelectField>
          : <CamposNuevoLote prefijo={prefijo} codigo={fila.codigo}
            fechaVencimiento={fila.fechaVencimiento} controlVencimiento={controlVencimiento}
            permitirVencimiento={permitirVencimiento}
            errores={errores}
            onCambiar={(cambios) => onCambiar(fila.key, cambios)} />}
        <TextField id={prefijo + 'stock_objetivo'} name={prefijo + 'stock_objetivo'} label="Stock objetivo del lote"
          inputMode="decimal" value={fila.stockObjetivo}
          hint={fila.modo === 'existente' ? `Saldo actual: ${fila.cantidadActual} ${unidad}.` : `Se registrará en ${unidad} base.`}
          errors={erroresDe(errores, prefijo + 'stock_objetivo')}
          onChange={(event) => onCambiar(fila.key, { stockObjetivo: event.target.value })} />
        {fila.modo === 'nuevo' && <Button type="button" aria-label="Quitar lote" onClick={() => onQuitar(fila.key)}>Quitar</Button>}
      </fieldset>
    })}
    <div className="movimientos-acciones">
      <Button type="button" onClick={onAgregarNuevo}>Añadir lote nuevo</Button>
    </div>
    {resumen && <p className="feedback" role="note">{resumen}</p>}
    {erroresDe(errores, 'lotes').length > 0 && <ul className="field-errors">{erroresDe(errores, 'lotes').map((mensaje, index) => <li key={index}>{mensaje}</li>)}</ul>}
  </fieldset>
}
