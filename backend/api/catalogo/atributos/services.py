"""Definiciones de atributos por categoría (#125). Permiso editar_categoria."""
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from rest_framework.exceptions import APIException, NotFound, ValidationError

from api.catalogo.revalidacion import contexto_actual
from catalogo.configuracion import bloquear_configuracion
from catalogo.models import AtributoCategoria, Categoria, ConfiguracionProductos

PERMISO = "editar_categoria"
CODIGO_EN_USO = "Ya existe un atributo con ese código en la categoría, incluso archivado."


class DefinicionUsada(APIException):
    status_code = 409
    default_code = "conflict"
    default_detail = "El código y el tipo de un atributo con valores no se pueden cambiar. Crea otra definición."


def _categoria(negocio_id, categoria_id):
    categoria = Categoria.objects.select_for_update().filter(negocio_id=negocio_id, pk=categoria_id).first()
    if categoria is None:
        raise NotFound()
    return categoria


def _guardar(atributo):
    try:
        with transaction.atomic():
            atributo.save()
    except (IntegrityError, DjangoValidationError) as error:
        if AtributoCategoria.objects.filter(categoria_id=atributo.categoria_id, codigo=atributo.codigo).exclude(
            pk=atributo.pk).exists():
            raise ValidationError({"codigo": [CODIGO_EN_USO]}) from error
        if isinstance(error, DjangoValidationError) and hasattr(error, "message_dict"):
            raise ValidationError(error.message_dict) from error
        raise
    return atributo


@transaction.atomic
def crear_atributo(contexto, categoria_id, datos):
    negocio_id = contexto.negocio.pk
    bloquear_configuracion(negocio_id)
    contexto = contexto_actual(contexto, PERMISO)
    categoria = _categoria(negocio_id, categoria_id)
    if not ConfiguracionProductos.objects.filter(negocio_id=negocio_id, atributos=True).exists():
        raise ValidationError({"non_field_errors": [
            "La capacidad de atributos está deshabilitada. Habilítala en Configuración antes de crear definiciones.",
        ]})
    if AtributoCategoria.objects.filter(categoria=categoria, codigo=datos["codigo"]).exists():
        raise ValidationError({"codigo": [CODIGO_EN_USO]})
    if AtributoCategoria.objects.filter(categoria=categoria, activo=True).count() >= 50:
        raise ValidationError({"non_field_errors": ["La categoría admite hasta 50 atributos activos."]})
    atributo = _guardar(AtributoCategoria(
        negocio_id=negocio_id, categoria=categoria, codigo=datos["codigo"], etiqueta=datos["etiqueta"],
        tipo=datos["tipo"], obligatorio=datos.get("obligatorio", False), activo=True,
        opciones=datos.get("opciones", []),
    ))
    contexto_actual(contexto, PERMISO)
    return atributo


@transaction.atomic
def actualizar_atributo(contexto, categoria_id, atributo_id, datos):
    negocio_id = contexto.negocio.pk
    bloquear_configuracion(negocio_id)
    contexto = contexto_actual(contexto, PERMISO)
    categoria = _categoria(negocio_id, categoria_id)
    atributo = AtributoCategoria.objects.select_for_update().filter(
        negocio_id=negocio_id, categoria=categoria, pk=atributo_id).first()
    if atributo is None:
        raise NotFound()
    tipo = datos.get("tipo", atributo.tipo)
    codigo = datos.get("codigo", atributo.codigo)
    if (tipo != atributo.tipo or codigo != atributo.codigo) and atributo.valores.exists():
        raise DefinicionUsada()
    if codigo != atributo.codigo and AtributoCategoria.objects.filter(categoria=categoria, codigo=codigo).exists():
        raise ValidationError({"codigo": [CODIGO_EN_USO]})
    opciones = datos.get("opciones", atributo.opciones if tipo == atributo.tipo else [])
    if tipo == "seleccion" and not opciones:
        raise ValidationError({"opciones": ["Un atributo de selección requiere entre 1 y 50 opciones."]})
    if tipo != "seleccion" and opciones:
        raise ValidationError({"opciones": ["Solo los atributos de selección tienen opciones."]})
    usados = set(atributo.valores.exclude(valor_opcion=None).values_list("valor_opcion", flat=True))
    retirados = sorted(usados - {o["codigo"] for o in opciones})
    if retirados:
        raise ValidationError({"opciones": [
            f"Las opciones {', '.join(retirados)} ya tienen valores: desactívalas en lugar de quitarlas.",
        ]})
    for campo, valor in (("codigo", codigo), ("tipo", tipo), ("opciones", opciones)):
        setattr(atributo, campo, valor)
    for campo in ("etiqueta", "obligatorio", "activo"):
        if campo in datos:
            setattr(atributo, campo, datos[campo])
    _guardar(atributo)
    contexto_actual(contexto, PERMISO)
    return atributo
