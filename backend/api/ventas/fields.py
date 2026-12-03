"""Campos de entrada comunes de ventas, sin coerción de tipos JSON."""
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers
from rest_framework.exceptions import ValidationError as ApiValidationError

from ventas.services.common import normalizar_uuid


@extend_schema_field(OpenApiTypes.UUID)
class ClaveOperacionField(serializers.Field):
    def to_internal_value(self, data):
        try:
            return normalizar_uuid(data)
        except ApiValidationError as error:
            raise serializers.ValidationError("Envía un UUID válido.") from error

    def to_representation(self, value):
        return str(value)
