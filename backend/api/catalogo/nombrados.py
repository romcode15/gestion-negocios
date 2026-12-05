"""Base común de marcas y fabricantes: mismo contrato, sin duplicar reglas por catálogo.

Cada catálogo publica sus propios módulos (`marcas/`, `fabricantes/`) con sus permisos,
serializers y nombres OpenAPI; aquí viven las reglas compartidas.
"""
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from rest_framework import serializers
from rest_framework.exceptions import NotFound, ValidationError

from api.catalogo.categorias.serializers import (
    BooleanoField,
    EntradaEstrictaSerializer,
    FiltrosSerializer,
    TextoField,
)
from catalogo.configuracion import bloquear_configuracion
from catalogo.models import ConfiguracionProductos
from catalogo.validacion import texto_limpio

from .revalidacion import contexto_actual


# --- Serializers ---------------------------------------------------------------

class NombreCatalogoField(TextoField):
    """Texto 1–150 recortado, sin caracteres de control ni Unicode inválido."""

    def __init__(self, **kwargs):
        super().__init__(max_length=150, **kwargs)

    def to_internal_value(self, data):
        valor = super().to_internal_value(data)
        try:
            return texto_limpio(valor)
        except DjangoValidationError as error:
            raise serializers.ValidationError(error.messages) from error


class CatalogoNombradoSerializer(serializers.ModelSerializer):
    negocio_id = serializers.IntegerField(read_only=True)

    class Meta:
        fields = ["id", "negocio_id", "nombre", "activo"]
        read_only_fields = fields


class CrearNombradoSerializer(EntradaEstrictaSerializer):
    nombre = NombreCatalogoField()
    salida = None  # Serializer de lectura del catálogo concreto.
    servicio_crear = None

    def create(self, validated_data):
        return type(self).servicio_crear(self.context["contexto_negocio"], **validated_data)

    def to_representation(self, instance):
        return self.salida(instance, context=self.context).data


class ActualizarNombradoSerializer(EntradaEstrictaSerializer):
    nombre = NombreCatalogoField(required=False)
    activo = BooleanoField(required=False)
    salida = None
    servicio_actualizar = None

    def update(self, instance, validated_data):
        return type(self).servicio_actualizar(self.context["contexto_negocio"], instance.pk, validated_data)

    def to_representation(self, instance):
        return self.salida(instance, context=self.context).data


class FiltrosNombradoSerializer(FiltrosSerializer):
    activo = serializers.ChoiceField(
        choices=["true", "false"], required=False, error_messages={"invalid_choice": "Usa true o false."},
    )

    def validate_activo(self, valor):
        return valor == "true"


class FiltrosOpcionesNombradoSerializer(FiltrosSerializer):
    """Las opciones son siempre activas: `activo` solo admite true y no cambia el resultado."""

    activo = serializers.ChoiceField(
        choices=["true"], required=False,
        error_messages={"invalid_choice": "Las opciones solo incluyen registros activos."},
    )


# --- Servicios -----------------------------------------------------------------

def nombre_en_uso(modelo, negocio_id, nombre, *, excluir_id=None):
    # Igual que el índice único: recortado y sin distinguir mayúsculas, incluidos inactivos.
    queryset = modelo.objects.filter(negocio_id=negocio_id, nombre__iexact=nombre.strip())
    if excluir_id is not None:
        queryset = queryset.exclude(pk=excluir_id)
    return queryset.exists()


def _guardar(modelo, instancia, mensaje_duplicado):
    try:
        with transaction.atomic():
            instancia.save()
    except (IntegrityError, DjangoValidationError) as error:
        # Solo el choque esperado de nombre se convierte en error de campo.
        if nombre_en_uso(modelo, instancia.negocio_id, instancia.nombre, excluir_id=instancia.pk):
            raise ValidationError({"nombre": [mensaje_duplicado]}) from error
        raise
    return instancia


def crear_nombrado(contexto, *, modelo, capacidad, permiso, nombre, etiqueta):
    """Alta bajo bloqueo compartido de configuración; exige la capacidad habilitada."""
    negocio_id = contexto.negocio.pk
    bloquear_configuracion(negocio_id)
    contexto = contexto_actual(contexto, permiso)
    configuracion = ConfiguracionProductos.objects.filter(negocio_id=negocio_id).first()
    if configuracion is None:
        raise ValidationError({"non_field_errors": ["Falta preparar la configuración del negocio."]})
    if not getattr(configuracion, capacidad):
        raise ValidationError({"non_field_errors": [
            f"La capacidad de {etiqueta} está deshabilitada. Habilítala en Configuración antes de crear registros.",
        ]})
    mensaje = f"Ya existe {_articulo(etiqueta)} con ese nombre en este negocio, incluso entre los inactivos."
    if nombre_en_uso(modelo, negocio_id, nombre):
        raise ValidationError({"nombre": [mensaje]})
    instancia = _guardar(modelo, modelo(negocio=contexto.negocio, nombre=nombre, activo=True), mensaje)
    contexto_actual(contexto, permiso)
    return instancia


def actualizar_nombrado(contexto, pk, datos, *, modelo, permiso, etiqueta):
    """Renombra o activa/desactiva; nunca borra ni cambia relaciones existentes."""
    negocio_id = contexto.negocio.pk
    bloquear_configuracion(negocio_id)
    contexto = contexto_actual(contexto, permiso)
    instancia = modelo.objects.select_for_update().filter(negocio_id=negocio_id, pk=pk).first()
    if instancia is None:
        raise NotFound()
    mensaje = f"Ya existe {_articulo(etiqueta)} con ese nombre en este negocio, incluso entre los inactivos."
    if "nombre" in datos and nombre_en_uso(modelo, negocio_id, datos["nombre"], excluir_id=instancia.pk):
        raise ValidationError({"nombre": [mensaje]})
    cambios = {campo: valor for campo, valor in datos.items() if getattr(instancia, campo) != valor}
    if cambios:
        for campo, valor in cambios.items():
            setattr(instancia, campo, valor)
        _guardar(modelo, instancia, mensaje)
    contexto_actual(contexto, permiso)
    return instancia


def _articulo(etiqueta):
    return {"marcas": "una marca", "fabricantes": "un fabricante"}[etiqueta]
