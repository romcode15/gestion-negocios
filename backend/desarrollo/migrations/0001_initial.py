from django.db import migrations, models


class Migration(migrations.Migration):
    initial = True
    dependencies = []
    operations = [
        migrations.CreateModel(
            name="CargaDesarrollo",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("clave", models.CharField(max_length=50, unique=True)),
                ("version", models.PositiveSmallIntegerField()),
                ("creado_en", models.DateTimeField(auto_now_add=True)),
                ("datos", models.JSONField()),
            ],
            options={"constraints": [models.CheckConstraint(condition=models.Q(version__gte=1), name="carga_desarrollo_version_positiva")]},
        ),
    ]
