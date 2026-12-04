"""Dataset de desarrollo v1. No importa factories ni escribe saldos directamente."""
from decimal import Decimal
from uuid import NAMESPACE_URL, uuid5

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.management.base import CommandError
from django.db import connection, transaction

from accesos.models import Membresia, Permiso, Rol, RolPermiso
from accesos.services import asignar_superadministrador, preparar_administrador_negocio
from api.catalogo.categorias.services import actualizar_categoria, crear_categoria
from api.catalogo.productos.services import actualizar_producto, crear_producto
from api.common.access import resolver_contexto_negocio
from api.inventario.services import registrar_movimiento
from catalogo.models import Categoria, Producto
from desarrollo.models import CargaDesarrollo
from negocios.models import Negocio
from ventas.models import AnulacionVenta, Venta
from ventas.services.anulacion import anular_venta
from ventas.services.confirmacion import confirmar_venta


CLAVE = "gestion-negocios-demo-v1"
VERSION = 1
_LOCK = 711182026  # Advisory xact lock del dataset; no bloquea operaciones normales.
ESPECIFICACIONES = (
    ("tienda", "DEMO · Tienda", 60, 14, 4,
     ("Alimentos", "Bebidas", "Limpieza", "Hogar", "Cuidado personal", "Archivados"),
     ("Arroz", "Jabón líquido", "Cuaderno", "Detergente", "Galletas", "Artículo retirado")),
    ("ferreteria", "DEMO · Ferretería", 80, 14, 3,
     ("Herramientas", "Adhesivos", "Materiales", "Electricidad", "Accesorios", "Archivados"),
     ("Martillo", "Adhesivo", "Cemento", "Interruptor", "Tornillo", "Artículo retirado")),
    ("farmacia", "DEMO · Farmacia", 60, 12, 3,
     ("Insumos", "Higiene", "Cuidado personal", "Accesorios", "Bienestar", "Archivados"),
     ("Gasas", "Gel de higiene", "Apósito", "Organizador", "Sales de baño", "Artículo retirado")),
)
USUARIOS = ("seed_plataforma", "seed_compartido", "seed_inactivo") + tuple(
    f"seed_{rol}_{negocio}" for negocio, *_ in ESPECIFICACIONES for rol in ("admin", "vendedor", "consulta")
)


def _clave(ruta):
    return uuid5(NAMESPACE_URL, CLAVE + "/" + ruta)


def _rol(negocio, nombre, codigos):
    rol = Rol.objects.create(negocio=negocio, nombre=nombre)
    for codigo in codigos:
        RolPermiso.objects.create(rol=rol, permiso=Permiso.objects.get(codigo=codigo))
    return rol


def _referencias_presentes(datos):
    """No reconstruir silenciosamente una carga modificada o borrada parcialmente."""
    modelos = [(get_user_model(), datos["usuarios"].values())]
    for negocio in datos["negocios"].values():
        modelos.extend([
            (Negocio, [negocio["id"]]), (Categoria, negocio["categorias"].values()),
            (Producto, negocio["productos"].values()), (Venta, negocio["ventas"]),
            (AnulacionVenta, negocio["anulaciones"]), (Membresia, negocio["membresias"]),
            (Rol, negocio["roles"].values()),
        ])
    for modelo, ids in modelos:
        ids = set(ids)
        if modelo.objects.filter(pk__in=ids).count() != len(ids):
            raise CommandError("La carga existente tiene referencias eliminadas. Conserva la base y revisa el manifiesto; no se regenerará ni sobrescribirá.")


