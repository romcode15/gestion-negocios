from django.db import migrations


def preparar_existentes(apps, schema_editor):
    db = schema_editor.connection.alias
    Configuracion = apps.get_model("catalogo", "ConfiguracionProductos")
    Negocio = apps.get_model("negocios", "Negocio")
    for negocio_id in Negocio.objects.using(db).values_list("pk", flat=True).iterator():
        Configuracion.objects.using(db).get_or_create(negocio_id=negocio_id)


class Migration(migrations.Migration):
    dependencies = [("catalogo", "0002_base_fase4")]
    operations = [migrations.RunPython(preparar_existentes, migrations.RunPython.noop)]
