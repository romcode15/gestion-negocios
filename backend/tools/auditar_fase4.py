"""Conciliación por lecturas independientes; no llama servicios que alteren inventario."""
import hashlib
import json
import os
from decimal import Decimal, ROUND_HALF_UP, localcontext


def _huella(datos):
    from django.core.serializers.json import DjangoJSONEncoder
    return hashlib.sha256(json.dumps(datos, cls=DjangoJSONEncoder, sort_keys=True,
                                    separators=(",", ":")).encode()).hexdigest()


def firma_v1(manifiesto):
    """Conservación de identidad/catálogo base, credenciales y toda la historia v1.

    Las políticas de producto y existencias pueden cambiar por las transiciones F4.
    Solo se devuelve una huella; nunca se imprimen contraseñas ni hashes de usuario.
    """
    from django.apps import apps
    negocios = list(manifiesto["negocios"].values())
    productos = [pk for n in negocios for pk in n["productos"].values()]
    ventas = [pk for n in negocios for pk in n["ventas"]]
    ids = [n["id"] for n in negocios]
    consultas = [
        ("catalogo.Producto", {"pk__in": productos}, ["id", "negocio_id", "categoria_id", "sku", "nombre", "unidad", "precio_venta"]),
        ("cuentas.Usuario", {"pk__in": list(manifiesto["usuarios"].values())}, ["id", "username", "password", "is_active"]),
        ("accesos.Membresia", {"negocio_id__in": ids}, None),
        ("accesos.Rol", {"negocio_id__in": ids}, None),
        ("accesos.RolPermiso", {"rol__negocio_id__in": ids}, None),
        ("ventas.Venta", {"pk__in": ventas}, None),
        ("ventas.DetalleVenta", {"venta_id__in": ventas}, None),
        ("ventas.AnulacionVenta", {"venta_id__in": ventas}, None),
        ("ventas.VinculoMovimientoVenta", {"detalle__venta_id__in": ventas}, None),
        ("inventario.MovimientoInventario", {"negocio_id__in": ids, "cantidad_operacion__isnull": True}, None),
    ]
    return _huella([list(apps.get_model(nombre).objects.filter(**filtro).order_by("pk").values(*(campos or [])))
                    for nombre, filtro, campos in consultas])


def firma_actual(manifiesto):
    """Detecta cualquier escritura del replay, incluida la restauración de ediciones/archivos."""
    from django.apps import apps
    from catalogo import archivos
    ids = [n["id"] for n in manifiesto["negocios"].values()]
    datos = []
    for app in ("catalogo", "inventario", "ventas", "accesos"):
        for modelo in apps.get_app_config(app).get_models():
            if any(f.name == "negocio" for f in modelo._meta.fields):
                datos.append([modelo._meta.label, list(modelo.objects.filter(negocio_id__in=ids).order_by("pk").values())])
    from cuentas.models import Usuario
    from desarrollo.models import CargaDesarrollo
    from accesos.models import RolPermiso
    datos.append(list(Usuario.objects.filter(pk__in=list(manifiesto["usuarios"].values())).order_by("pk").values()))
    datos.append(list(CargaDesarrollo.objects.order_by("pk").values()))
    datos.append(list(RolPermiso.objects.filter(rol__negocio_id__in=ids).order_by("pk").values()))
    # Contenido físico además de metadatos, sin registrar rutas ni bytes en la evidencia.
    archivos_estado = []
    for registro in apps.get_model("catalogo.ArchivoProducto").objects.filter(negocio_id__in=ids).order_by("pk"):
        ruta = archivos.ruta_absoluta(registro.archivo.name)
        assert ruta is not None and ruta.is_file(), f"Falta contenido privado del archivo {registro.pk}."
        digest = hashlib.sha256(ruta.read_bytes()).hexdigest()
        assert digest == registro.sha256, f"Contenido distinto del archivo {registro.pk}."
        archivos_estado.append((registro.pk, digest, ruta.stat().st_mtime_ns))
    return _huella([datos, archivos_estado])


