"""Verifica migraciones y tests en PostgreSQL temporal, sin usar la BD del .env."""

import argparse
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import textwrap
from urllib.error import URLError
from urllib.request import urlopen


def conservar_diagnostico(logfile):
    """Conserva el log local de PostgreSQL si falla una ejecución; no imprime su contenido."""
    if not logfile.is_file():
        return
    try:
        with tempfile.NamedTemporaryFile(prefix="gestion-postgres-error-", suffix=".log", delete=False) as destino:
            with logfile.open("rb") as origen:
                shutil.copyfileobj(origen, destino)
            nombre = destino.name
        print(f"Diagnóstico PostgreSQL local: {nombre}", file=sys.stderr, flush=True)
    except OSError:
        print("No se pudo conservar el diagnóstico PostgreSQL local.", file=sys.stderr, flush=True)


def verificar_seed_desarrollo(backend, env):
    """Verifica v1, amplía F4 y comprueba HTTP, conservación y replay en procesos separados."""
    frontend = backend.parent / "frontend"
    if not (frontend / "node_modules" / "jsdom").is_dir():
        raise RuntimeError("Ejecuta npm.cmd ci en frontend antes de verificar el seeder.")
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    env = dict(env, PYTHONIOENCODING="utf-8", INTEGRACION_API_URL=f"http://127.0.0.1:{port}",
               SEED_DESARROLLO_PASSWORD="Seed-" + secrets.token_urlsafe(24) + "!")
    command = [sys.executable, "manage.py", "seed_desarrollo", "--confirmar-desarrollo", "--json"]
    first = subprocess.run(command, cwd=backend, env=env, check=True, capture_output=True, encoding="utf-8")
    manifest = json.loads(first.stdout)
    repeated_env = {key: value for key, value in env.items() if key != "SEED_DESARROLLO_PASSWORD"}
    repeated = subprocess.run(command, cwd=backend, env=repeated_env, check=True, capture_output=True, encoding="utf-8")
    if json.loads(repeated.stdout) != manifest:
        raise RuntimeError("La repetición del seeder cambió el manifiesto.")
    env["SEED_DESARROLLO_MANIFIESTO"] = json.dumps(manifest)
    process = subprocess.Popen(
        [sys.executable, "manage.py", "runserver", f"127.0.0.1:{port}", "--noreload"],
        cwd=backend, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    try:
        deadline = time.monotonic() + 20
        while True:
            try:
                with urlopen(env["INTEGRACION_API_URL"] + "/api/v1/auth/csrf/", timeout=1):
                    break
            except (URLError, TimeoutError):
                if process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError("Django temporal no respondió para el seeder.")
                time.sleep(0.1)
        subprocess.run(["node", "tests/verificar-seed-http.mjs"], cwd=frontend, env=env, check=True)
        def auditoria(accion):
            salida = subprocess.run([sys.executable, "-m", "tools.auditar_fase4", accion],
                                    cwd=backend, env=env, check=True, capture_output=True, encoding="utf-8")
            return json.loads(salida.stdout)

        v1 = auditoria("v1")
        ampliacion = subprocess.run([*command, "--ampliar-fase4"], cwd=backend, env=env,
                                   check=True, capture_output=True, encoding="utf-8")
        ampliado = json.loads(ampliacion.stdout)
        if any(not paso["aplicado_ahora"] for paso in ampliado["ampliaciones"].values()):
            raise RuntimeError("La primera ampliación F4 no ejecutó sus cuatro pasos.")
        if auditoria("v1") != v1:
            raise RuntimeError("La ampliación modificó el catálogo, credenciales, roles o historia v1.")
        env["SEED_DESARROLLO_MANIFIESTO"] = json.dumps(ampliado)
        subprocess.run(["node", "tests/verificar-seed-http.mjs"], cwd=frontend, env=env, check=True)
        resumen = auditoria("auditar")
        antes = auditoria("actual")
        env_replay = {k: v for k, v in env.items() if k != "SEED_DESARROLLO_PASSWORD"}
        replay = subprocess.run([sys.executable, "-m", "tools.auditar_fase4", "repetir"], cwd=backend, env=env_replay,
                               check=True, capture_output=True, encoding="utf-8")
        repetido = json.loads(replay.stdout)
        if any(p["aplicado_ahora"] for p in repetido["ampliaciones"].values()):
            raise RuntimeError("El replay F4 volvió a ejecutar un paso.")
        def sin_estado(datos):
            return {**datos, "ampliaciones": {k: {c: v for c, v in p.items() if c != "aplicado_ahora"}
                                             for k, p in datos["ampliaciones"].items()}}
        if sin_estado(ampliado) != sin_estado(repetido) or auditoria("actual") != antes:
            raise RuntimeError("El replay F4 alteró sus IDs, ediciones, credenciales, historial o archivos.")
        print("OK cierre F4: " + json.dumps(resumen) + "; v1 preservado y replay sin escrituras ni restauraciones.", flush=True)
    finally:
        process.terminate()
        process.wait(timeout=15)


def verificar_frontend(backend, env, revision_visual=False, solo_cierre_f4=False):
    """Ejecuta los formularios React contra Django y el PostgreSQL temporal."""
    frontend = backend.parent / "frontend"
    if not (frontend / "node_modules" / "jsdom").is_dir():
        raise RuntimeError("Ejecuta npm.cmd ci en frontend antes de la integración.")
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    env = dict(env, INTEGRACION_API_URL=f"http://127.0.0.1:{port}",
               INTEGRACION_PASSWORD=os.environ.get("INTEGRACION_PASSWORD") or "Pruebas-" + secrets.token_urlsafe(24) + "!")
    if revision_visual and not os.environ.get("INTEGRACION_PASSWORD"):
        raise RuntimeError("Para revisión visual define INTEGRACION_PASSWORD en tu terminal, sin publicarla.")
    bootstrap = (
        "import os, django; os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings'); django.setup(); "
        "from django.contrib.auth import get_user_model; from accesos.services import asignar_superadministrador; "
        "usuario = get_user_model().objects.create_user(username='integracion_plataforma', "
        "password=os.environ['INTEGRACION_PASSWORD']); asignar_superadministrador(usuario)"
    )
    subprocess.run([sys.executable, "-c", bootstrap], cwd=backend, env=env, check=True)
    process = subprocess.Popen(
        [sys.executable, "manage.py", "runserver", f"127.0.0.1:{port}", "--noreload"],
        cwd=backend, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    try:
        deadline = time.monotonic() + 20
        while True:
            try:
                with urlopen(env["INTEGRACION_API_URL"] + "/api/v1/auth/csrf/", timeout=1):
                    break
            except (URLError, TimeoutError):
                if process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError("Django temporal no respondió para la integración.")
                time.sleep(0.1)
        if not solo_cierre_f4:
            subprocess.run(["node", "tests/verificar-integracion.mjs"], cwd=frontend, env=env, check=True)
            # Otra conexión/proceso verifica lo persistido, además de las respuestas
            # de la API. No prepara saldos ni modifica el resultado de los formularios.
            persistencia = """
    import os
    os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')
    import django
    django.setup()
    from decimal import Decimal
    from catalogo.models import Categoria, Producto
    from inventario.models import Existencia, MovimientoInventario
    assert Categoria.objects.filter(descripcion='Edición persistida F3').exists()
    principal = Producto.objects.get(sku='HTTP-ARROZ', nombre='Arroz HTTP')
    assert principal.precio_venta == Decimal('13.20')
    assert Existencia.objects.get(producto=principal).cantidad == Decimal('8.000')
    assert Producto.objects.filter(sku='SOLO-CREAR', nombre='Producto mínimo F3').exists()
    for saldo in Existencia.objects.select_related('producto'):
        movimientos = list(MovimientoInventario.objects.filter(
            negocio_id=saldo.negocio_id, producto_id=saldo.producto_id).order_by('creado_en', 'id'))
        anterior = Decimal('0.000')
        for movimiento in movimientos:
            assert movimiento.saldo_anterior == anterior
            assert movimiento.saldo_posterior == anterior + movimiento.cantidad
            anterior = movimiento.saldo_posterior
        assert saldo.cantidad == anterior and saldo.version == len(movimientos)
    assert MovimientoInventario.objects.filter(motivo='Respuesta perdida F3').count() == 1
    assert MovimientoInventario.objects.filter(motivo='Envío único F3').count() == 1
    assert not MovimientoInventario.objects.filter(motivo='Salida insuficiente HTTP').exists()
    from ventas.models import Venta, AnulacionVenta, VinculoMovimientoVenta
    from decimal import ROUND_HALF_UP
    assert Venta.objects.count() == 6
    assert AnulacionVenta.objects.count() == 5
    assert Venta.objects.filter(estado='confirmada').count() == 1
    assert VinculoMovimientoVenta.objects.count() == 13
    assert AnulacionVenta.objects.filter(motivo='Anulación perdida ventas F3').count() == 1
    assert AnulacionVenta.objects.filter(motivo='Envío único anulación ventas F3').count() == 1
    for venta in Venta.objects.prefetch_related('detalles'):
        total = Decimal('0.00')
        for detalle in venta.detalles.all():
            assert detalle.subtotal == (detalle.cantidad * detalle.precio_unitario).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
            total += detalle.subtotal
            assert detalle.vinculos_movimientos.filter(operacion='venta').count() == 1
            assert detalle.vinculos_movimientos.filter(operacion='anulacion').count() == (1 if venta.estado == 'anulada' else 0)
            for vinculo in detalle.vinculos_movimientos.select_related('movimiento'):
                assert vinculo.movimiento.negocio_id == venta.negocio_id == detalle.negocio_id
                assert vinculo.movimiento.producto_id == detalle.producto_id
                assert vinculo.movimiento.cantidad == (-detalle.cantidad if vinculo.operacion == 'venta' else detalle.cantidad)
        assert venta.total == total
    primera = Venta.objects.order_by('id').first()
    assert primera.total == Decimal('0.02') and primera.detalles.count() == 2
    assert all(d.precio_unitario == Decimal('0.04') and d.subtotal == Decimal('0.01') for d in primera.detalles.all())
    assert Existencia.objects.get(producto__sku='V3-A', producto__nombre='Venta F3 A').cantidad == Decimal('2.000')
    assert Existencia.objects.get(producto__sku='V3-B').cantidad == Decimal('1.875')
    assert Existencia.objects.get(producto__nombre='Producto homónimo de otro negocio').cantidad == 0
    print('OK PostgreSQL ventas: 6 ventas, 5 anulaciones, HALF_UP, snapshots, 13 vínculos únicos, saldos/versiones y commits tardíos conciliados.')
    print('OK PostgreSQL: persistencia de formularios, conciliación completa, versiones y ausencia de duplicados/cambios parciales.')
    """
            subprocess.run([sys.executable, "-c", textwrap.dedent(persistencia)], cwd=backend, env=env, check=True)
        # El cierre F4 corre después de conciliar F1–F3: sus ventas y
        # transiciones no alteran los conteos específicos de las regresiones.
        subprocess.run(["node", "tests/verificar-integracion.mjs"], cwd=frontend,
                       env=dict(env, INTEGRACION_SOLO_FASE4="1"), check=True)
        cierre_f4 = """
import os
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')
import django
django.setup()
from decimal import Decimal
from catalogo.models import Producto, ArchivoProducto
from inventario.models import Existencia, MovimientoInventario, TransicionLotes, SaldoLote
from ventas.models import Venta
negocio = Producto.objects.get(sku='CIERRE-135-HIST').negocio
ventas = Venta.objects.filter(negocio=negocio)
assert ventas.count() == 2 and not ventas.exclude(estado='anulada').exists()
trazada = ventas.get(observaciones='Cierre 135 trazada')
linea = trazada.detalles.get()
assert (linea.cantidad, linea.cantidad_base, linea.subtotal, trazada.total) == (Decimal('.500'), Decimal('6.000'), Decimal('.70'), Decimal('.70'))
salida = linea.vinculos_movimientos.get(operacion='venta').movimiento
entrada = linea.vinculos_movimientos.get(operacion='anulacion').movimiento
assert salida.asignaciones_lote.get().codigo == '135-ORIGEN'
assert entrada.asignaciones_lote.get().origen_asignacion_id == salida.asignaciones_lote.get().pk
historica = ventas.get(observaciones='Cierre 135 histórica')
devolucion = historica.detalles.get().vinculos_movimientos.get(operacion='anulacion').movimiento.asignaciones_lote.get()
assert devolucion.devolucion_historica and devolucion.codigo == '135-HIST-3'
assert ArchivoProducto.objects.filter(negocio=negocio, nombre_original='cierre135.png').count() == 1
for saldo in Existencia.objects.filter(negocio=negocio).select_related('producto'):
    movs = list(MovimientoInventario.objects.filter(producto=saldo.producto).order_by('creado_en', 'id'))
    assert saldo.cantidad == sum((m.cantidad for m in movs), Decimal('0'))
    assert saldo.version == len(movs) + TransicionLotes.objects.filter(producto=saldo.producto).count()
    if saldo.producto.control_lotes:
        assert sum((s.cantidad for s in SaldoLote.objects.filter(lote__producto=saldo.producto)), Decimal('0')) == saldo.cantidad
assert Existencia.objects.get(producto__sku='CIERRE-135-HIST').cantidad == Decimal('7.000')
print('OK PostgreSQL cierre F4: 2 ventas/2 anulaciones, .5 caja/6 bases, lotes originales/históricos, archivos únicos y saldos/versiones conciliados desde otra conexión.')
"""
        subprocess.run([sys.executable, "-c", cierre_f4], cwd=backend, env=env, check=True)
        if revision_visual:
            with socket.socket() as probe:
                probe.bind(("127.0.0.1", 0))
                vite_port = probe.getsockname()[1]
            vite_script = """
import { createServer } from 'vite';
const server = await createServer({ envDir: false, server: {
  host: '127.0.0.1', port: Number(process.env.INTEGRACION_VISUAL_PORT), strictPort: true,
  proxy: { '/api': { target: process.env.INTEGRACION_API_URL, changeOrigin: false } }
}});
await server.listen();
"""
            visual_env = dict(env, INTEGRACION_VISUAL_PORT=str(vite_port))
            vite = subprocess.Popen(["node", "--input-type=module", "-e", vite_script],
                                    cwd=frontend, env=visual_env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            try:
                deadline = time.monotonic() + 20
                while True:
                    try:
                        with urlopen(f"http://127.0.0.1:{vite_port}", timeout=1):
                            break
                    except (URLError, TimeoutError):
                        if vite.poll() is not None or time.monotonic() >= deadline:
                            raise RuntimeError("Vite temporal no respondió para la revisión visual.")
                        time.sleep(0.1)
                print(f"Revisión visual HTTP: http://127.0.0.1:{vite_port}", flush=True)
                print("Cuenta temporal: integracion_admin. Usa la contraseña de tu variable INTEGRACION_PASSWORD.", flush=True)
                input("Pulsa Enter al terminar para detener Vite/Django y eliminar la base temporal. ")
            finally:
                vite.terminate()
                vite.wait(timeout=15)
    finally:
        process.terminate()
        process.wait(timeout=15)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pg-bin", type=Path, help="Directorio de initdb, pg_ctl y psql.")
    parser.add_argument("--integracion-frontend", action="store_true",
                        help="Después de los tests, probar los formularios React con HTTP real.")
    parser.add_argument("--revision-visual", action="store_true",
                        help="Con --integracion-frontend, mantener Vite/Django temporal para revisión en navegador.")
    parser.add_argument("--seed-desarrollo", action="store_true",
                        help="Verificar v1 y F4 (80 lotes), conservación, replay y cliente HTTP del frontend.")
    parser.add_argument("--procesos", type=int, default=1,
                        help="Procesos Django para la suite (1–8); cada proceso usa su propia base temporal.")
    parser.add_argument("test_labels", nargs="*",
                        help="Etiquetas Django opcionales; sin etiquetas se ejecuta toda la suite.")
    parser.add_argument("--solo-cierre-frontend-f4", action="store_true", help="Acotar las pantallas HTTP al cierre F4; requiere --integracion-frontend.")
    options = parser.parse_args()
    if options.solo_cierre_frontend_f4 and not options.integracion_frontend:
        parser.error("--solo-cierre-frontend-f4 requiere --integracion-frontend.")
    if not 1 <= options.procesos <= 8:
        parser.error("--procesos debe estar entre 1 y 8.")
    if options.revision_visual and not options.integracion_frontend:
        parser.error("--revision-visual requiere --integracion-frontend.")
    suffix = ".exe" if os.name == "nt" else ""
    executable = shutil.which("initdb")
    pg_bin = options.pg_bin or (Path(executable).parent if executable else Path("C:/Program Files/PostgreSQL/18/bin"))
    for name in ("initdb", "pg_ctl", "psql"):
        if not (pg_bin / (name + suffix)).is_file():
            parser.error(f"No se encontró {name}. Indica --pg-bin con el directorio de PostgreSQL.")

    backend = Path(__file__).resolve().parents[1]
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]

    # Solo se elimina el directorio temporal creado por esta ejecución.
    with tempfile.TemporaryDirectory(prefix="gestion-pruebas-postgres-") as temporary:
        folder = Path(temporary)
        data = folder / "data"
        logfile = folder / "postgres.log"
        password = secrets.token_urlsafe(32)
        password_file = folder / "password"
        password_file.write_text(password, encoding="utf-8")
        env = os.environ.copy()
        env.update({
            "DJANGO_SECRET_KEY": secrets.token_urlsafe(48),
            "DB_NAME": "verificacion_fase1",
            "DB_USER": "pruebas_locales",
            "DB_PASSWORD": password,
            "DB_HOST": "127.0.0.1",
            "DB_PORT": str(port),
            "PGPASSWORD": password,
            "DJANGO_PRIVATE_MEDIA_ROOT": str(folder / "private-media"),
            "PYTHONIOENCODING": "utf-8",
        })

        def pg(name, *args):
            return subprocess.run([str(pg_bin / (name + suffix)), *map(str, args)], env=env, check=True)

        def django(*args):
            subprocess.run([sys.executable, "manage.py", *args], cwd=backend, env=env, check=True)

        def checkpoint():
            pg("psql", "-h", env["DB_HOST"], "-p", port, "-U", env["DB_USER"],
               "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", "CHECKPOINT")

        started = False
        try:
            pg("initdb", "-D", data, "-U", env["DB_USER"], "--auth=scram-sha-256",
               "--pwfile", password_file, "--encoding=UTF8", "--locale=C")
            password_file.unlink()
            pg("pg_ctl", "-D", data, "-l", logfile, "-o", f"-h 127.0.0.1 -p {port}", "-w", "start")
            started = True
            pg("psql", "-h", env["DB_HOST"], "-p", port, "-U", env["DB_USER"],
               "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", "CREATE DATABASE verificacion_fase1")
            django("check")
            django("migrate", "--noinput")
            django("makemigrations", "--check", "--dry-run")
            django("spectacular", "--validate", "--fail-on-warn", "--file", str(folder / "openapi.yaml"))
            # La instancia completa se elimina en finally. Evitar un DROP DATABASE
            # redundante de Django en medio del flujo, conservando fsync y una
            # comprobación explícita del checkpoint antes de seguir con HTTP.
            django("test", *options.test_labels, "--noinput", "--keepdb", "--parallel", str(options.procesos), "--verbosity", "2")
            checkpoint()
            if options.integracion_frontend:
                verificar_frontend(backend, env, options.revision_visual, options.solo_cierre_frontend_f4)
            # Después de la conciliación F1–F3, que espera solo sus propias ventas.
            if options.seed_desarrollo:
                verificar_seed_desarrollo(backend, env)
            checkpoint()
        finally:
            fallo = sys.exc_info()[0] is not None
            try:
                # Si start falla después de arrancar, detener también ese proceso.
                if started or (data / "postmaster.pid").exists():
                    pg("pg_ctl", "-D", data, "-m", "fast", "-w", "stop")
            except BaseException:
                fallo = True
                raise
            finally:
                if fallo:
                    conservar_diagnostico(logfile)


if __name__ == "__main__":
    main()
