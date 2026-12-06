from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from api.catalogo.categorias.serializers import BooleanoField, EntradaEstrictaSerializer, FiltrosSerializer
from catalogo.models import ArchivoProducto

from .services import actualizar_archivo


class ArchivoProductoSerializer(serializers.ModelSerializer):
    """Metadatos públicos: nunca la ruta interna ni una URL."""

    negocio_id = serializers.IntegerField(read_only=True)
    producto_id = serializers.IntegerField(read_only=True)

    class Meta:
        model = ArchivoProducto
        fields = ["id", "negocio_id", "producto_id", "nombre_original", "tipo", "mime", "tamano", "sha256", "activo",
                  "creado_en"]
        read_only_fields = fields


@extend_schema_field({"type": "string", "format": "binary"})
class BinarioField(serializers.FileField):
    pass


class CargarArchivoSerializer(serializers.Serializer):
    """Solo documenta el cuerpo multipart; la vista valida campos y delega en el servicio."""

    archivo = BinarioField(help_text="JPEG/PNG/WebP hasta 5 MiB (imagen) o PDF hasta 10 MiB (documento).")
    tipo = serializers.ChoiceField(choices=[("imagen", "imagen"), ("documento", "documento")])
    clave_operacion = serializers.UUIDField(help_text="UUID generado por el cliente; repetirlo recupera la carga.")


class ActualizarArchivoSerializer(EntradaEstrictaSerializer):
    activo = BooleanoField()

    def update(self, instance, validated_data):
        return actualizar_archivo(self.context["contexto_negocio"], instance.producto_id, instance.pk, validated_data)

    def to_representation(self, instance):
        return ArchivoProductoSerializer(instance, context=self.context).data


class FiltrosArchivosSerializer(FiltrosSerializer):
    activo = serializers.ChoiceField(choices=["true", "false"], required=False,
                                     error_messages={"invalid_choice": "Usa true o false."})

    def validate_activo(self, valor):
        return valor == "true"
