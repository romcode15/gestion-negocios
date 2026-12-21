from django.db import migrations


def preparar(apps, schema_editor):
    Plan = apps.get_model('negocios', 'PlanMembresia')
    planes = [
        ('basico', 'Básico', '20.00', 'Para comenzar a organizar tu negocio.', ['Catálogo de productos y categorías', 'Registro y consulta de ventas', 'Control de inventario', 'Equipo y roles de acceso']),
        ('pro', 'Pro', '40.00', 'Para coordinar tu operación diaria y varios locales.', ['Todo lo incluido en Básico', 'Administración de sucursales', 'Control de lotes y vencimientos', 'Alertas de existencias y trazabilidad de ventas']),
        ('empresa', 'Empresa', '80.00', 'Para organizar una operación con más equipos y locales.', ['Todo lo incluido en Pro', 'Configuración avanzada del catálogo', 'Atributos y presentaciones de productos', 'Archivos e imágenes privados por producto']),
    ]
    for codigo, nombre, precio, descripcion, beneficios in planes:
        Plan.objects.using(schema_editor.connection.alias).get_or_create(codigo=codigo, defaults={'nombre': nombre, 'precio_mensual': precio, 'descripcion': descripcion, 'beneficios': beneficios, 'moneda': 'USD', 'activo': True})


class Migration(migrations.Migration):
    dependencies = [('negocios', '0003_planes_membresia')]
    operations = [migrations.RunPython(preparar, migrations.RunPython.noop)]
