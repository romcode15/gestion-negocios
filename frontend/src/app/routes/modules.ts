import { SuscripcionesPage } from '../../features/suscripciones/pages'
import type { EntradaModulo } from './types'
import { AuthPage } from '../../features/auth/pages'
import { NegociosPage } from '../../features/negocios/pages'
import { RolesPage } from '../../features/roles/pages'
import { MembresiasPage } from '../../features/membresias/pages'
import { CategoriasPage } from '../../features/categorias/pages'
import { ProductosPage } from '../../features/productos/pages'
import { ExistenciasPage } from '../../features/existencias/pages'
import { MovimientosPage } from '../../features/movimientos/pages'
import { NuevaVentaPage, VentasPage } from '../../features/ventas/pages'
import { ConfiguracionPage } from '../../features/configuracion/pages'
import { MarcasPage } from '../../features/marcas/pages'
import { FabricantesPage } from '../../features/fabricantes/pages'
import { SucursalesPage } from '../../features/sucursales/pages'
import { ClientesPage } from '../../features/clientes/pages'
export const modules: EntradaModulo[] = [
  { id: 'suscripciones', label: 'Membresías y planes', path: '/negocio/suscripcion', Page: SuscripcionesPage, ambito: 'negocio', permiso: 'consultar_suscripcion' },
  { id: 'sucursales', label: 'Sucursales', path: '/negocio/sucursales', Page: SucursalesPage, ambito: 'negocio', permiso: 'listar_sucursales' },
  { id: 'marcas', label: 'Marcas', path: '/negocio/marcas', Page: MarcasPage, ambito: 'negocio', permiso: 'listar_marcas', permisosAlternativos: ['listar_marcas', 'crear_marca', 'editar_marca'] },
  { id: 'fabricantes', label: 'Fabricantes', path: '/negocio/fabricantes', Page: FabricantesPage, ambito: 'negocio', permiso: 'listar_fabricantes', permisosAlternativos: ['listar_fabricantes', 'crear_fabricante', 'editar_fabricante'] },
  { id: 'nueva-venta', label: 'Nueva venta', path: '/negocio/nueva-venta', Page: NuevaVentaPage, ambito: 'negocio', permiso: 'registrar_venta' },
  { id: 'ventas', label: 'Ventas', path: '/negocio/ventas', Page: VentasPage, ambito: 'negocio', permiso: 'listar_ventas',
    permisosAlternativos: ['registrar_venta', 'listar_ventas', 'anular_venta'] },
  { id: 'clientes', label: 'Clientes', path: '/negocio/clientes', Page: ClientesPage, ambito: 'negocio', permiso: 'listar_clientes',
    permisosAlternativos: ['listar_clientes', 'crear_cliente', 'editar_cliente'] },
  { id: 'categorias', label: 'Categorías', path: '/negocio/categorias', Page: CategoriasPage, ambito: 'negocio', permiso: 'listar_categorias',
    permisosAlternativos: ['listar_categorias', 'crear_categoria', 'editar_categoria'] },
  { id: 'productos', label: 'Productos', path: '/negocio/productos', Page: ProductosPage, ambito: 'negocio', permiso: 'listar_productos',
    permisosAlternativos: ['listar_productos', 'crear_producto', 'editar_producto'] },
  { id: 'existencias', label: 'Existencias', path: '/negocio/existencias', Page: ExistenciasPage, ambito: 'negocio', permiso: 'consultar_existencias' },
  { id: 'movimientos', label: 'Movimientos', path: '/negocio/movimientos', Page: MovimientosPage, ambito: 'negocio', permiso: 'listar_movimientos',
    permisosAlternativos: ['listar_movimientos', 'registrar_entrada', 'registrar_salida', 'ajustar_inventario'] },
  // Pantalla por negocio. Otros módulos leen la configuración con su propio
  // permiso operativo mediante useConfiguracionProductos(), sin esta entrada.
  { id: 'configuracion', label: 'Configuración', path: '/negocio/configuracion', Page: ConfiguracionPage, ambito: 'negocio', permiso: 'consultar_configuracion_productos',
    permisosAlternativos: ['consultar_configuracion_productos', 'editar_configuracion_productos'] },
  { id: 'auth', label: 'Acceso', path: '/', Page: AuthPage, ambito: 'publico', permiso: '' },
  { id: 'negocios', label: 'Plataforma', path: '/plataforma', Page: NegociosPage, ambito: 'plataforma', permiso: 'listar_negocios',
    permisosAlternativos: ['listar_negocios', 'crear_negocio', 'listar_usuarios', 'crear_usuario'] },
  { id: 'roles', label: 'Roles', path: '/negocio/roles', Page: RolesPage, ambito: 'negocio', permiso: 'listar_roles',
    permisosAlternativos: ['listar_roles', 'crear_rol'] },
  { id: 'membresias', label: 'Equipo y accesos', path: '/negocio/membresias', Page: MembresiasPage, ambito: 'negocio', permiso: 'listar_membresias',
    permisosAlternativos: ['listar_membresias', 'crear_membresia', 'asignar_rol'] },
]
