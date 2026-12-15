"""Paso B7 (#126) del dataset: imágenes y documentos privados ficticios asociados a productos.

Requiere la carga v1 y los pasos B5 (capacidades) y B6 (productos F4). Genera muestras pequeñas en
memoria (`muestras.py`) y las carga con el servicio real `cargar_archivo` usando el administrador
DEMO de cada negocio y claves de operación deterministas. Un paso ya aplicado no escribe, no
duplica archivos ni sobrescribe los cargados por desarrolladores. Si una precondición falla se
detiene antes de escribir; un fallo intermedio revierte los metadatos y los contenidos que
queden sin registro los elimina `limpiar_archivos_privados` tras 24 horas.
"""
from uuid import NAMESPACE_URL, uuid5

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management.base import CommandError
from rest_framework.exceptions import APIException, ValidationError

from api.catalogo.archivos.services import actualizar_archivo, cargar_archivo
from api.common.access import resolver_contexto_negocio
from catalogo.archivos import MAX_ACTIVOS_POR_TIPO
from catalogo.models import ArchivoProducto, ConfiguracionProductos, Producto
from desarrollo.models import CargaDesarrollo
from desarrollo.services import CLAVE
from inventario.vencimientos import fecha_operacion
from negocios.models import Negocio

from . import muestras
from .catalogos import CLAVE_CATALOGOS
from .pasos import aplicar_paso
from .productos import CLAVE_PRODUCTOS

CLAVE_ARCHIVOS = "gestion-negocios-demo-f4-archivos-v1"
MIME = {"PNG": "image/png", "JPEG": "image/jpeg", "WEBP": "image/webp"}
EXTENSION = {"PNG": ".png", "JPEG": ".jpg", "WEBP": ".webp"}

# (sku, nombre, tipo, formato o líneas del PDF, activo). Tienda no tiene imágenes ni documentos habilitados.
ESPECIFICACION = {
    "ferreteria": [
        ("F4-001", "taladro-frontal", "imagen", "PNG", True),
        ("F4-001", "taladro-lateral", "imagen", "JPEG", True),
        ("F4-001", "taladro-anterior", "imagen", "PNG", False),
        ("F4-004", "pintura-galon", "imagen", "WEBP", True),
        ("DEMO-001", "articulo-comun", "imagen", "PNG", True),
    ],
    "farmacia": [
        ("F4-001", "alcohol-frasco", "imagen", "PNG", True),
        ("F4-001", "alcohol-ficha-tecnica", "documento", ["Ficha tecnica ficticia", "Alcohol antiseptico F4",
                                                          "Documento de desarrollo sin datos reales."], True),
        ("F4-001", "alcohol-ficha-anterior", "documento", ["Version anterior ficticia"], False),
        ("F4-002", "gasas-instrucciones", "documento", ["Instrucciones ficticias", "Gasas esteriles F4"], True),
        ("DEMO-002", "articulo-comun", "imagen", "JPEG", True),
    ],
}
COLORES = [(40, 90, 160), (160, 80, 40), (60, 130, 70), (120, 60, 140), (90, 90, 90)]


def aplicar_archivos():
    """Devuelve (datos del paso, creado). Repetirlo no escribe; requiere v1, B5 y B6."""
    return aplicar_paso(CLAVE_ARCHIVOS, dependencias=[CLAVE, CLAVE_CATALOGOS, CLAVE_PRODUCTOS], ejecutar=_ejecutar)


def _detener(tipo, motivo):
    raise CommandError(
        f"No se aplicó {CLAVE_ARCHIVOS} en el negocio DEMO {tipo}: {motivo} "
        "No se registró ningún archivo; revisa la causa o usa una base local nueva.",
    )


def _contexto_admin(base, tipo):
    negocio = Negocio.objects.filter(pk=base["negocios"][tipo]["id"]).first()
    admin = get_user_model().objects.filter(pk=base["usuarios"][f"seed_admin_{tipo}"]).first()
    try:
        return resolver_contexto_negocio(admin, negocio.pk, "editar_producto")
    except APIException:
        _detener(tipo, f"seed_admin_{tipo} ya no puede editar productos.")


