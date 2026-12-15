"""Paso B6 (#125) del dataset: atributos, presentaciones, códigos y productos básicos/avanzados.

Requiere la carga v1 y el paso de catálogos (B5). Conserva los 200 productos v1 sin tocarlos:
agrega productos nuevos con SKU `F4-###` y les crea presentaciones de conteo, masa, volumen y
longitud. Usa los servicios reales de la API con el administrador DEMO de cada negocio. Un paso
ya aplicado no escribe ni restaura ediciones; cualquier choque detiene el paso sin escrituras.
"""
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.management.base import CommandError
from rest_framework.exceptions import APIException, ValidationError

from api.catalogo.atributos.services import crear_atributo
from api.catalogo.presentaciones.services import crear_presentacion
from api.catalogo.productos.services import crear_producto
from api.common.access import resolver_contexto_negocio
from catalogo.models import Fabricante, Marca, Producto
from desarrollo.models import CargaDesarrollo
from desarrollo.services import CLAVE
from inventario.vencimientos import fecha_operacion
from negocios.models import Negocio

from .catalogos import CLAVE_CATALOGOS
from .pasos import aplicar_paso

CLAVE_PRODUCTOS = "gestion-negocios-demo-f4-productos-v1"
DESCRIPCION = "Producto ficticio F4 para desarrollo; sin datos comerciales ni clínicos reales."
OPCIONES_ACABADO = [
    {"codigo": "mate", "etiqueta": "Mate", "activo": True},
    {"codigo": "satinado", "etiqueta": "Satinado", "activo": True},
    {"codigo": "brillante", "etiqueta": "Brillante", "activo": True},
    {"codigo": "metalizado", "etiqueta": "Metalizado (descontinuado)", "activo": False},
]

# Atributos por categoría v1 (solo la ferretería habilitó la capacidad en B5).
ATRIBUTOS = {
    "ferreteria": {
        "Herramientas": [
            {"codigo": "material", "etiqueta": "Material", "tipo": "texto", "obligatorio": True},
            {"codigo": "potencia_w", "etiqueta": "Potencia (W)", "tipo": "decimal"},
            {"codigo": "inalambrico", "etiqueta": "Inalámbrico", "tipo": "booleano"},
        ],
        "Materiales": [
            {"codigo": "acabado", "etiqueta": "Acabado", "tipo": "seleccion", "opciones": OPCIONES_ACABADO},
        ],
        "Electricidad": [
            {"codigo": "calibre_awg", "etiqueta": "Calibre AWG", "tipo": "decimal", "obligatorio": True},
        ],
    },
}

# Productos nuevos por negocio. `atributos` usa códigos; las presentaciones cubren las cuatro dimensiones.
PRODUCTOS = {
    "tienda": [
        {"sku": "F4-001", "nombre": "Agua sin gas F4", "categoria": "Bebidas", "unidad": "litro",
         "precio_venta": "0.90", "marca": "Andina", "codigo_barras": "0000000000017",
         "presentaciones": [("Botella 500 ml", "0.5", "0.55", "0000000000024"),
                            ("Paquete 6 botellas", "3", "2.90", None)]},
        {"sku": "F4-002", "nombre": "Galletas surtidas F4", "categoria": "Alimentos", "unidad": "unidad",
         "precio_venta": "0.35", "marca": "Del Valle", "codigo_barras": "007750000001",
         "presentaciones": [("Caja x12", "12", "3.80", "007750000002")]},
        {"sku": "F4-003", "nombre": "Arroz a granel F4", "categoria": "Alimentos", "unidad": "kg",
         "precio_venta": "1.20", "presentaciones": [("Funda 500 g", "0.5", "0.65", None),
                                                    ("Saco 25 kg", "25", "27.50", None)]},
        {"sku": "F4-004", "nombre": "Artículo básico F4", "categoria": "Hogar", "unidad": "unidad",
         "precio_venta": "2.00"},
    ],
    "ferreteria": [
        {"sku": "F4-001", "nombre": "Taladro inalámbrico F4", "categoria": "Herramientas", "unidad": "unidad",
         "precio_venta": "85.00", "marca": "Fuerte", "fabricante": "Herramientas Unidas",
         "codigo_barras": "0001200000011",
         "atributos": {"material": "Polímero reforzado", "potencia_w": "650.5", "inalambrico": True}},
        {"sku": "F4-002", "nombre": "Cable eléctrico F4", "categoria": "Electricidad", "unidad": "m",
         "precio_venta": "0.80", "fabricante": "Metalúrgica del Norte", "atributos": {"calibre_awg": "12"},
         "presentaciones": [("Rollo 100 m", "100", "72.00", "0001200000028"), ("Tramo 50 cm", "0.5", "0.45", None)]},
        {"sku": "F4-003", "nombre": "Clavos de acero F4", "categoria": "Materiales", "unidad": "kg",
         "precio_venta": "3.10", "marca": "Precisa", "atributos": {"acabado": "satinado"},
         "presentaciones": [("Bolsa 500 g", "0.5", "1.70", None), ("Caja 250 g", "0.25", "0.90", None)]},
        {"sku": "F4-004", "nombre": "Pintura de esmalte F4", "categoria": "Materiales", "unidad": "litro",
         "precio_venta": "9.50", "marca": "Andina", "atributos": {"acabado": "brillante"},
         "presentaciones": [("Galón 3.785 L", "3.785", "33.00", "0001200000035"), ("Cuarto 0.946 L", "0.946", "9.80", None)]},
        {"sku": "F4-005", "nombre": "Tubo PVC F4", "categoria": "Materiales", "unidad": "cm",
         "precio_venta": "0.05", "presentaciones": [("Tubo 3 m", "300", "13.50", None)]},
        {"sku": "F4-006", "nombre": "Artículo básico F4", "categoria": "Accesorios", "unidad": "unidad",
         "precio_venta": "1.50"},
    ],
    "farmacia": [
        {"sku": "F4-001", "nombre": "Alcohol antiséptico F4", "categoria": "Insumos", "unidad": "litro",
         "precio_venta": "4.00", "fabricante": "Laboratorio Andino", "codigo_barras": "0008600000013",
         "control_lotes": True, "control_vencimiento": True,
         "presentaciones": [("Frasco 250 ml", "0.25", "1.20", "0008600000020"), ("Frasco 1 L", "1", "4.00", None)]},
        {"sku": "F4-002", "nombre": "Gasas estériles F4", "categoria": "Insumos", "unidad": "unidad",
         "precio_venta": "0.15", "fabricante": "Laboratorio Pacífico", "control_lotes": True,
         "presentaciones": [("Caja x10", "10", "1.40", None), ("Caja x100", "100", "12.00", None)]},
        {"sku": "F4-003", "nombre": "Talco F4", "categoria": "Higiene", "unidad": "g",
         "precio_venta": "0.02", "presentaciones": [("Frasco 200 g", "200", "3.50", None)]},
        {"sku": "F4-004", "nombre": "Artículo básico F4", "categoria": "Accesorios", "unidad": "unidad",
         "precio_venta": "3.00"},
    ],
}


