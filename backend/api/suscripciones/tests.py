from django.test import TestCase
from rest_framework.test import APIClient
from accesos.models import Membresia, Rol
from accesos.services import preparar_administrador_negocio
from negocios.models import Negocio
from negocios.planes import PlanMembresia, SolicitudPlan
from tests.support.factories import crear_dos_negocios


class SuscripcionesTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.a, cls.b = crear_dos_negocios()

    def setUp(self):
        self.client = APIClient(enforce_csrf_checks=True)
        self.client.force_login(self.a.administrador)
        self.client.get('/api/v1/auth/csrf/')
        self.csrf = {'HTTP_X_CSRFTOKEN': self.client.cookies['csrftoken'].value}
        self.url = f'/api/v1/negocios/{self.a.negocio.pk}/suscripcion/'

    def pedir(self, body):
        return self.client.post(self.url, body, format='json', **self.csrf)

    def test_planes_reales_precios_decimales_y_beneficios(self):
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual([plan['precio_mensual'] for plan in response.data['planes']], ['20.00', '40.00', '80.00'])
        self.assertTrue(all(plan['moneda'] == 'USD' and plan['beneficios'] for plan in response.data['planes']))
        self.assertIsNone(response.data['solicitud'])

    def test_solicitud_persistida_repetible_y_reemplazo_con_historial(self):
        pro = PlanMembresia.objects.get(codigo='pro')
        response = self.pedir({'plan_id': pro.pk})
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data['estado'], 'pendiente')
        self.assertEqual(self.pedir({'plan_id': pro.pk}).data['id'], response.data['id'])
        self.assertEqual(SolicitudPlan.objects.count(), 1)
        empresa = PlanMembresia.objects.get(codigo='empresa')
        self.assertEqual(self.pedir({'plan_id': empresa.pk}).status_code, 201)
        self.assertEqual(SolicitudPlan.objects.filter(estado='pendiente').count(), 1)
        self.assertEqual(SolicitudPlan.objects.filter(estado='reemplazada').count(), 1)
        self.assertEqual(self.client.get(self.url).data['solicitud']['plan']['id'], empresa.pk)

    def test_invalido_o_sin_csrf_no_escribe(self):
        plan = PlanMembresia.objects.get(codigo='pro')
        for body in ({}, {'plan_id': 0}, {'plan_id': plan.pk, 'pagado': True}):
            self.assertEqual(self.pedir(body).status_code, 400)
        self.assertEqual(self.client.post(self.url, {'plan_id': plan.pk}, format='json').status_code, 403)
        self.assertFalse(SolicitudPlan.objects.exists())

    def test_ajeno_local_e_inactivo_sin_acceso(self):
        self.assertEqual(self.client.get(f'/api/v1/negocios/{self.b.negocio.pk}/suscripcion/').status_code, 403)
        local = Negocio.objects.create(nombre='Local', tipo='tienda', matriz=self.a.negocio)
        preparar_administrador_negocio(local)
        self.assertEqual(self.client.get(f'/api/v1/negocios/{local.pk}/suscripcion/').status_code, 403)
        self.a.negocio.activo = False
        self.a.negocio.save()
        self.assertEqual(self.client.get(self.url).status_code, 403)

    def test_roles_limitados_no_heredan_planes(self):
        local = Negocio.objects.create(nombre='Sucursal', tipo='tienda', matriz=self.a.negocio)
        rol_local = preparar_administrador_negocio(local)
        self.assertFalse(rol_local.permisos_asignados.filter(permiso__codigo__in=['consultar_suscripcion', 'solicitar_suscripcion']).exists())
        rol = Rol.objects.create(nombre='Consulta', negocio=self.a.negocio)
        self.a.membresia.rol = rol
        self.a.membresia.save()
        self.assertEqual(self.client.get(self.url).status_code, 403)
        self.assertFalse(SolicitudPlan.objects.exists())

    def test_carga_de_cuarenta_sucursales_sin_duplicados(self):
        for i in range(44):
            Negocio.objects.create(nombre=f'Local {i:02}', tipo='tienda', matriz=self.a.negocio)
        url = f'/api/v1/negocios/{self.a.negocio.pk}/sucursales/'
        first = self.client.get(url, {'page': 1, 'page_size': 40})
        second = self.client.get(url, {'page': 2, 'page_size': 40})
        self.assertEqual(len(first.data['results']), 40)
        self.assertEqual(len(second.data['results']), 5)
        self.assertFalse({row['id'] for row in first.data['results']} & {row['id'] for row in second.data['results']})
