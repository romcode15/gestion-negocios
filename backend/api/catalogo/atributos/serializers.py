import re

from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from api.catalogo.categorias.serializers import BooleanoField, EntradaEstrictaSerializer, FiltrosSerializer, TextoField
from catalogo.modelos_fase4 import TIPOS_ATRIBUTO
from catalogo.models import AtributoCategoria
from catalogo.validacion import CODIGO_ATRIBUTO

from .services import actualizar_atributo, crear_atributo

_PATRON = re.compile(CODIGO_ATRIBUTO)


class CodigoAtributoField(TextoField):
    def __init__(self, **kwargs):
        super().__init__(max_length=50, **kwargs)

    def to_internal_value(self, data):
        codigo = super().to_internal_value(data)
        if not _PATRON.fullmatch(codigo):
            raise serializers.ValidationError("Usa minúsculas, números y guion bajo, iniciando con una letra.")
        return codigo


@extend_schema_field({"type": "string", "description": "Uno de: texto, decimal, booleano, seleccion."})
class TipoAtributoField(serializers.ChoiceField):
    def __init__(self, **kwargs):
        super().__init__(choices=[(t, t) for t in TIPOS_ATRIBUTO], **kwargs)

    def to_internal_value(self, data):
        if not isinstance(data, str):
            raise serializers.ValidationError("Selecciona texto, decimal, booleano o seleccion.")
        return super().to_internal_value(data)


class OpcionAtributoSerializer(serializers.Serializer):
    codigo = serializers.CharField()
    etiqueta = serializers.CharField()
    activo = serializers.BooleanField()


@extend_schema_field(OpcionAtributoSerializer(many=True))
class OpcionesField(serializers.Field):
    """Lista de 0–50 objetos `{codigo, etiqueta, activo}` estrictos, con errores planos por índice."""

    def to_internal_value(self, data):
        if not isinstance(data, list):
            raise serializers.ValidationError("Envía una lista de opciones.")
        errores, codigos, opciones = {}, set(), []
        if len(data) > 50:
            raise serializers.ValidationError("Incluye como máximo 50 opciones.")
        for i, opcion in enumerate(data):
            if not isinstance(opcion, dict):
                errores[str(i)] = ["Envía un objeto con codigo, etiqueta y activo."]
                continue
            for extra in sorted(set(opcion) - {"codigo", "etiqueta", "activo"}):
                errores[f"{i}.{extra}"] = ["Campo no permitido."]
            codigo, etiqueta, activo = opcion.get("codigo"), opcion.get("etiqueta"), opcion.get("activo")
            if not isinstance(codigo, str) or not _PATRON.fullmatch(codigo.strip()):
                errores[f"{i}.codigo"] = ["Usa un código en minúsculas que inicie con una letra."]
            elif codigo.strip() in codigos:
                errores[f"{i}.codigo"] = ["No repitas códigos de opción."]
            else:
                codigos.add(codigo.strip())
            if not isinstance(etiqueta, str) or not 1 <= len(etiqueta.strip()) <= 100:
                errores[f"{i}.etiqueta"] = ["La etiqueta debe tener entre 1 y 100 caracteres."]
            if type(activo) is not bool:
                errores[f"{i}.activo"] = ["Envía un booleano."]
            if not errores:
                opciones.append({"codigo": codigo.strip(), "etiqueta": etiqueta.strip(), "activo": activo})
        if errores:
            raise serializers.ValidationError(errores)
        if opciones and not any(o["activo"] for o in opciones):
            raise serializers.ValidationError("Mantén al menos una opción activa.")
        return opciones

    def to_representation(self, value):
        return value


class AtributoCategoriaSerializer(serializers.ModelSerializer):
    negocio_id = serializers.IntegerField(read_only=True)
    categoria_id = serializers.IntegerField(read_only=True)
    tipo = TipoAtributoField(read_only=True)
    opciones = OpcionAtributoSerializer(many=True, read_only=True)

    class Meta:
        model = AtributoCategoria
        fields = ["id", "negocio_id", "categoria_id", "codigo", "etiqueta", "tipo", "obligatorio", "activo", "opciones"]
        read_only_fields = fields


class AtributoOpcionSerializer(AtributoCategoriaSerializer):
    """Opciones para completar productos: definición activa con solo sus opciones activas."""

    opciones = serializers.SerializerMethodField()

    class Meta(AtributoCategoriaSerializer.Meta):
        pass

    def get_opciones(self, atributo) -> list[dict]:
        return [o for o in atributo.opciones if o["activo"]]


class EntradaAtributoSerializer(EntradaEstrictaSerializer):
    def validate(self, attrs):
        tipo = attrs.get("tipo", getattr(self.instance, "tipo", None))
        if "opciones" in attrs or "tipo" in attrs:
            opciones = attrs.get("opciones", [])
            if tipo == "seleccion" and not opciones and ("opciones" in attrs or self.instance is None):
                raise serializers.ValidationError({"opciones": ["Un atributo de selección requiere entre 1 y 50 opciones."]})
            if tipo != "seleccion" and opciones:
                raise serializers.ValidationError({"opciones": ["Solo los atributos de selección tienen opciones."]})
        return attrs

    def to_representation(self, instance):
        return AtributoCategoriaSerializer(instance, context=self.context).data


class CrearAtributoSerializer(EntradaAtributoSerializer):
    codigo = CodigoAtributoField()
    etiqueta = TextoField(max_length=100)
    tipo = TipoAtributoField()
    obligatorio = BooleanoField(required=False, default=False)
    opciones = OpcionesField(required=False, default=list)

    def create(self, validated_data):
        return crear_atributo(self.context["contexto_negocio"], self.context["categoria_id"], validated_data)


class ActualizarAtributoSerializer(EntradaAtributoSerializer):
    codigo = CodigoAtributoField(required=False)
    etiqueta = TextoField(max_length=100, required=False)
    tipo = TipoAtributoField(required=False)
    obligatorio = BooleanoField(required=False)
    activo = BooleanoField(required=False)
    opciones = OpcionesField(required=False)

    def update(self, instance, validated_data):
        return actualizar_atributo(self.context["contexto_negocio"], instance.categoria_id, instance.pk, validated_data)


class FiltrosAtributosSerializer(FiltrosSerializer):
    activo = serializers.ChoiceField(choices=["true", "false"], required=False,
                                     error_messages={"invalid_choice": "Usa true o false."})
    obligatorio = serializers.ChoiceField(choices=["true", "false"], required=False,
                                          error_messages={"invalid_choice": "Usa true o false."})
    tipo = serializers.ChoiceField(choices=list(TIPOS_ATRIBUTO), required=False)

    def validate_activo(self, valor):
        return valor == "true"

    def validate_obligatorio(self, valor):
        return valor == "true"


class FiltrosOpcionesAtributosSerializer(FiltrosSerializer):
    activo = serializers.ChoiceField(choices=["true"], required=False,
                                     error_messages={"invalid_choice": "Las opciones solo incluyen definiciones activas."})
