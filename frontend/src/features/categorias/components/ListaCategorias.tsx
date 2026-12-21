import { useCallback, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiException } from '../../../api/errors'
import type { Pagina } from '../../../api/types'
import type { ContextoConsulta } from '../../../app/providers/useConsultaContexto'
import { useConsultaContexto } from '../../../app/providers/useConsultaContexto'
import { Button } from '../../../components/ui/Button'
import { FilterBar } from '../../../components/ui/FilterBar'
import { PaginatedTable } from '../../../components/ui/PaginatedTable'
import { SelectField } from '../../../components/ui/SelectField'
import { StatusBadge } from '../../../components/ui/StatusBadge'
import { TextField } from '../../../components/ui/TextField'
import { listarCategorias } from '../api'
import type { Categoria, FiltrosCategorias } from '../types'

type EstadoFiltro = '' | 'true' | 'false'

interface Props {
  onEditar: ((categoria: Categoria) => void) | null
  onAtributos?: ((categoria: Categoria) => void) | null
  refresco?: number
}

export function ListaCategorias({ onEditar, onAtributos = null, refresco = 0 }: Props) {
  const [page, setPage] = useState(1)
  const [busqueda, setBusqueda] = useState('')
  const [estado, setEstado] = useState<EstadoFiltro>('')
  const [filtros, setFiltros] = useState<{ search: string; activo: EstadoFiltro }>({ search: '', activo: '' })

  const cargar = useCallback(
    async ({ negocioId, signal }: ContextoConsulta): Promise<Pagina<Categoria> | null> => {
      if (negocioId === null) return null
      const f: FiltrosCategorias = {}
      if (filtros.search) f.search = filtros.search
      if (filtros.activo) f.activo = filtros.activo === 'true'
      try {
        return await listarCategorias(negocioId, { page, signal, ...f })
      } catch (error) {
        if (!signal.aborted && error instanceof ApiException && error.status === 404 && page > 1) setPage(1)
        throw error
      }
    },
    [page, filtros],
  )
  const { data, error, pending, reintentar } = useConsultaContexto(cargar, refresco)

  function aplicar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    setFiltros({ search: busqueda.trim(), activo: estado })
    setPage(1)
  }

  return (
    <>
      <FilterBar ariaLabel="Filtrar categorías" onSubmit={aplicar}>
        <TextField label="Buscar por nombre" name="search" value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)} maxLength={150} autoComplete="off" />
        <SelectField label="Estado" name="activo" value={estado}
          onChange={(e) => setEstado(e.target.value as EstadoFiltro)}>
          <option value="">Todas</option>
          <option value="true">Activas</option>
          <option value="false">Inactivas</option>
        </SelectField>
      </FilterBar>

      <PaginatedTable
        title="Categorías del negocio activo"
        loadingLabel="Cargando categorías…"
        emptyTitle="No hay categorías"
        page={page}
        pagina={data}
        pending={pending}
        error={error}
        onPage={setPage}
        onRetry={reintentar}
        rowKey={(categoria) => categoria.id}
        columns={[
          { key: 'nombre', header: 'Nombre', render: (c) => c.nombre },
          { key: 'descripcion', header: 'Descripción', render: (c) => c.descripcion || '—' },
          { key: 'estado', header: 'Estado', render: (c) => <StatusBadge active={c.activo} label={c.activo ? 'Activa' : 'Inactiva'} /> },
          ...(onEditar || onAtributos
            ? [{
                key: 'acciones',
                header: 'Acciones',
                render: (c: Categoria) => (
                  <div className="table-actions">
                    {onEditar && <Button type="button" variant="secondary" size="sm" onClick={() => onEditar(c)} aria-label={`Editar ${c.nombre}`}>Editar</Button>}
                    {onAtributos && <Button type="button" variant="secondary" size="sm" onClick={() => onAtributos(c)} aria-label={`Atributos de ${c.nombre}`}>Atributos</Button>}
                  </div>
                ),
              }]
            : []),
        ]}
      />
    </>
  )
}
