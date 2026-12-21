import django.db.models.deletion
from django.db import migrations, models
from django.db.models.functions import Lower
from django.db.migrations.exceptions import IrreversibleError


def proteger_reversion(apps, schema_editor):
    if apps.get_model("negocios", "Negocio").objects.using(schema_editor.connection.alias).filter(matriz__isnull=False).exists():
        raise IrreversibleError("Hay sucursales registradas. No se puede quitar su relación con la matriz al revertir.")


class Migration(migrations.Migration):
    dependencies = [("negocios", "0001_initial")]
    operations = [
        migrations.AddField(model_name="negocio", name="matriz", field=models.ForeignKey(
            blank=True, null=True, on_delete=django.db.models.deletion.PROTECT,
            related_name="sucursales", to="negocios.negocio")),
        migrations.AddField(model_name="negocio", name="direccion", field=models.CharField(blank=True, default="", max_length=250)),
        migrations.AddField(model_name="negocio", name="clave_creacion", field=models.UUIDField(blank=True, editable=False, null=True)),
        migrations.AddField(model_name="negocio", name="huella_creacion", field=models.CharField(blank=True, default="", editable=False, max_length=64)),
        migrations.AddConstraint(model_name="negocio", constraint=models.CheckConstraint(
            condition=~models.Q(id=models.F("matriz_id")), name="negocio_no_es_su_matriz")),
        migrations.AddConstraint(model_name="negocio", constraint=models.UniqueConstraint(
            Lower("nombre"), "matriz", condition=models.Q(matriz__isnull=False), name="sucursal_nombre_unico_por_matriz")),
        migrations.AddConstraint(model_name="negocio", constraint=models.UniqueConstraint(
            fields=["matriz", "clave_creacion"], name="sucursal_clave_por_matriz")),
        migrations.RunPython(migrations.RunPython.noop, proteger_reversion),
    ]
