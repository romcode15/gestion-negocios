"""Catálogo de permisos del dominio, independiente de auth.Permission."""

PERMISOS_PLATAFORMA = (
    "listar_negocios", "crear_negocio", "listar_usuarios", "crear_usuario",
)
PERMISOS_NEGOCIO = (
    "listar_roles", "crear_rol", "listar_membresias", "crear_membresia", "asignar_rol",
    "listar_categorias", "crear_categoria", "editar_categoria",
    "listar_productos", "crear_producto", "editar_producto",
    "consultar_existencias", "registrar_entrada", "registrar_salida",
    "ajustar_inventario", "listar_movimientos",
    "registrar_venta", "listar_ventas", "anular_venta",
    "consultar_configuracion_productos", "editar_configuracion_productos",
    "listar_marcas", "crear_marca", "editar_marca",
    "listar_fabricantes", "crear_fabricante", "editar_fabricante", "transicionar_lotes",
    "listar_sucursales", "crear_sucursal", "consultar_suscripcion", "solicitar_suscripcion",
    "listar_clientes", "crear_cliente", "editar_cliente",
)
SUPERADMINISTRADOR = "Superadministrador"
ADMINISTRADOR_NEGOCIO = "Administrador de negocio"
ADMINISTRADOR_SUCURSAL = "Administrador de sucursal"
PERMISOS_GESTION_SUCURSALES = frozenset({"listar_sucursales", "crear_sucursal"})
PERMISOS_GESTION_NEGOCIO = PERMISOS_GESTION_SUCURSALES | frozenset({"consultar_suscripcion", "solicitar_suscripcion"})
PERMISOS_SUCURSAL = tuple(c for c in PERMISOS_NEGOCIO if c not in PERMISOS_GESTION_NEGOCIO)
