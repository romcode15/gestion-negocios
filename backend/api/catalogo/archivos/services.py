"""Archivos privados de producto (#126). Permiso editar_producto para cargar y dar de baja.

Orden de bloqueo: configuración (compartido) → producto (FOR NO KEY UPDATE) → archivo.
La validación del contenido (E/S costosa) ocurre antes de tomar bloqueos.
"""
import json
from hashlib import sha256
from uuid import UUID

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from rest_framework.exceptions import APIException, NotFound, ValidationError

from api.catalogo.revalidacion import contexto_actual
from catalogo import archivos as almacen
from catalogo.configuracion import bloquear_configuracion
from catalogo.models import ArchivoProducto, ConfiguracionProductos, Producto

PERMISO = "editar_producto"
CAPACIDAD = {"imagen": "imagenes", "documento": "documentos"}


class ConflictoArchivo(APIException):
    status_code = 409
    default_code = "conflict"
    default_detail = "La clave de operación ya está asociada a otra carga. Genera una clave nueva."


def normalizar_clave(valor):
    if isinstance(valor, UUID):
        return valor
    if isinstance(valor, str):
        try:
            clave = UUID(valor)
        except ValueError:
            pass
        else:
            if str(clave) == valor.lower():
                return clave
    raise ValidationError({"clave_operacion": ["Envía un UUID válido."]})


def huella_carga(usuario_id, producto_id, preparado):
    datos = {"actor": usuario_id, "producto_id": producto_id, "tipo": preparado.tipo,
             "nombre": preparado.nombre_original, "sha256": preparado.sha256}
    return sha256(json.dumps(datos, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()


def _repetida(negocio_id, clave, usuario_id, huella):
    """Carga ya confirmada con la clave: la misma solicitud se recupera; otra genera 409 sin filtrarla."""
    anterior = ArchivoProducto.objects.filter(negocio_id=negocio_id, clave_operacion=clave).first()
    if anterior is not None and (anterior.usuario_id != usuario_id or anterior.huella_solicitud != huella):
        raise ConflictoArchivo()
    return anterior


def _producto(negocio_id, producto_id):
    producto = Producto.objects.select_for_update(no_key=True).filter(negocio_id=negocio_id, pk=producto_id).first()
    if producto is None:
        raise NotFound()
    return producto


def _validar_cupo(configuracion, producto_id, tipo, *, excluir_id=None):
    if not getattr(configuracion, CAPACIDAD[tipo], False):
        raise ValidationError({"tipo": [
            f"La capacidad de {CAPACIDAD[tipo]} está deshabilitada. Habilítala en Configuración antes de cargar.",
        ]})
    activos = ArchivoProducto.objects.filter(producto_id=producto_id, tipo=tipo, activo=True)
    if excluir_id is not None:
        activos = activos.exclude(pk=excluir_id)
    if activos.count() >= almacen.MAX_ACTIVOS_POR_TIPO:
        raise ValidationError({"non_field_errors": [
            f"El producto admite {almacen.MAX_ACTIVOS_POR_TIPO} archivos activos de tipo {tipo}. Da de baja uno antes.",
        ]})


def cargar_archivo(contexto, producto_id, *, archivo, tipo, clave_operacion):
    """Valida, guarda el contenido privado y confirma los metadatos. Devuelve el ArchivoProducto.

    Repetir la misma carga (actor, producto, tipo, nombre y contenido) con la misma clave devuelve el
    registro original sin duplicar el archivo. Ningún error deja metadatos sin contenido.
    """
    contexto = contexto_actual(contexto, PERMISO)
    clave = normalizar_clave(clave_operacion)
    preparado = almacen.preparar_archivo(archivo, tipo)
    estado = {"destino": None, "nombre": None}
    try:
        with transaction.atomic():
            return _confirmar(contexto, producto_id, clave, preparado, estado)
    except BaseException:
        almacen.compensar(estado["destino"], estado["nombre"])
        raise
    finally:
        preparado.descartar()


def _confirmar(contexto, producto_id, clave, preparado, estado):
    negocio_id = contexto.negocio.pk
    bloquear_configuracion(negocio_id)
    contexto = contexto_actual(contexto, PERMISO)
    usuario_id = contexto.membresia.usuario_id
    huella = huella_carga(usuario_id, producto_id, preparado)
    anterior = _repetida(negocio_id, clave, usuario_id, huella)
    if anterior is not None:
        return anterior
    producto = _producto(negocio_id, producto_id)
    # Otra carga con la misma clave pudo confirmarse mientras esperábamos el producto.
    anterior = _repetida(negocio_id, clave, usuario_id, huella)
    if anterior is not None:
        return anterior
    _validar_cupo(ConfiguracionProductos.objects.filter(negocio_id=negocio_id).first(), producto.pk, preparado.tipo)

    registro = ArchivoProducto(
        negocio_id=negocio_id, producto=producto, nombre_original=preparado.nombre_original, tipo=preparado.tipo,
        mime=preparado.mime, tamano=preparado.tamano, sha256=preparado.sha256, activo=True, usuario_id=usuario_id,
        clave_operacion=clave, huella_solicitud=huella,
    )
    estado["destino"] = almacen.mover_a_destino(preparado, registro)
    estado["nombre"] = registro.archivo.name
    try:
        with transaction.atomic():
            registro.save()
    except (IntegrityError, DjangoValidationError) as error:
        # Misma clave confirmada por otra transacción (otro producto): recuperar o 409.
        anterior = _repetida(negocio_id, clave, usuario_id, huella)
        if anterior is not None:
            almacen.compensar(estado["destino"], estado["nombre"])
            estado["destino"] = None
            return anterior
        if isinstance(error, DjangoValidationError) and hasattr(error, "message_dict"):
            raise ValidationError(error.message_dict) from error
        raise
    contexto_actual(contexto, PERMISO)
    return registro


@transaction.atomic
def actualizar_archivo(contexto, producto_id, archivo_id, datos):
    """Baja lógica o reactivación. Reactivar respeta capacidad y cupo; nunca toca el contenido."""
    negocio_id = contexto.negocio.pk
    bloquear_configuracion(negocio_id)
    contexto = contexto_actual(contexto, PERMISO)
    producto = _producto(negocio_id, producto_id)
    registro = ArchivoProducto.objects.select_for_update().filter(
        negocio_id=negocio_id, producto=producto, pk=archivo_id).first()
    if registro is None:
        raise NotFound()
    activo = datos["activo"]
    if activo and not registro.activo:
        _validar_cupo(ConfiguracionProductos.objects.filter(negocio_id=negocio_id).first(), producto.pk,
                      registro.tipo, excluir_id=registro.pk)
    if activo != registro.activo:
        registro.activo = activo
        registro.save(update_fields=["activo"])
    contexto_actual(contexto, PERMISO)
    return registro
