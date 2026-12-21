from django.db import migrations


def preparar(apps, schema_editor):
    db = schema_editor.connection.alias
    Permiso, Rol, Vinculo = (apps.get_model('accesos', name) for name in ('Permiso', 'Rol', 'RolPermiso'))
    for codigo in ('consultar_suscripcion', 'solicitar_suscripcion'):
        permiso, _ = Permiso.objects.using(db).get_or_create(codigo=codigo, defaults={'ambito': 'negocio'})
        if permiso.ambito != 'negocio':
            raise ValueError('Ámbito incompatible para los permisos de suscripción.')
        for rol in Rol.objects.using(db).filter(nombre='Administrador de negocio', predefinido=True, negocio__isnull=False, negocio__matriz__isnull=True):
            Vinculo.objects.using(db).get_or_create(rol=rol, permiso=permiso)


class Migration(migrations.Migration):
    dependencies = [('accesos', '0005_permisos_sucursales'), ('negocios', '0003_planes_membresia')]
    operations = [migrations.RunPython(preparar, migrations.RunPython.noop)]
