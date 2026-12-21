from rest_framework import serializers

from api.catalogo.categorias.serializers import EntradaEstrictaSerializer
from negocios.models import Negocio
from .services import crear_sucursal


class SucursalSerializer(serializers.ModelSerializer):
    matriz_id = serializers.IntegerField(read_only=True, allow_null=True)

    class Meta:
        model = Negocio
        fields = ["id", "nombre", "tipo", "activo", "direccion", "matriz_id"]
        read_only_fields = fields


class CrearSucursalSerializer(EntradaEstrictaSerializer):
    nombre = serializers.CharField(max_length=150)
    direccion = serializers.CharField(max_length=250, allow_blank=True, default="")
    username = serializers.CharField(max_length=150)
    crear_cuenta = serializers.BooleanField(default=False)
    password = serializers.CharField(write_only=True, trim_whitespace=False, required=False)
    clave_operacion = serializers.UUIDField()

    def validate(self, attrs):
        if attrs["crear_cuenta"] and "password" not in attrs:
            raise serializers.ValidationError({"password": ["Indica la contraseña de la cuenta nueva."]})
        if not attrs["crear_cuenta"] and "password" in attrs:
            raise serializers.ValidationError({"password": ["No envíes contraseña para una cuenta existente."]})
        return attrs

    def create(self, validated_data):
        return crear_sucursal(self.context["contexto_negocio"], **validated_data)

    def to_representation(self, instance):
        return SucursalSerializer(instance).data
