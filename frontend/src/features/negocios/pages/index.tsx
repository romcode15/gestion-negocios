import { useCallback, useState } from 'react'
import { usePermiso } from '../../../app/providers/SessionContext'
import type { ContextoConsulta } from '../../../app/providers/useConsultaContexto'
import { useConsultaContexto } from '../../../app/providers/useConsultaContexto'
import { Button } from '../../../components/ui/Button'
import { ErrorMessage } from '../../../components/feedback/Feedback'
import { CrearUsuarioModal } from '../../usuarios/components/CrearUsuarioForm'
import { ListaUsuarios } from '../../usuarios/components/ListaUsuarios'
import type { Usuario } from '../../usuarios/types'
import { listarNegocios } from '../api'
import { CrearNegocioModal } from '../components/CrearNegocioForm'
import { ListaNegocios } from '../components/ListaNegocios'
import { PageHeading } from '../../../components/ui/PageHeading'

function NegociosRegistrados({ refresh }: { refresh: number }) {
  const [page, setPage] = useState(1)
  const cargar = useCallback(({ signal }: ContextoConsulta) => {
    void refresh
    return listarNegocios({ page, signal })
  }, [page, refresh])
  const { data, error, pending, reintentar } = useConsultaContexto(cargar)
  return <ListaNegocios page={page} pagina={data} pendiente={pending} error={error}
    onPagina={setPage} onReintentar={reintentar} />
}

export function NegociosPage() {
  const puedeListar = usePermiso('listar_negocios', 'plataforma')
  const puedeCrear = usePermiso('crear_negocio', 'plataforma')
  const puedeListarUsuarios = usePermiso('listar_usuarios', 'plataforma')
  const puedeCrearUsuario = usePermiso('crear_usuario', 'plataforma')
  const [refresh, setRefresh] = useState(0)
  const [modal, setModal] = useState<'negocio' | 'usuario' | null>(null)
  const [mensaje, setMensaje] = useState('')
  const [cuentasCreadas, setCuentasCreadas] = useState<Usuario[]>([])
  const [adminSugerido, setAdminSugerido] = useState<Usuario | null>(null)
  const [recargarCuentas, setRecargarCuentas] = useState(0)

  function trasCrearNegocio(nombre: string) {
    setMensaje('Negocio ' + nombre + ' creado.')
    setAdminSugerido(null)
    setRefresh((version) => version + 1)
  }

  function trasCrearCuenta(usuario: Usuario) {
    setCuentasCreadas((actuales) => [...actuales, usuario])
    setAdminSugerido(usuario)
    setRecargarCuentas((token) => token + 1)
    setMensaje('Cuenta ' + usuario.username + ' creada. Ya puedes seleccionarla como administrador.')
    setRefresh((version) => version + 1)
  }

  const actions = (puedeCrearUsuario || puedeCrear) ? (
    <>
      {puedeCrearUsuario && (
        <Button variant={puedeCrear ? 'secondary' : 'primary'} onClick={() => { setMensaje(''); setModal('usuario') }}>
          Crear cuenta nueva
        </Button>
      )}
      {puedeCrear && (
        <Button variant="primary" onClick={() => { setMensaje(''); setModal('negocio') }}>
          Crear negocio
        </Button>
      )}
    </>
  ) : undefined

  return <>
    <PageHeading
      title="Panel de plataforma"
      description="Administra tus negocios y las cuentas responsables de cada uno."
      actions={actions}
    />
    {mensaje && <p role="status">{mensaje}</p>}
    {puedeListar ? <NegociosRegistrados key={refresh} refresh={refresh} /> : <p role="note">No tienes permiso para listar negocios.</p>}
    {!puedeCrear && <ErrorMessage>No tienes permiso para crear negocios.</ErrorMessage>}
    {!puedeCrear && puedeListarUsuarios && <ListaUsuarios refresh={refresh} />}
    {puedeCrear && (
      <CrearNegocioModal
        key={adminSugerido?.id ?? 'sin-admin'}
        open={modal === 'negocio'}
        onClose={() => setModal(null)}
        onCreado={(negocio) => trasCrearNegocio(negocio.nombre)}
        cuentasCreadas={cuentasCreadas}
        recargarToken={recargarCuentas}
        administradorInicial={adminSugerido}
      />
    )}
    {puedeCrearUsuario && (
      <CrearUsuarioModal
        open={modal === 'usuario'}
        onClose={() => setModal(null)}
        onCreado={trasCrearCuenta}
      />
    )}
  </>
}
