"""Paso B5 (#124) del dataset: configuración por negocio y catálogos de marcas/fabricantes.

Se apoya en los IDs del manifiesto v1 y usa los servicios reales de la API con el
administrador de cada negocio. Un paso ya aplicado no escribe ni restaura ediciones.
"""
from django.contrib.auth import get_user_model
from django.core.management.base import CommandError
from rest_framework.exceptions import APIException, ValidationError

from api.catalogo.configuracion.services import actualizar_configuracion
from api.catalogo.fabricantes.services import actualizar_fabricante, crear_fabricante
from api.catalogo.marcas.services import actualizar_marca, crear_marca
from api.common.access import resolver_contexto_negocio
from catalogo.models import ConfiguracionProductos
from desarrollo.models import CargaDesarrollo
from desarrollo.services import CLAVE
from inventario.vencimientos import fecha_operacion
from negocios.models import Negocio

from .pasos import aplicar_paso

CLAVE_CATALOGOS = "gestion-negocios-demo-f4-catalogos-v1"

# Capacidades distintas por negocio, sin perfiles por tipo: cada negocio elige lo que usa.
# Las unidades solo se agregan; las de v1 (unidad, kg, litro) se conservan.
ESPECIFICACION = {
    "tienda": {
        "configuracion": {
            "unidades_habilitadas": ["unidad", "kg", "g", "litro", "ml"],
            "marcas": True, "presentaciones": True, "codigos_barras": True,
        },
        "marcas": ["Andina", "Del Valle", "Sol Naciente"],
        "marcas_inactivas": ["Marca Descontinuada"],
        "fabricantes": [],
        "fabricantes_inactivos": [],
    },
    "ferreteria": {
        "configuracion": {
            "unidades_habilitadas": ["unidad", "kg", "g", "litro", "m", "cm", "mm", "m2", "m3"],
            "marcas": True, "fabricantes": True, "atributos": True, "presentaciones": True,
            "codigos_barras": True, "imagenes": True,
        },
        # "Andina" se repite a propósito entre negocios para comprobar aislamiento.
        "marcas": ["Andina", "Fuerte", "Precisa"],
        "marcas_inactivas": [],
        "fabricantes": ["Metalúrgica del Norte", "Herramientas Unidas"],
        "fabricantes_inactivos": ["Fundición Antigua"],
    },
    "farmacia": {
        "configuracion": {
            "unidades_habilitadas": ["unidad", "g", "litro", "ml"],
            "fabricantes": True, "presentaciones": True, "codigos_barras": True, "imagenes": True,
            "documentos": True, "lotes": True, "vencimientos": True, "dias_alerta_vencimiento": 60,
        },
        "marcas": [],
        "marcas_inactivas": [],
        "fabricantes": ["Laboratorio Andino", "Laboratorio Pacífico"],
        "fabricantes_inactivos": ["Laboratorio Retirado"],
    },
}


def aplicar_catalogos():
    """Devuelve (datos del paso, creado). Repetirlo no escribe; requiere la carga v1."""
    return aplicar_paso(CLAVE_CATALOGOS, dependencias=[CLAVE], ejecutar=_ejecutar)


def _detener(tipo, motivo):
    raise CommandError(
        f"No se aplicó {CLAVE_CATALOGOS} en el negocio DEMO {tipo}: {motivo} "
        "No se modificó ningún dato; revisa la causa o usa una base local nueva.",
    )


def _contexto_admin(base, tipo):
    negocio = Negocio.objects.filter(pk=base["negocios"][tipo]["id"]).first()
    admin = get_user_model().objects.filter(pk=base["usuarios"][f"seed_admin_{tipo}"]).first()
    try:
        return resolver_contexto_negocio(admin, negocio.pk, "editar_configuracion_productos")
    except APIException:
        _detener(tipo, f"seed_admin_{tipo} ya no administra la configuración del negocio.")


def _ejecutar():
    base = CargaDesarrollo.objects.get(clave=CLAVE).datos
    referencias = {"catalogo.ConfiguracionProductos": [], "catalogo.Marca": [], "catalogo.Fabricante": []}
    for tipo, especificacion in ESPECIFICACION.items():
        contexto = _contexto_admin(base, tipo)
        configuracion = ConfiguracionProductos.objects.filter(negocio_id=contexto.negocio.pk).first()
        if configuracion is None:
            _detener(tipo, "falta su configuración de productos.")
        if configuracion.version != 0:
            # Respetar decisiones locales: no se sobrescribe una configuración ya editada.
            _detener(tipo, f"su configuración ya fue modificada localmente (versión {configuracion.version}).")
        try:
            configuracion = actualizar_configuracion(contexto, {"version_esperada": 0, **especificacion["configuracion"]})
            for crear, actualizar, nombres, inactivos, etiqueta in (
                (crear_marca, actualizar_marca, especificacion["marcas"], especificacion["marcas_inactivas"],
                 "catalogo.Marca"),
                (crear_fabricante, actualizar_fabricante, especificacion["fabricantes"],
                 especificacion["fabricantes_inactivos"], "catalogo.Fabricante"),
            ):
                for nombre in nombres + inactivos:
                    registro = crear(contexto, nombre=nombre)
                    if nombre in inactivos:
                        actualizar(contexto, registro.pk, {"activo": False})
                    referencias[etiqueta].append(registro.pk)
        except ValidationError as error:
            _detener(tipo, f"los datos locales no permiten el escenario ({error.detail}).")
        referencias["catalogo.ConfiguracionProductos"].append(configuracion.pk)
    return {"fecha_base": fecha_operacion().isoformat(), "referencias": referencias}
