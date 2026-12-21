from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from api.catalogo.categorias.serializers import BooleanoField, EntradaEstrictaSerializer, FiltrosSerializer, TextoField
from catalogo.validacion import texto_limpio
from clientes.models import Cliente

from .services import actualizar_cliente, crear_cliente

CAMPOS = ["id", "negocio_id", "nombre", "documento", "telefono", "email", "direccion", "activo", "creado_en"]


class TextoClienteField(TextoField):
    """Texto recortado, sin caracteres de control."""

    def to_internal_value(self, data):
        valor = super().to_internal_value(data)
        try:
            return texto_limpio(valor)
        except DjangoValidationError as error:
            raise serializers.ValidationError(error.messages) from error


class ClienteSerializer(serializers.ModelSerializer):
    negocio_id = serializers.IntegerField(read_only=True)

    class Meta:
        model = Cliente
        fields = CAMPOS
        read_only_fields = CAMPOS


class EntradaClienteSerializer(EntradaEstrictaSerializer):
    nombre = TextoClienteField(max_length=150)
    documento = TextoClienteField(max_length=20, required=False, allow_blank=True)
    telefono = TextoClienteField(max_length=30, required=False, allow_blank=True)
    email = serializers.EmailField(max_length=150, required=False, allow_blank=True)
    direccion = TextoClienteField(max_length=250, required=False, allow_blank=True)

    def to_representation(self, instance):
        return ClienteSerializer(instance, context=self.context).data


class CrearClienteSerializer(EntradaClienteSerializer):
    def create(self, validated_data):
        return crear_cliente(self.context["contexto_negocio"], validated_data)


class ActualizarClienteSerializer(EntradaClienteSerializer):
    nombre = TextoClienteField(max_length=150, required=False)
    activo = BooleanoField(required=False)

    def update(self, instance, validated_data):
        return actualizar_cliente(self.context["contexto_negocio"], instance.pk, validated_data)


class FiltrosClientesSerializer(FiltrosSerializer):
    activo = serializers.ChoiceField(
        choices=["true", "false"], required=False, error_messages={"invalid_choice": "Usa true o false."},
    )

    def validate_activo(self, valor):
        return valor == "true"
