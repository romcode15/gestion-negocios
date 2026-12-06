from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from accesos.models import Membresia
from inventario.models import SaldoLote
from inventario.tests.test_lotes import crear, preparar_lotes
from inventario.vencimientos import fecha_operacion
from tests.support.api import crear_rol
from tests.support.factories import crear_dos_negocios


class LotesApiTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.a, cls.b = crear_dos_negocios()
        cls.p = preparar_lotes(cls.a.negocio)
        cls.ajeno = preparar_lotes(cls.b.negocio)
        hoy = fecha_operacion()
        cls.sin_fecha = crear(cls.p, "SIN")
        cls.vigente = crear(cls.p, "VIGENTE", hoy + timedelta(days=31))
        cls.vencido = crear(cls.p, "VENCIDO", hoy - timedelta(days=1))
        cls.proximo = crear(cls.p, "PROXIMO", hoy + timedelta(days=30))
        cls.lote_ajeno = crear(cls.ajeno, "SIN")
        # Preparación de lectura; la escritura conciliada se prueba en las primitivas.
        for lote in (cls.sin_fecha, cls.vencido):
            saldo = SaldoLote.objects.get(lote=lote)
            saldo.cantidad = Decimal("4")
            saldo.save()

    def cliente(self, *permisos):
        usuario = get_user_model().objects.create_user(username=f"operador-{'-'.join(permisos)}")
        rol = crear_rol(self.a.negocio, usuario.username, permisos)
        Membresia.objects.create(negocio=self.a.negocio, usuario=usuario, rol=rol)
        cliente = APIClient()
        cliente.force_authenticate(usuario)
        return cliente

    def url(self, producto=None, sufijo=""):
        return f"/api/v1/negocios/{self.a.negocio.pk}/productos/{(producto or self.p).pk}/lotes/{sufijo}"

    def test_permisos_minimos(self):
        for permiso in ("consultar_existencias", "registrar_entrada", "registrar_salida", "ajustar_inventario",
                        "transicionar_lotes"):
            with self.subTest(permiso=permiso):
                self.assertEqual(self.cliente(permiso).get(self.url()).status_code, 200)
        self.assertEqual(self.cliente("listar_productos").get(self.url()).status_code, 403)
        self.assertEqual(APIClient().get(self.url()).status_code, 403)

    def test_orden_paginacion_filtros_y_dto(self):
        cliente = self.cliente("consultar_existencias")
        pagina = cliente.get(self.url()).data
        self.assertEqual(pagina["count"], 4)
        ids = [fila["id"] for fila in pagina["results"]]
        ids += [fila["id"] for fila in cliente.get(self.url(), {"page": 2}).data["results"]]
        self.assertEqual(ids, [self.vencido.pk, self.proximo.pk, self.vigente.pk, self.sin_fecha.pk])
        self.assertEqual(
            {k: pagina["results"][0][k] for k in ("cantidad", "vendible", "estado", "version")},
            {"cantidad": "4.000", "vendible": "0.000", "estado": "vencido", "version": 0},
        )
        for estado, lote in [("vencido", self.vencido), ("proximo", self.proximo),
                             ("vigente", self.vigente), ("sin_fecha", self.sin_fecha)]:
            filas = cliente.get(self.url(), {"estado": estado}).data["results"]
            self.assertEqual([f["id"] for f in filas], [lote.pk], estado)
        self.assertEqual(cliente.get(self.url(), {"con_stock": "true"}).data["count"], 2)
        self.assertEqual(cliente.get(self.url(), {"con_stock": "false"}).data["count"], 2)
        self.assertEqual(cliente.get(self.url(), {"search": "prox"}).data["count"], 1)
        detalle = cliente.get(self.url(sufijo=f"{self.sin_fecha.pk}/")).data
        self.assertEqual((detalle["vendible"], detalle["producto_id"]), ("4.000", self.p.pk))
        for parametros in ({"estado": "otro"}, {"con_stock": "1"}, {"page_size": 10}):
            self.assertEqual(cliente.get(self.url(), parametros).status_code, 400, parametros)
        self.assertEqual(cliente.get(self.url(), {"page": 9}).status_code, 404)

    def test_referencias_ajenas_y_metodos(self):
        cliente = self.cliente("consultar_existencias")
        self.assertEqual(cliente.get(self.url(self.ajeno)).status_code, 404)
        self.assertEqual(cliente.get(self.url(sufijo=f"{self.lote_ajeno.pk}/")).status_code, 404)
        self.assertEqual(cliente.post(self.url(), {}).status_code, 405)
