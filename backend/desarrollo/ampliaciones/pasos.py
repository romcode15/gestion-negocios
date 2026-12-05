from django.core.management.base import CommandError
from django.db import connection, transaction

from desarrollo.models import CargaDesarrollo
from desarrollo.services import CLAVE, _LOCK, _referencias_presentes


def _comprobar_referencias(datos):
    from django.apps import apps
    referencias = datos.get("referencias")
    if not isinstance(referencias, dict):
        raise CommandError("El paso requiere referencias por etiqueta app.Model e IDs.")
    for etiqueta, ids in referencias.items():
        try:
            modelo = apps.get_model(etiqueta)
        except (LookupError, ValueError) as error:
            raise CommandError("Referencia de modelo inválida en el manifiesto del paso.") from error
        if not isinstance(ids, list) or any(type(pk) is not int or pk <= 0 for pk in ids) or len(ids) != len(set(ids)):
            raise CommandError("Las referencias deben contener IDs positivos sin duplicar.")
        if modelo.objects.filter(pk__in=ids).count() != len(ids):
            raise CommandError("El paso contiene referencias eliminadas; no se reconstruirá ni sobrescribirá.")


@transaction.atomic
def aplicar_paso(clave, *, dependencias, ejecutar):
    if connection.vendor != "postgresql":
        raise CommandError("Las ampliaciones requieren PostgreSQL.")
    if not isinstance(clave, str) or not clave.startswith("gestion-negocios-demo-f4-") or not 1 <= len(clave) <= 50:
        raise CommandError("Usa una clave F4 versionada de hasta 50 caracteres.")
    if not isinstance(dependencias, (list, tuple)) or any(type(d) is not str for d in dependencias) or CLAVE not in dependencias or clave in dependencias or len(dependencias) != len(set(dependencias)):
        raise CommandError("Declara la base v1 y dependencias anteriores del paso.")
    with connection.cursor() as cursor:
        cursor.execute("SELECT pg_advisory_xact_lock(%s)", [_LOCK])
    for requerida in dependencias:
        carga = CargaDesarrollo.objects.filter(clave=requerida, version=1).first()
        if carga is None:
            raise CommandError(f"Falta la carga requerida {requerida}.")
        if requerida == CLAVE:
            _referencias_presentes(carga.datos)
        else:
            _comprobar_referencias(carga.datos)
    existente = CargaDesarrollo.objects.filter(clave=clave).first()
    if existente:
        if existente.version != 1:
            raise CommandError("Versión incompatible del paso.")
        _comprobar_referencias(existente.datos)
        return existente.datos, False
    datos = ejecutar()
    if not isinstance(datos, dict) or set(datos) != {"fecha_base", "referencias"} or not isinstance(datos.get("fecha_base"), str):
        raise CommandError("El callback debe devolver fecha_base y referencias, sin secretos.")
    from datetime import date
    try:
        date.fromisoformat(datos["fecha_base"])
    except ValueError as error:
        raise CommandError("fecha_base debe ser una fecha ISO válida.") from error
    _comprobar_referencias(datos)
    CargaDesarrollo.objects.create(clave=clave, version=1, datos=datos)
    return datos, True
