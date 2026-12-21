from django.db import migrations

CODIGOS = ("listar_clientes", "crear_cliente", "editar_cliente")
ADMINISTRADORES = ("Administrador de negocio", "Administrador de sucursal")


def preparar(apps, schema_editor):
    db = schema_editor.connection.alias
    Permiso, Rol, Vinculo = (apps.get_model("accesos", name) for name in ("Permiso", "Rol", "RolPermiso"))
    for codigo in CODIGOS:
        permiso, _ = Permiso.objects.using(db).get_or_create(codigo=codigo, defaults={"ambito": "negocio"})
        if permiso.ambito != "negocio":
            raise ValueError("Ámbito incompatible para los permisos de clientes.")
        # Clientes no es gestión de la matriz: lo reciben administradores de principal y de sucursal.
        for rol in Rol.objects.using(db).filter(nombre__in=ADMINISTRADORES, predefinido=True, negocio__isnull=False).iterator():
            Vinculo.objects.using(db).get_or_create(rol=rol, permiso=permiso)


class Migration(migrations.Migration):
    dependencies = [("accesos", "0006_permisos_planes")]
    operations = [migrations.RunPython(preparar, migrations.RunPython.noop)]
