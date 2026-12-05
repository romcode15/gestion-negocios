"""PATCH de configuración de productos (B5): versión, bloqueo exclusivo y validación con procedimiento."""
from django.db import transaction
from rest_framework.exceptions import APIException, ValidationError

from api.catalogo.revalidacion import contexto_actual
from catalogo.configuracion import bloquear_configuracion
from catalogo.modelos_fase4 import CAPACIDADES
from catalogo.models import ConfiguracionProductos, Producto
from catalogo.unidades import CODIGOS_UNIDAD

PERMISO_EDICION = "editar_configuracion_productos"
CAMPOS_EDITABLES = ("unidades_habilitadas", *CAPACIDADES, "dias_alerta_vencimiento")


class ConflictoConfiguracion(APIException):
    status_code = 409
    default_code = "conflict"
    default_detail = "La configuración cambió. Revisa los datos antes de confirmar."


def _plural(cantidad, singular, plural):
    return f"{cantidad} {singular if cantidad == 1 else plural}"


def _validar(negocio_id, final):
    """Reglas que dependen de otros registros; explican el procedimiento en lugar de convertir datos."""
    errores = {}
    if final["vencimientos"] and not final["lotes"]:
        errores["vencimientos"] = ["Para controlar vencimientos habilita también lotes."]
    productos = Producto.objects.filter(negocio_id=negocio_id)
    if not final["lotes"]:
        con_lotes = productos.filter(control_lotes=True).count()
        if con_lotes:
            errores["lotes"] = [
                f"No se puede deshabilitar: {_plural(con_lotes, 'producto conserva', 'productos conservan')} "
                "control de lotes. Su historial por lote no se convierte en stock sin identificar; para dejar "
                "de usar lotes en nuevas operaciones, desactiva esos productos y crea productos básicos.",
            ]
    if not final["vencimientos"]:
        con_vencimiento = productos.filter(control_vencimiento=True).count()
        if con_vencimiento:
            errores.setdefault("vencimientos", []).append(
                f"No se puede deshabilitar: {_plural(con_vencimiento, 'producto conserva', 'productos conservan')} "
                "control de vencimiento. Desactiva esos productos y crea productos básicos para nuevas operaciones.",
            )
    usadas = set(productos.values_list("unidad", flat=True))
    faltantes = [codigo for codigo in CODIGOS_UNIDAD if codigo in usadas - set(final["unidades_habilitadas"])]
    if faltantes:
        errores["unidades_habilitadas"] = [
            f"Conserva {', '.join(faltantes)}: hay productos con esa unidad base, incluidos los inactivos. "
            "Las unidades en uso no se pueden retirar porque interpretan su stock e historial.",
        ]
    if errores:
        raise ValidationError(errores)


@transaction.atomic
def actualizar_configuracion(contexto, datos):
    """`datos` incluye version_esperada. Un no-op conserva la versión; un cambio la incrementa una vez."""
    negocio_id = contexto.negocio.pk
    # Exclusivo: espera a que terminen las operaciones que leen la configuración y las bloquea mientras cambia.
    bloquear_configuracion(negocio_id, exclusiva=True)
    contexto = contexto_actual(contexto, PERMISO_EDICION)
    configuracion = ConfiguracionProductos.objects.select_for_update().filter(negocio_id=negocio_id).first()
    if configuracion is None:
        raise ValidationError({"non_field_errors": ["Falta preparar la configuración del negocio."]})
    if datos["version_esperada"] != configuracion.version:
        raise ConflictoConfiguracion()

    final = {campo: getattr(configuracion, campo) for campo in CAMPOS_EDITABLES}
    for campo in CAMPOS_EDITABLES:
        if campo in datos:
            final[campo] = datos[campo]
    # Orden canónico del catálogo cerrado: la misma selección en otro orden no es un cambio.
    final["unidades_habilitadas"] = [c for c in CODIGOS_UNIDAD if c in set(final["unidades_habilitadas"])]
    _validar(negocio_id, final)

    cambios = {campo: valor for campo, valor in final.items() if getattr(configuracion, campo) != valor}
    if cambios:
        for campo, valor in cambios.items():
            setattr(configuracion, campo, valor)
        configuracion.version += 1
        configuracion.save()
    contexto_actual(contexto, PERMISO_EDICION)
    return configuracion
