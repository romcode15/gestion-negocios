"""Alta y edición de clientes del local validado; no hay borrado, solo baja lógica."""
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from rest_framework.exceptions import NotFound, ValidationError

from api.catalogo.revalidacion import contexto_actual
from clientes.models import Cliente

DOCUMENTO_DUPLICADO = "Ya existe un cliente con ese documento en este negocio, incluso entre los inactivos."


def documento_en_uso(negocio_id, documento, *, excluir_id=None):
    documento = (documento or "").strip()
    if not documento:
        return False
    queryset = Cliente.objects.filter(negocio_id=negocio_id, documento__iexact=documento)
    if excluir_id is not None:
        queryset = queryset.exclude(pk=excluir_id)
    return queryset.exists()


def _guardar(cliente):
    try:
        with transaction.atomic():
            cliente.save()
    except (IntegrityError, DjangoValidationError) as error:
        if documento_en_uso(cliente.negocio_id, cliente.documento, excluir_id=cliente.pk):
            raise ValidationError({"documento": [DOCUMENTO_DUPLICADO]}) from error
        if isinstance(error, DjangoValidationError):
            raise ValidationError(error.message_dict if hasattr(error, "error_dict") else error.messages) from error
        raise
    return cliente


@transaction.atomic
def crear_cliente(contexto, datos):
    contexto = contexto_actual(contexto, "crear_cliente")
    if documento_en_uso(contexto.negocio.pk, datos.get("documento")):
        raise ValidationError({"documento": [DOCUMENTO_DUPLICADO]})
    return _guardar(Cliente(negocio=contexto.negocio, activo=True, **datos))


@transaction.atomic
def actualizar_cliente(contexto, cliente_id, datos):
    contexto = contexto_actual(contexto, "editar_cliente")
    cliente = Cliente.objects.select_for_update().filter(negocio_id=contexto.negocio.pk, pk=cliente_id).first()
    if cliente is None:
        raise NotFound()
    if "documento" in datos and documento_en_uso(cliente.negocio_id, datos["documento"], excluir_id=cliente.pk):
        raise ValidationError({"documento": [DOCUMENTO_DUPLICADO]})
    cambios = {campo: valor for campo, valor in datos.items() if getattr(cliente, campo) != valor}
    if cambios:
        for campo, valor in cambios.items():
            setattr(cliente, campo, valor)
        _guardar(cliente)
    return cliente