def aplicar_productos():
    """Devuelve (datos del paso, creado). Repetirlo no escribe; requiere v1 y catálogos B5."""
    return aplicar_paso(CLAVE_PRODUCTOS, dependencias=[CLAVE, CLAVE_CATALOGOS], ejecutar=_ejecutar)


def _detener(tipo, motivo):
    raise CommandError(
        f"No se aplicó {CLAVE_PRODUCTOS} en el negocio DEMO {tipo}: {motivo} "
        "No se modificó ningún dato; revisa la causa o usa una base local nueva.",
    )


def _contexto_admin(base, tipo):
    negocio = Negocio.objects.filter(pk=base["negocios"][tipo]["id"]).first()
    admin = get_user_model().objects.filter(pk=base["usuarios"][f"seed_admin_{tipo}"]).first()
    try:
        for permiso in ("editar_categoria", "crear_producto", "editar_producto"):
            contexto = resolver_contexto_negocio(admin, negocio.pk, permiso)
        return contexto
    except APIException:
        _detener(tipo, f"seed_admin_{tipo} ya no puede editar categorías y productos.")


def _referencia(modelo, negocio_id, nombre, tipo):
    if nombre is None:
        return None
    registro = modelo.objects.filter(negocio_id=negocio_id, nombre=nombre, activo=True).first()
    if registro is None:
        _detener(tipo, f"falta el registro activo «{nombre}» creado por {CLAVE_CATALOGOS}.")
    return registro.pk


def _ejecutar():
    base = CargaDesarrollo.objects.get(clave=CLAVE).datos
    referencias = {"catalogo.AtributoCategoria": [], "catalogo.Producto": [], "catalogo.Presentacion": []}
    for tipo, productos in PRODUCTOS.items():
        contexto = _contexto_admin(base, tipo)
        negocio_id = contexto.negocio.pk
        categorias = base["negocios"][tipo]["categorias"]
        if Producto.objects.filter(negocio_id=negocio_id, sku__startswith="F4-").exists():
            _detener(tipo, "ya existen productos locales con SKU F4-; no se sobrescriben.")
        try:
            definiciones = {}
            for categoria, atributos in ATRIBUTOS.get(tipo, {}).items():
                for datos in atributos:
                    atributo = crear_atributo(contexto, categorias[categoria], dict(datos))
                    definiciones[atributo.codigo] = atributo.pk
                    referencias["catalogo.AtributoCategoria"].append(atributo.pk)
            for especificacion in productos:
                producto = crear_producto(
                    contexto, categoria_id=categorias[especificacion["categoria"]], sku=especificacion["sku"],
                    nombre=especificacion["nombre"], descripcion=DESCRIPCION, unidad=especificacion["unidad"],
                    precio_venta=Decimal(especificacion["precio_venta"]),
                    marca_id=_referencia(Marca, negocio_id, especificacion.get("marca"), tipo),
                    fabricante_id=_referencia(Fabricante, negocio_id, especificacion.get("fabricante"), tipo),
                    control_lotes=especificacion.get("control_lotes", False),
                    control_vencimiento=especificacion.get("control_vencimiento", False),
                    codigo_barras=especificacion.get("codigo_barras"),
                    atributos=[{"atributo_id": definiciones[codigo], "valor": valor}
                               for codigo, valor in especificacion.get("atributos", {}).items()] or None,
                )
                referencias["catalogo.Producto"].append(producto.pk)
                for nombre, factor, precio, codigo in especificacion.get("presentaciones", []):
                    presentacion = crear_presentacion(contexto, producto.pk, {
                        "nombre": nombre, "factor": Decimal(factor), "precio_venta": Decimal(precio),
                        "codigo_barras": codigo,
                    })
                    referencias["catalogo.Presentacion"].append(presentacion.pk)
        except (KeyError, ValidationError) as error:
            detalle = error.detail if isinstance(error, ValidationError) else f"falta la categoría {error}"
            _detener(tipo, f"los datos locales no permiten el escenario ({detalle}).")
    return {"fecha_base": fecha_operacion().isoformat(), "referencias": referencias}
