"""Presentaciones de producto (#125): factor respecto de la unidad base, precio explícito y código.

Orden de bloqueo del contrato: configuración (compartido) → producto → presentación.
"""
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from rest_framework.exceptions import APIException, NotFound, ValidationError

from api.catalogo.revalidacion import contexto_actual
from catalogo.codigos import asignar_codigo
from catalogo.configuracion import bloquear_configuracion
from catalogo.models import ConfiguracionProductos, Presentacion, Producto

PERMISO = "editar_producto"
NOMBRE_EN_USO = "Ya existe una presentación con ese nombre en el producto, incluso inactiva."


class FactorUsado(APIException):
    status_code = 409
    default_code = "conflict"
    default_detail = ("La presentación ya se usó en movimientos o ventas y conserva su factor. "
                      "Crea otra presentación para el nuevo factor.")


def _configuracion(negocio_id):
    configuracion = ConfiguracionProductos.objects.filter(negocio_id=negocio_id).first()
    if configuracion is None:
        raise ValidationError({"non_field_errors": ["Falta preparar la configuración del negocio."]})
    return configuracion


def _producto(negocio_id, producto_id):
    producto = Producto.objects.select_for_update(no_key=True).filter(negocio_id=negocio_id, pk=producto_id).first()
    if producto is None:
        raise NotFound()
    return producto


def _nombre_en_uso(producto, nombre, excluir_id=None):
    queryset = Presentacion.objects.filter(producto=producto, nombre__iexact=nombre.strip())
    return queryset.exclude(pk=excluir_id).exists() if excluir_id else queryset.exists()


def _guardar(presentacion):
    try:
        with transaction.atomic():
            presentacion.save()
    except (IntegrityError, DjangoValidationError) as error:
        if _nombre_en_uso(presentacion.producto, presentacion.nombre, presentacion.pk):
            raise ValidationError({"nombre": [NOMBRE_EN_USO]}) from error
        if isinstance(error, DjangoValidationError) and hasattr(error, "message_dict"):
            raise ValidationError(error.message_dict) from error
        raise
    return presentacion


def _validar_codigo(configuracion, datos):
    if datos.get("codigo_barras") is not None and not configuracion.codigos_barras:
        raise ValidationError({"codigo_barras": ["La capacidad de códigos de barras está deshabilitada."]})


@transaction.atomic
def crear_presentacion(contexto, producto_id, datos):
    negocio_id = contexto.negocio.pk
    bloquear_configuracion(negocio_id)
    contexto = contexto_actual(contexto, PERMISO)
    producto = _producto(negocio_id, producto_id)
    configuracion = _configuracion(negocio_id)
    if not configuracion.presentaciones:
        raise ValidationError({"non_field_errors": [
            "La capacidad de presentaciones está deshabilitada. Habilítala en Configuración antes de crearlas.",
        ]})
    _validar_codigo(configuracion, datos)
    if _nombre_en_uso(producto, datos["nombre"]):
        raise ValidationError({"nombre": [NOMBRE_EN_USO]})
    if Presentacion.objects.filter(producto=producto, activo=True).count() >= 20:
        raise ValidationError({"non_field_errors": ["El producto admite hasta 20 presentaciones activas."]})
    presentacion = _guardar(Presentacion(
        negocio_id=negocio_id, producto=producto, nombre=datos["nombre"], factor=datos["factor"],
        precio_venta=datos["precio_venta"], activo=True,
    ))
    asignar_codigo(producto, datos.get("codigo_barras"), presentacion=presentacion)
    contexto_actual(contexto, PERMISO)
    return presentacion


@transaction.atomic
def actualizar_presentacion(contexto, producto_id, presentacion_id, datos):
    negocio_id = contexto.negocio.pk
    bloquear_configuracion(negocio_id)
    contexto = contexto_actual(contexto, PERMISO)
    producto = _producto(negocio_id, producto_id)
    presentacion = Presentacion.objects.select_for_update().filter(
        negocio_id=negocio_id, producto=producto, pk=presentacion_id).first()
    if presentacion is None:
        raise NotFound()
    configuracion = _configuracion(negocio_id)
    if "factor" in datos and datos["factor"] != presentacion.factor and (
        presentacion.movimientos.exists() or presentacion.detalles_venta.exists()
    ):
        raise FactorUsado()
    if "nombre" in datos and _nombre_en_uso(producto, datos["nombre"], presentacion.pk):
        raise ValidationError({"nombre": [NOMBRE_EN_USO]})
    if "codigo_barras" in datos:
        _validar_codigo(configuracion, datos)
    for campo in ("nombre", "factor", "precio_venta", "activo"):
        if campo in datos:
            setattr(presentacion, campo, datos[campo])
    _guardar(presentacion)
    if "codigo_barras" in datos:
        asignar_codigo(producto, datos["codigo_barras"], presentacion=presentacion)
    contexto_actual(contexto, PERMISO)
    return presentacion