def _producto(base, ids_f4, negocio_id, sku, tipo):
    """Producto por ID del manifiesto (v1) o del paso B6 (F4), no por coincidencia de nombre."""
    if sku.startswith("DEMO-"):
        pk = base["negocios"][tipo]["productos"].get(sku)
        producto = Producto.objects.filter(pk=pk, negocio_id=negocio_id).first()
    else:
        producto = Producto.objects.filter(pk__in=ids_f4, negocio_id=negocio_id, sku=sku).first()
    if producto is None:
        _detener(tipo, f"no se encontró el producto {sku} de las cargas anteriores (¿se editó su SKU?).")
    return producto


def _contenido(nombre, tipo_archivo, formato, indice):
    if tipo_archivo == "documento":
        return f"{nombre}.pdf", muestras.pdf(formato), "application/pdf"
    rotulo = f"{nombre} (muestra ficticia)"
    return (f"{nombre}{EXTENSION[formato]}", muestras.imagen(rotulo, formato, COLORES[indice % len(COLORES)]),
            MIME[formato])


def _ejecutar():
    base = CargaDesarrollo.objects.get(clave=CLAVE).datos
    ids_f4 = CargaDesarrollo.objects.get(clave=CLAVE_PRODUCTOS).datos["referencias"]["catalogo.Producto"]
    referencias = {"catalogo.ArchivoProducto": []}
    # Precondiciones de todos los negocios antes de escribir ningún contenido.
    planes = {}
    for tipo, especificacion in ESPECIFICACION.items():
        contexto = _contexto_admin(base, tipo)
        negocio_id = contexto.negocio.pk
        configuracion = ConfiguracionProductos.objects.filter(negocio_id=negocio_id).first()
        plan, nuevos = [], {}
        for indice, (sku, nombre, tipo_archivo, formato, activo) in enumerate(especificacion):
            if not getattr(configuracion, "imagenes" if tipo_archivo == "imagen" else "documentos", False):
                _detener(tipo, f"la capacidad de {tipo_archivo}s está deshabilitada en su configuración.")
            producto = _producto(base, ids_f4, negocio_id, sku, tipo)
            # Cada carga entra activa antes de su posible baja: cuenta para el cupo.
            nuevos[(producto.pk, tipo_archivo)] = nuevos.get((producto.pk, tipo_archivo), 0) + 1
            plan.append((producto, nombre, tipo_archivo, formato, activo, indice))
        for (producto_id, tipo_archivo), cantidad in nuevos.items():
            activos = ArchivoProducto.objects.filter(producto_id=producto_id, tipo=tipo_archivo, activo=True).count()
            if activos + cantidad > MAX_ACTIVOS_POR_TIPO:
                _detener(tipo, f"el producto {producto_id} ya tiene {activos} {tipo_archivo}s activos.")
        planes[tipo] = (contexto, plan)

    for tipo, (contexto, plan) in planes.items():
        try:
            for producto, nombre, tipo_archivo, formato, activo, indice in plan:
                nombre_archivo, contenido, mime = _contenido(nombre, tipo_archivo, formato, indice)
                registro = cargar_archivo(
                    contexto, producto.pk, tipo=tipo_archivo,
                    archivo=SimpleUploadedFile(nombre_archivo, contenido, content_type=mime),
                    clave_operacion=uuid5(NAMESPACE_URL, f"{CLAVE_ARCHIVOS}/{tipo}/{producto.sku}/{nombre}"),
                )
                if not activo:
                    actualizar_archivo(contexto, producto.pk, registro.pk, {"activo": False})
                referencias["catalogo.ArchivoProducto"].append(registro.pk)
        except (ValidationError, APIException) as error:
            _detener(tipo, f"los datos locales no permiten el escenario ({getattr(error, 'detail', error)}).")
    return {"fecha_base": fecha_operacion().isoformat(), "referencias": referencias}