@transaction.atomic
def cargar_desarrollo(password):
    """Una sola transacción y serialización entre primeras cargas concurrentes."""
    with connection.cursor() as cursor:
        cursor.execute("SELECT pg_advisory_xact_lock(%s)", [_LOCK])
    existente = CargaDesarrollo.objects.filter(clave=CLAVE).first()
    if existente is not None:
        if existente.version != VERSION:
            raise CommandError("Versión de manifiesto incompatible. Revisa la guía de ampliaciones.")
        _referencias_presentes(existente.datos)
        return existente.datos, False
    if get_user_model().objects.filter(username__in=USUARIOS).exists() or Negocio.objects.filter(
        nombre__in=[fila[1] for fila in ESPECIFICACIONES],
    ).exists():
        raise CommandError("Existen nombres reservados seed_ o DEMO sin manifiesto. No se reutilizan cuentas ni se asignan privilegios a datos ajenos.")
    if not password:
        raise CommandError("Define SEED_DESARROLLO_PASSWORD en el entorno local para la primera carga. No se imprime ni se guarda en el manifiesto.")
    validate_password(password, get_user_model()(username="seed_plataforma"))
    cuentas = {nombre: get_user_model().objects.create_user(username=nombre, password=password) for nombre in USUARIOS}
    asignar_superadministrador(cuentas["seed_plataforma"])
    datos = {"clave": CLAVE, "version": VERSION, "usuarios": {n: u.pk for n, u in cuentas.items()}, "negocios": {}}
    for tipo, nombre, cantidad, ventas, anulaciones, categorias, nombres in ESPECIFICACIONES:
        negocio = Negocio.objects.create(nombre=nombre, tipo=tipo)
        admin = cuentas[f"seed_admin_{tipo}"]
        rol_admin = preparar_administrador_negocio(negocio)
        roles = {
            "admin": rol_admin,
            "vendedor": _rol(negocio, "DEMO · Solo registrar ventas", ["registrar_venta"]),
            "consulta": _rol(negocio, "DEMO · Solo consultar ventas", ["listar_ventas"]),
            "anulador": _rol(negocio, "DEMO · Solo anular ventas", ["anular_venta"]),
        }
        membresias = []
        for rol in ("admin", "vendedor", "consulta"):
            membresias.append(Membresia.objects.create(negocio=negocio, usuario=cuentas[f"seed_{rol}_{tipo}"], rol=roles[rol]).pk)
        rol_compartido = {"tienda": "vendedor", "ferreteria": "consulta", "farmacia": "anulador"}[tipo]
        membresias.append(Membresia.objects.create(negocio=negocio, usuario=cuentas["seed_compartido"], rol=roles[rol_compartido]).pk)
        if tipo == "tienda":
            membresias.append(Membresia.objects.create(negocio=negocio, usuario=cuentas["seed_inactivo"], rol=roles["consulta"]).pk)
        contexto = resolver_contexto_negocio(admin, negocio.pk)
        cats = [crear_categoria(contexto, nombre=cat, descripcion="Categoría ficticia de desarrollo") for cat in categorias]
        productos = []
        for indice in range(cantidad):
            unidad = ("unidad", "litro", "kg")[indice % 3] if tipo != "farmacia" else ("unidad", "litro")[indice % 2]
            sku = f"DEMO-{indice + 1:03d}"  # Homónimo intencional entre negocios, nunca dentro del mismo.
            precio = Decimal("1.00") if indice < 4 else Decimal("0.00") if indice % 20 == 0 else Decimal(indice % 97 + 1) / 2
            producto = crear_producto(
                contexto, categoria_id=cats[indice % 6].pk, sku=sku,
                nombre=(f"Artículo común {indice + 1:02d}" if indice < 3 else f"{nombres[indice % 6]} demo {indice + 1:03d}"),
                descripcion="Producto ficticio para desarrollo; sin datos clínicos ni comerciales reales.",
                unidad=unidad, precio_venta=precio, stock_minimo=Decimal("5.000"),
            )
            productos.append(producto)
            saldo = Decimal("100.000") if indice < 4 else Decimal("0.000") if indice % 10 == 0 else Decimal("1.000") if indice % 10 == 1 else Decimal("5.000") if indice % 10 == 2 else Decimal("25.000")
            if saldo:
                registrar_movimiento(contexto, producto_id=producto.pk, tipo="entrada", cantidad=saldo,
                                     motivo="Carga inicial DEMO v1", clave_operacion=_clave(f"{tipo}/entrada/{indice}"))
        vendedor = resolver_contexto_negocio(cuentas[f"seed_vendedor_{tipo}"], negocio.pk)
        anulador = resolver_contexto_negocio(cuentas["seed_compartido"], negocio.pk) if tipo == "farmacia" else contexto
        ventas_ids, anulaciones_ids = [], []
        for indice in range(ventas):
            lineas = productos[:1 + indice % 3]
            venta = confirmar_venta(vendedor, clave_operacion=_clave(f"{tipo}/venta/{indice}"),
                observaciones=f"Venta DEMO v1 {indice + 1:02d}", detalles=[{
                    "producto_id": p.pk, "cantidad": "1.000" if p.unidad == "unidad" else "0.005",
                    "precio_unitario_esperado": format(p.precio_venta, ".2f"),
                } for p in lineas])
            ventas_ids.append(venta.pk)
            if indice < anulaciones:
                venta = anular_venta(anulador, venta.pk, clave_operacion=_clave(f"{tipo}/anulacion/{indice}"), motivo="Corrección de prueba DEMO v1")
                anulaciones_ids.append(venta.anulacion.pk)
        for producto in productos:
            if producto.categoria_id == cats[-1].pk:
                actualizar_producto(contexto, producto.pk, {"activo": False})
        actualizar_categoria(contexto, cats[-1].pk, {"activo": False})
        datos["negocios"][tipo] = {
            "id": negocio.pk, "nombre": nombre, "categorias": {c.nombre: c.pk for c in cats},
            "productos": {p.sku: p.pk for p in productos}, "ventas": ventas_ids, "anulaciones": anulaciones_ids,
            "roles": {n: r.pk for n, r in roles.items()}, "membresias": membresias,
        }
    inactivo = cuentas["seed_inactivo"]
    inactivo.is_active = False
    inactivo.save(update_fields=["is_active"])
    CargaDesarrollo.objects.create(clave=CLAVE, version=VERSION, datos=datos)
    return datos, True
