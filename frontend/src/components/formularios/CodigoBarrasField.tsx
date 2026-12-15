import { TextField } from '../ui/TextField'
export function CodigoBarrasField({ value, onChange, errors, disabled }: { value: string; onChange: (value: string) => void; errors?: string[]; disabled?: boolean }) {
  return <TextField label="Código de barras" name="codigo_barras" value={value} onChange={(e) => onChange(e.target.value)} errors={errors} disabled={disabled} maxLength={100} autoComplete="off" />
}
