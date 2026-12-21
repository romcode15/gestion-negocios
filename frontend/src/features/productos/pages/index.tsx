import { useState } from 'react'
import type { FormEvent } from 'react'
import { usePermiso, useSesion } from '../../../app/providers/SessionContext'
import { AccessDenied, EmptyState } from '../../../components/feedback/Feedback'
import { Button } from '../../../components/ui/Button'
import { PageHeading } from '../../../components/ui/PageHeading'
import { TextField } from '../../../components/ui/TextField'
import { ListaProductos } from '../components/ListaProductos'
import { PresentacionesModal } from '../components/PresentacionesModal'
import { FichaProducto } from '../components/FichaProducto'
import { ProductoModal } from '../components/ProductoModal'
import type { ModoModal } from '../components/ProductoModal'
import type { Producto } from '../types'

export function ProductosPage() {
  const { negocioId } = useSesion()
  return (
    <section>
      {negocioId === null
        ? <>
            <PageHeading title="Productos" description="Gestiona el catálogo, precios, presentaciones y ficha de cada producto." eyebrow="CATÁLOGO" />
            <EmptyState title="Sin negocio activo">Selecciona un negocio para ver sus productos.</EmptyState>
          </>
        : <ProductosNegocio key={negocioId} />}
    </section>
  )
}

function ProductosNegocio() {
  const puedeListar = usePermiso('listar_productos')
  const puedeCrear = usePermiso('crear_producto')
  const puedeEditar = usePermiso('editar_producto')
  const [modal, setModal] = useState<ModoModal | null>(null)
  const [presentacionesDe, setPresentacionesDe] = useState<Producto | null>(null)
  const [fichaDe, setFichaDe] = useState<Producto | null>(null)
  const [refresco, setRefresco] = useState(0)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [idTexto, setIdTexto] = useState('')
  const [errorId, setErrorId] = useState<string[]>([])

  if (!puedeListar && !puedeCrear && !puedeEditar) {
    return <>
      <PageHeading title="Productos" description="Gestiona el catálogo, precios, presentaciones y ficha de cada producto." eyebrow="CATÁLOGO" />
      <AccessDenied />
    </>
  }

  function abrirPorId(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const id = Number(idTexto)
    if (!Number.isInteger(id) || id <= 0) { setErrorId(['Escribe un ID numérico mayor que cero.']); return }
    setErrorId([])
    setMensaje(null)
    setModal({ modo: 'editar', id })
  }

  return (
    <>
      <PageHeading
        title="Productos"
        description="Gestiona el catálogo, precios, presentaciones y ficha de cada producto."
        eyebrow="CATÁLOGO"
        actions={puedeCrear ? (
          <Button type="button" variant="primary" onClick={() => { setMensaje(null); setModal({ modo: 'crear' }) }}>
            Crear producto
          </Button>
        ) : undefined}
      />
      {mensaje && <p role="status">{mensaje}</p>}

      {puedeListar
        ? <ListaProductos refresco={refresco}
            onEditar={puedeEditar ? (p) => { setMensaje(null); setModal({ modo: 'editar', id: p.id }) } : null}
            onPresentaciones={puedeEditar ? (p) => { setMensaje(null); setPresentacionesDe(p) } : null}
            onFicha={(p) => { setMensaje(null); setFichaDe(p) }} />
        : puedeEditar && (
          <form className="inline-id-form" onSubmit={abrirPorId}>
            <p>No tienes permiso para listar productos. Puedes editar uno si conoces su ID.</p>
            <TextField label="ID del producto" name="producto_id" inputMode="numeric"
              value={idTexto} onChange={(e) => setIdTexto(e.target.value)} errors={errorId} autoComplete="off" />
            <Button type="submit" variant="primary">Abrir producto</Button>
          </form>
        )}

      {fichaDe && <FichaProducto key={fichaDe.id} producto={fichaDe} onClose={() => setFichaDe(null)} />}
      {presentacionesDe && (
        <PresentacionesModal producto={presentacionesDe} onClose={() => setPresentacionesDe(null)} />
      )}
      {modal && (
        <ProductoModal
          estado={modal}
          onClose={() => setModal(null)}
          onGuardado={(producto) => {
            setModal(null)
            setMensaje(`Producto «${producto.nombre}» guardado correctamente.`)
            setRefresco((n) => n + 1)
          }}
        />
      )}
    </>
  )
}
