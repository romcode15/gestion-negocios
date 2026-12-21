from django.db import migrations


def preparar(apps, schema_editor):
    db = schema_editor.connection.alias
    Permiso = apps.get_model("accesos", "Permiso")
    Rol = apps.get_model("accesos", "Rol")
    RolPermiso = apps.get_model("accesos", "RolPermiso")
    for codigo in ("listar_sucursales", "crear_sucursal"):
        permiso, _ = Permiso.objects.using(db).get_or_create(codigo=codigo, defaults={"ambito": "negocio"})
        if permiso.ambito != "negocio":
            raise ValueError("El permiso de sucursales tiene un ámbito incompatible.")
        for rol in Rol.objects.using(db).filter(nombre="Administrador de negocio", predefinido=True,
                                               negocio__isnull=False, negocio__matriz__isnull=True).iterator():
            RolPermiso.objects.using(db).get_or_create(rol=rol, permiso=permiso)


class Migration(migrations.Migration):
    dependencies = [("accesos", "0004_permisos_fase4"), ("negocios", "0002_sucursales")]
    operations = [migrations.RunPython(preparar, migrations.RunPython.noop)]
