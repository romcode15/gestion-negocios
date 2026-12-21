from django.db.models import F, Q

from accesos.models import Membresia
from accesos.catalogo import ADMINISTRADOR_NEGOCIO, ADMINISTRADOR_SUCURSAL, PERMISOS_GESTION_SUCURSALES
from api.common.access import permisos_globales
from negocios.models import Negocio


def datos_sesion(usuario):
    negocios, generales = {}, {}
    membresias = Membresia.objects.select_related("negocio__matriz", "rol").prefetch_related(
        "rol__permisos_asignados__permiso",
    ).filter(usuario=usuario, usuario__is_active=True, activo=True, negocio__activo=True,
             rol__negocio_id=F("negocio_id")).filter(
                 Q(negocio__matriz__isnull=True) | Q(negocio__matriz__activo=True),
             ).order_by("negocio_id")

    def agregar(negocio, rol, heredado=False, limite=None):
        codigos = {r.permiso.codigo for r in rol.permisos_asignados.all() if r.permiso.ambito == "negocio"}
        if limite is not None:
            codigos &= limite
        if negocio.matriz_id or not (rol.predefinido and rol.nombre == ADMINISTRADOR_NEGOCIO):
            codigos -= PERMISOS_GESTION_SUCURSALES
        negocios[negocio.pk] = {
            "id": negocio.pk, "nombre": negocio.nombre, "rol_id": rol.pk, "permisos": sorted(codigos),
            "matriz_id": negocio.matriz_id, "matriz_nombre": negocio.matriz.nombre if negocio.matriz_id else None,
            "acceso_heredado": heredado,
        }

    for membresia in membresias:
        agregar(membresia.negocio, membresia.rol)
        if membresia.negocio.matriz_id is None and membresia.rol.predefinido and membresia.rol.nombre == ADMINISTRADOR_NEGOCIO:
            generales[membresia.negocio_id] = set(negocios[membresia.negocio_id]["permisos"])
    sucursales = Negocio.objects.select_related("matriz").prefetch_related("roles__permisos_asignados__permiso").filter(
        matriz_id__in=generales, activo=True, matriz__activo=True,
    )
    for sucursal in sucursales:
        rol = next((r for r in sucursal.roles.all() if r.predefinido and r.nombre == ADMINISTRADOR_SUCURSAL), None)
        if rol:
            agregar(sucursal, rol, True, generales[sucursal.matriz_id])
    return {"usuario": usuario, "permisos_globales": sorted(permisos_globales(usuario)),
            "negocios": [negocios[pk] for pk in sorted(negocios)]}
