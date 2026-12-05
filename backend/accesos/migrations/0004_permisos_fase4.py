from django.db import migrations


PERMISOS_FASE4 = (
    "consultar_configuracion_productos", "editar_configuracion_productos",
    "listar_marcas", "crear_marca", "editar_marca",
    "listar_fabricantes", "crear_fabricante", "editar_fabricante", "transicionar_lotes",
)


def preparar_permisos_fase4(apps, schema_editor):
    db = schema_editor.connection.alias
    Permiso = apps.get_model("accesos", "Permiso")
    Rol = apps.get_model("accesos", "Rol")
    RolPermiso = apps.get_model("accesos", "RolPermiso")
    ids = []
    for codigo in PERMISOS_FASE4:
        permiso, _ = Permiso.objects.using(db).get_or_create(codigo=codigo, defaults={"ambito": "negocio"})
        if permiso.ambito != "negocio":
            raise ValueError(f"El permiso {codigo} tiene un ámbito incompatible.")
        ids.append(permiso.pk)
    for rol_id in Rol.objects.using(db).filter(nombre="Administrador de negocio", predefinido=True, negocio__isnull=False).values_list("pk", flat=True).iterator():
        RolPermiso.objects.using(db).bulk_create([RolPermiso(rol_id=rol_id, permiso_id=p) for p in ids], ignore_conflicts=True)


class Migration(migrations.Migration):
    dependencies = [("accesos", "0003_permisos_fase3")]
    # No borrar permisos ya delegados al retroceder código.
    operations = [migrations.RunPython(preparar_permisos_fase4, migrations.RunPython.noop)]