def auditar_negocios(negocio_ids):
    from catalogo.models import Producto
    from inventario.models import AsignacionMovimientoLote, AsignacionTransicionLote, Existencia, MovimientoInventario, SaldoLote, TransicionLotes
    from ventas.models import Venta

    ids = list(negocio_ids)
    productos = list(Producto.objects.filter(negocio_id__in=ids).order_by("pk"))
    total_lotes = 0
    for producto in productos:
        existencia = Existencia.objects.get(negocio_id=producto.negocio_id, producto=producto)
        saldo = Decimal(0)
        movimientos = list(MovimientoInventario.objects.filter(producto=producto).order_by("creado_en", "pk"))
        for movimiento in movimientos:
            assert movimiento.negocio_id == producto.negocio_id
            assert movimiento.saldo_anterior == saldo, f"Cadena rota en movimiento {movimiento.pk}."
            saldo += movimiento.cantidad
            assert movimiento.saldo_posterior == saldo and saldo >= 0
            if movimiento.cantidad_operacion is not None:
                with localcontext() as precision:
                    precision.prec = 48
                    assert movimiento.cantidad_operacion * movimiento.factor_conversion == movimiento.cantidad
            asignaciones = list(AsignacionMovimientoLote.objects.filter(movimiento=movimiento))
            if asignaciones:
                assert sum(a.cantidad for a in asignaciones) == movimiento.cantidad
                assert all((a.negocio_id, a.producto_id) == (producto.negocio_id, producto.pk) for a in asignaciones)
        assert existencia.cantidad == saldo
        assert existencia.version == len(movimientos) + TransicionLotes.objects.filter(producto=producto).count()
        lotes = list(SaldoLote.objects.filter(producto=producto).select_related("lote"))
        total_lotes += len(lotes)
        if producto.control_lotes:
            assert sum((l.cantidad for l in lotes), Decimal(0)) == saldo
        else:
            assert not lotes
        for lote in lotes:
            iniciales = list(AsignacionTransicionLote.objects.filter(lote=lote.lote))
            cadena = list(AsignacionMovimientoLote.objects.filter(lote=lote.lote).order_by("movimiento__creado_en", "movimiento_id", "pk"))
            parcial = sum((a.cantidad for a in iniciales), Decimal(0))
            for asignacion in cadena:
                assert asignacion.saldo_anterior == parcial
                parcial += asignacion.cantidad
                assert asignacion.saldo_posterior == parcial and parcial >= 0
                if asignacion.origen_asignacion_id is not None:
                    origen = asignacion.origen_asignacion
                    assert (asignacion.lote_id, asignacion.cantidad) == (origen.lote_id, -origen.cantidad)
                    assert asignacion.movimiento.vinculo_venta.detalle_id == origen.movimiento.vinculo_venta.detalle_id
                assert asignacion.codigo == lote.lote.codigo and asignacion.fecha_vencimiento == lote.lote.fecha_vencimiento
            assert lote.cantidad == parcial and lote.version == len(iniciales) + len(cadena)
    ventas = list(Venta.objects.filter(negocio_id__in=ids).prefetch_related("detalles__vinculos_movimientos__movimiento"))
    with localcontext() as precision:
        precision.prec = 48
        for venta in ventas:
            total = Decimal(0)
            for detalle in venta.detalles.all():
                assert detalle.negocio_id == venta.negocio_id
                subtotal = (detalle.cantidad * detalle.precio_unitario).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                assert subtotal == detalle.subtotal
                total += subtotal
                vinculos = list(detalle.vinculos_movimientos.all())
                assert sorted(v.operacion for v in vinculos) == (["anulacion", "venta"] if venta.estado == "anulada" else ["venta"])
                base = detalle.cantidad if detalle.cantidad_base is None else detalle.cantidad_base
                for vinculo in vinculos:
                    assert vinculo.movimiento.cantidad == base * (1 if vinculo.operacion == "anulacion" else -1)
            assert venta.total == total
    return {"negocios": len(ids), "productos": len(productos), "lotes": total_lotes,
            "ventas": len(ventas), "anuladas": sum(v.estado == "anulada" for v in ventas)}


def repetir_sin_escrituras():
    from io import StringIO
    from django.core.management import call_command
    from django.db import connection

    escrituras = []
    def observar(execute, sql, params, many, context):
        if sql.lstrip().split(None, 1)[0].upper() in {"INSERT", "UPDATE", "DELETE", "TRUNCATE", "ALTER", "DROP", "CREATE"}:
            escrituras.append(True)
        return execute(sql, params, many, context)
    salida = StringIO()
    with connection.execute_wrapper(observar):
        call_command("seed_desarrollo", "--confirmar-desarrollo", "--ampliar-fase4", "--json", stdout=salida)
    if escrituras:
        raise AssertionError("El replay del seeder realizó escrituras SQL.")
    return json.loads(salida.getvalue())


if __name__ == "__main__":
    import argparse
    import django
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
    django.setup()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("accion", choices=["v1", "actual", "auditar", "repetir"])
    opciones = parser.parse_args()
    manifiesto = json.loads(os.environ["SEED_DESARROLLO_MANIFIESTO"])
    if opciones.accion == "repetir":
        resultado = repetir_sin_escrituras()
    elif opciones.accion == "auditar":
        resultado = auditar_negocios(n["id"] for n in manifiesto["negocios"].values())
        assert resultado == {"negocios": 3, "productos": 214, "lotes": 80, "ventas": 49, "anuladas": 13}, resultado
    else:
        resultado = {"firma": (firma_v1 if opciones.accion == "v1" else firma_actual)(manifiesto)}
    print(json.dumps(resultado))
