import { useState } from 'react'
import type { Key, ReactNode } from 'react'
import type { Pagina, ApiError } from '../../api/types'
import { DataTable } from './DataTable'
import type { TableColumn } from './DataTable'
import { Pagination } from './Pagination'
import { Loading, EmptyState } from '../feedback/Feedback'
import { ApiFeedback } from '../feedback/ApiFeedback'

type Props<T> = {
  title: string
  loadingLabel: string
  emptyTitle: string
  page: number
  pagina: Pagina<T> | null
  pending: boolean
  error: ApiError | null
  onPage: (page: number) => void
  onRetry: () => void
  columns: TableColumn<T>[]
  rowKey: (row: T) => Key
  headerActions?: ReactNode
}

export function PaginatedTable<T>({
  title,
  loadingLabel,
  emptyTitle,
  page,
  pagina,
  pending,
  error,
  onPage,
  onRetry,
  columns,
  rowKey,
  headerActions,
}: Props<T>) {
  const [local, setLocal] = useState<{ data: Pagina<T> | null; index: number; targetPage?: number; last?: boolean }>({ data: null, index: 0 })
  const pages = Math.max(1, Math.ceil((pagina?.results.length ?? 0) / 10))
  const index = local.data === pagina ? Math.min(local.index, pages - 1) : local.targetPage === page && local.last ? pages - 1 : 0
  if (local.data !== pagina) setLocal({ data: pagina, index })
  const blockPages = [pagina?.next, pagina?.previous].some((link) => link && /[?&]page_size=40(?:&|$)/.test(link)) ? 4 : pages
  const visiblePage = (page - 1) * blockPages + index + 1
  function navigate(target: number) {
    if (target > visiblePage && index + 1 < pages) setLocal({ data: pagina, index: index + 1 })
    else if (target < visiblePage && index > 0) setLocal({ data: pagina, index: index - 1 })
    else { const targetPage = page + (target > visiblePage ? 1 : -1); setLocal({ data: pagina, index: 0, targetPage, last: target < visiblePage }); onPage(targetPage) }
  }
  return (
    <section className="collection-card">
      <div className="collection-heading">
        <div className="collection-heading-title">
          <h2>{title}</h2>
          {pagina && !pending && !error && <span className="collection-count">{pagina.count} registros</span>}
        </div>
        {headerActions && <div className="collection-heading-actions">{headerActions}</div>}
      </div>
      {pending && <Loading>{loadingLabel}</Loading>}
      {!pending && error && <ApiFeedback error={error} onRetry={onRetry} />}
      {!pending && !error && pagina && (pagina.results.length === 0 ? <EmptyState title={emptyTitle} /> :
        <DataTable rows={pagina.results.slice(index * 10, (index + 1) * 10)} columns={columns} rowKey={rowKey} caption={title} />)}
      {pagina && <Pagination page={visiblePage} count={pagina.count} next={index + 1 < pages ? 'local' : pagina.next} previous={index > 0 ? 'local' : pagina.previous} pending={pending} onPage={navigate} label={title.toLowerCase()} />}
    </section>
  )
}
