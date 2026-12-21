"""Alta atómica de locales; el propietario accede por herencia, no por membresías copiadas."""
import json

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils.crypto import salted_hmac
from rest_framework.exceptions import APIException, PermissionDenied

from accesos.catalogo import ADMINISTRADOR_NEGOCIO
from accesos.models import Membresia
from accesos.services import preparar_administrador_negocio
from api.common.access import resolver_contexto_negocio
from api.plataforma.services import crear_usuario
from negocios.models import Negocio


class ConflictoSucursal(APIException):
    status_code = 409
    default_code = "conflict"
    default_detail = "La clave de creación ya se utilizó con otros datos."


def exigir_administrador_general(contexto):
    if contexto.negocio.matriz_id is not None or not (
        contexto.membresia.rol.predefinido and contexto.membresia.rol.nombre == ADMINISTRADOR_NEGOCIO
    ):
        raise PermissionDenied()


@transaction.atomic
def crear_sucursal(contexto, *, nombre, direccion, username, crear_cuenta, clave_operacion, password=None):
    matriz = Negocio.objects.select_for_update().get(pk=contexto.negocio.pk)
    contexto = resolver_contexto_negocio(contexto.membresia.usuario, matriz.pk, "crear_sucursal")
    exigir_administrador_general(contexto)
    datos = {"nombre": nombre, "direccion": direccion, "username": username,
             "crear_cuenta": crear_cuenta, "password": password}
    # HMAC distingue un cuerpo modificado sin guardar la contraseña ni un hash
    # rápido que permita comprobar candidatos sin la clave del servidor.
    huella = salted_hmac("sucursales.crear.v1", json.dumps(datos, sort_keys=True), algorithm="sha256").hexdigest()
    anterior = Negocio.objects.filter(matriz=matriz, clave_creacion=clave_operacion).first()
    if anterior:
        if anterior.huella_creacion != huella:
            raise ConflictoSucursal()
        return anterior
    if matriz.nombre.casefold() == nombre.casefold() or Negocio.objects.filter(matriz=matriz, nombre__iexact=nombre).exists():
        raise ValidationError({"nombre": ["Ya existe un local con ese nombre en este negocio."]})
    if crear_cuenta:
        administrador = crear_usuario(username, password)
    else:
        administrador = get_user_model().objects.select_for_update().filter(username=username, is_active=True).first()
        if administrador is None:
            raise ValidationError({"username": ["Selecciona una cuenta activa existente."]})
    sucursal = Negocio.objects.create(nombre=nombre, tipo=matriz.tipo, matriz=matriz, direccion=direccion,
                                      clave_creacion=clave_operacion, huella_creacion=huella)
    rol = preparar_administrador_negocio(sucursal)
    Membresia.objects.create(usuario=administrador, negocio=sucursal, rol=rol)
    return sucursal
