from io import StringIO

from django.contrib.auth import get_user_model
from django.contrib.staticfiles import finders
from django.core.management import call_command
from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework.test import APIClient

from accesos.services import asignar_superadministrador

# Campos opcionales que B6 (#125) agrega a las entradas de producto.
OPCIONALES_PRODUCTO_F4 = ("marca_id", "fabricante_id", "codigo_barras", "atributos")


@override_settings(DEBUG=True)
class DocumentacionTests(SimpleTestCase):
    def test_swagger_usa_recursos_locales_y_cookie_csrf(self):
        response = self.client.get("/api/docs/")
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "/static/drf_spectacular_sidecar/swagger-ui-dist/swagger-ui-bundle.js")
        self.assertContains(response, "document.cookie")
        self.assertIn("csrftoken", response.cookies)
        self.assertTrue(finders.find("drf_spectacular_sidecar/swagger-ui-dist/swagger-ui-bundle.js"))

    @override_settings(DEBUG=False)
    def test_documentacion_no_disponible_sin_debug(self):
        for url in ("/api/docs/", "/api/schema/"):
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, 404)

    def test_esquema_documenta_contrato_actual_sin_endpoints_ficticios(self):
        response = APIClient().get("/api/schema/?format=json")
        self.assertEqual(response.status_code, 200)
        schema = response.data
        paths = schema["paths"]
        self.assertEqual(set(paths), {
            "/api/v1/negocios/{negocio_id}/suscripcion/", "/api/v1/auth/csrf/", "/api/v1/auth/login/", "/api/v1/auth/me/", "/api/v1/auth/logout/",
            "/api/v1/plataforma/usuarios/", "/api/v1/plataforma/negocios/",
            "/api/v1/negocios/{negocio_id}/sucursales/",
            "/api/v1/negocios/{negocio_id}/membresias/",
            "/api/v1/negocios/{negocio_id}/membresias/{membresia_id}/",
            "/api/v1/negocios/{negocio_id}/permisos/",
            "/api/v1/negocios/{negocio_id}/roles/",
            "/api/v1/negocios/{negocio_id}/roles/asignables/",
            "/api/v1/negocios/{negocio_id}/categorias/",
            "/api/v1/negocios/{negocio_id}/categorias/{categoria_id}/",
            "/api/v1/negocios/{negocio_id}/categorias/opciones/",
            "/api/v1/negocios/{negocio_id}/categorias/{categoria_id}/atributos/",
            "/api/v1/negocios/{negocio_id}/categorias/{categoria_id}/atributos/opciones/",
            "/api/v1/negocios/{negocio_id}/categorias/{categoria_id}/atributos/{atributo_id}/",
            "/api/v1/negocios/{negocio_id}/movimientos/",
            "/api/v1/negocios/{negocio_id}/ajustes/",
            "/api/v1/negocios/{negocio_id}/productos/",
            "/api/v1/negocios/{negocio_id}/productos/{producto_id}/",
            "/api/v1/negocios/{negocio_id}/productos/opciones/",
            "/api/v1/negocios/{negocio_id}/productos/opciones/{producto_id}/",
            "/api/v1/negocios/{negocio_id}/productos/{producto_id}/presentaciones/",
            "/api/v1/negocios/{negocio_id}/productos/{producto_id}/presentaciones/opciones/",
            "/api/v1/negocios/{negocio_id}/productos/{producto_id}/presentaciones/{presentacion_id}/",
            "/api/v1/negocios/{negocio_id}/productos/{producto_id}/archivos/",
            "/api/v1/negocios/{negocio_id}/productos/{producto_id}/archivos/{archivo_id}/",
            "/api/v1/negocios/{negocio_id}/productos/{producto_id}/archivos/{archivo_id}/contenido/",
            "/api/v1/negocios/{negocio_id}/configuracion/productos/",
            "/api/v1/negocios/{negocio_id}/marcas/",
            "/api/v1/negocios/{negocio_id}/marcas/{id}/",
            "/api/v1/negocios/{negocio_id}/marcas/opciones/",
            "/api/v1/negocios/{negocio_id}/fabricantes/",
            "/api/v1/negocios/{negocio_id}/fabricantes/{id}/",
            "/api/v1/negocios/{negocio_id}/fabricantes/opciones/",
            "/api/v1/negocios/{negocio_id}/existencias/",
            "/api/v1/negocios/{negocio_id}/existencias/{producto_id}/",
            "/api/v1/negocios/{negocio_id}/productos/{producto_id}/lotes/",
            "/api/v1/negocios/{negocio_id}/productos/{producto_id}/lotes/{lote_id}/",
            "/api/v1/negocios/{negocio_id}/productos/{producto_id}/transicion-lotes/",
            "/api/v1/negocios/{negocio_id}/vencimientos/",
            "/api/v1/negocios/{negocio_id}/ventas/",
            "/api/v1/negocios/{negocio_id}/ventas/{venta_id}/",
            "/api/v1/negocios/{negocio_id}/ventas/productos/opciones/",
            "/api/v1/negocios/{negocio_id}/ventas/productos/{producto_id}/",
            "/api/v1/negocios/{negocio_id}/ventas/{venta_id}/anulacion/",
            "/api/v1/negocios/{negocio_id}/ventas/{venta_id}/movimientos/",
            "/api/v1/negocios/{negocio_id}/ventas/{venta_id}/lotes-devolucion/opciones/",
            "/api/v1/negocios/{negocio_id}/clientes/", "/api/v1/negocios/{negocio_id}/clientes/{id}/",
        })
        components = schema["components"]["schemas"]
        request = components["CrearUsuarioRequest"]["properties"]
        self.assertEqual(set(request), {"username", "password"})
        self.assertTrue(request["password"]["writeOnly"])
        self.assertEqual(set(components["Usuario"]["properties"]), {"id", "username", "is_active"})
        negocio = components["CrearNegocioRequest"]["properties"]
        self.assertEqual(set(negocio), {"nombre", "tipo", "administrador_id"})
        sucursal = components["CrearSucursalRequest"]["properties"]
        self.assertEqual(set(sucursal), {"nombre", "direccion", "username", "crear_cuenta", "password", "clave_operacion"})
        self.assertTrue(sucursal["password"]["writeOnly"])
        self.assertEqual(sucursal["clave_operacion"]["format"], "uuid")
        self.assertEqual(set(components["Sucursal"]["properties"]), {"id", "nombre", "tipo", "activo", "direccion", "matriz_id"})
        self.assertTrue({"matriz_id", "matriz_nombre", "acceso_heredado"}.issubset(components["NegocioSesion"]["properties"]))
        alta = paths["/api/v1/negocios/{negocio_id}/membresias/"]["post"]
        self.assertEqual(alta["requestBody"]["content"]["application/json"]["schema"]["$ref"],
                         "#/components/schemas/CrearMembresiaRequest")
        entrada = components["CrearMembresiaRequest"]
        self.assertEqual(set(entrada["properties"]), {"username", "password", "rol_id"})
        self.assertEqual(set(entrada["required"]), {"username", "rol_id"})
        self.assertTrue(entrada["properties"]["password"]["writeOnly"])
        self.assertEqual(alta["responses"]["201"]["content"]["application/json"]["schema"]["$ref"],
                         "#/components/schemas/Membresia")
        self.assertEqual(set(components["Membresia"]["properties"]),
                         {"id", "usuario", "negocio_id", "rol_id", "activo"})
        self.assertEqual(paths["/api/v1/auth/login/"]["post"]["responses"]["200"]["content"]["application/json"]["schema"]["$ref"],
                         "#/components/schemas/Sesion")
        for url, method in (("/api/v1/auth/csrf/", "get"), ("/api/v1/auth/logout/", "post")):
            self.assertNotIn("content", paths[url][method]["responses"]["204"])
        self.assertNotIn("requestBody", paths["/api/v1/auth/logout/"]["post"])
        self.assertEqual(schema["components"]["securitySchemes"]["cookieAuth"],
                         {"type": "apiKey", "in": "cookie", "name": "sessionid"})
        self.assertIn({"cookieAuth": []}, paths["/api/v1/auth/me/"]["get"]["security"])

    def test_esquema_valido_sin_advertencias(self):
        call_command("spectacular", validate=True, fail_on_warn=True, stdout=StringIO(), stderr=StringIO())

    def test_snapshots_y_origen_sin_datos_documentan_null(self):
        componentes = APIClient().get("/api/schema/?format=json").data["components"]["schemas"]
        for nombre, campos in {
            "Movimiento": ["presentacion_id", "cantidad_operacion", "factor_conversion"],
            "AsignacionLote": ["origen_asignacion_id"],
            "DetalleVenta": ["presentacion_id", "presentacion_nombre"],
        }.items():
            for campo in campos:
                with self.subTest(componente=nombre, campo=campo):
                    self.assertTrue(componentes[nombre]["properties"][campo]["nullable"])

    def test_contrato_completo_fase2_solicitudes_respuestas_y_opciones(self):
        schema = APIClient().get("/api/schema/?format=json").data
        paths = schema["paths"]
        components = schema["components"]["schemas"]
        prefix = "/api/v1/negocios/{negocio_id}/"

        def resolver(value):
            while "$ref" in value:
                value = components[value["$ref"].split("/")[-1]]
            return value

        # (tipo de salida, operaciones); nombres de componentes PATCH pueden variar,
        # pero los campos públicos de cada entrada deben seguir este contrato.
        casos = {
            "categorias/": {"get": ("Categoria", None), "post": ("Categoria", {"nombre", "descripcion"})},
            "categorias/{categoria_id}/": {
                "get": ("Categoria", None), "patch": ("Categoria", {"nombre", "descripcion", "activo"}),
            },
            "categorias/opciones/": {"get": ("CategoriaOpcion", None)},
            # B6 (#125) agrega campos opcionales; las entradas de Fase 2 conservan sus requeridos.
            "productos/": {"get": ("Producto", None), "post": ("Producto", {
                "categoria_id", "sku", "nombre", "descripcion", "unidad", "precio_venta", "stock_minimo",
                *OPCIONALES_PRODUCTO_F4, "control_lotes", "control_vencimiento",
            })},
            "productos/{producto_id}/": {"get": ("Producto", None), "patch": ("Producto", {
                "categoria_id", "sku", "nombre", "descripcion", "unidad", "precio_venta", "stock_minimo", "activo",
                *OPCIONALES_PRODUCTO_F4, "archivar_atributos_anteriores",
            })},
            "productos/opciones/": {"get": ("ProductoOpcion", None)},
            "existencias/": {"get": ("Existencia", None)},
            "existencias/{producto_id}/": {"get": ("Existencia", None)},
            "movimientos/": {"get": ("Movimiento", None), "post": ("Movimiento", {
                "producto_id", "tipo", "cantidad", "motivo", "clave_operacion", "version_esperada", "presentacion_id",
                "unidad_operacion", "factor_esperado", "configuracion_version_esperada", "unidad_esperada", "lotes",
            })},
            "ajustes/": {"post": ("Movimiento", {
                "producto_id", "stock_objetivo", "version_esperada", "motivo", "clave_operacion",
                "configuracion_version_esperada", "unidad_esperada", "lotes",
            })},
        }
        for ruta, metodos in casos.items():
            path = schema["paths"][prefix + ruta]
            self.assertEqual(set(path), set(metodos), ruta)
            for metodo, (salida, entrada) in metodos.items():
                with self.subTest(ruta=ruta, metodo=metodo):
                    operation = path[metodo]
                    self.assertIn({"cookieAuth": []}, operation["security"])
                    self.assertIn("403", operation["responses"])
                    status = "201" if metodo == "post" else "200"
                    response = resolver(operation["responses"][status]["content"]["application/json"]["schema"])
                    if metodo == "get" and "{" not in ruta:
                        self.assertEqual(set(response["properties"]), {"count", "next", "previous", "results"})
                        response = resolver(response["properties"]["results"]["items"])
                    self.assertEqual(response, components[salida])
                    if entrada is not None:
                        body = resolver(operation["requestBody"]["content"]["application/json"]["schema"])
                        self.assertEqual(set(body["properties"]), entrada)
                        opcionales = {"descripcion", "stock_minimo", "control_lotes", "control_vencimiento",
                                      *OPCIONALES_PRODUCTO_F4, "version_esperada", "presentacion_id",
                                      "unidad_operacion", "factor_esperado", "configuracion_version_esperada",
                                      "unidad_esperada", "lotes"}
                        if "stock_objetivo" in entrada:  # el ajuste siempre exige la versión leída
                            opcionales = opcionales - {"version_esperada"}
                        requeridos = entrada - opcionales if metodo == "post" else set()
                        self.assertEqual(set(body.get("required", [])), requeridos)
                        self.assertFalse({"negocio_id", "usuario_id", "saldo_anterior", "saldo_posterior"} & entrada)
                        for campo in {"cantidad", "stock_objetivo", "precio_venta", "stock_minimo"} & entrada:
                            self.assertEqual(resolver(body["properties"][campo])["type"], "string")
                    else:
                        self.assertNotIn("requestBody", operation)

        for component, campos in {
            "CategoriaOpcion": {"id", "negocio_id", "nombre"},
            "ProductoOpcion": {"id", "negocio_id", "sku", "nombre", "unidad"},
            "Existencia": {"id", "negocio_id", "producto", "cantidad", "stock_minimo", "bajo_minimo", "version",
                           "control_lotes", "vendible", "no_vendible"},
            "Movimiento": {"id", "negocio_id", "producto", "usuario", "tipo", "cantidad", "saldo_anterior", "saldo_posterior", "motivo", "clave_operacion", "creado_en",
                           "presentacion_id", "presentacion_nombre", "unidad_operacion", "cantidad_operacion",
                           "factor_conversion", "lotes"},
        }.items():
            self.assertEqual(set(components[component]["properties"]), campos)
        for ruta in ("movimientos/", "ajustes/"):
            conflict = schema["paths"][prefix + ruta]["post"]["responses"]["409"]
            self.assertEqual(set(resolver(conflict["content"]["application/json"]["schema"])["properties"]),
                             {"code", "detail", "errors"})

    def test_contrato_fase3_siete_operaciones_entradas_separadas_y_decimales(self):
        schema = APIClient().get("/api/schema/?format=json").data
        components = schema["components"]["schemas"]
        prefix = "/api/v1/negocios/{negocio_id}/ventas/"

        def resolver(value):
            while "$ref" in value:
                value = components[value["$ref"].split("/")[-1]]
            return value

        casos = {
            "productos/opciones/": {"get": ("VentaProductoOpcion", True, {"search", "page"}, None)},
            "productos/{producto_id}/": {"get": ("VentaProductoOpcion", False, set(), None)},
            "": {
                "get": ("VentaResumen", True, {"search", "estado", "desde", "hasta", "page"}, None),
                "post": ("VentaDetalle", False, set(), {"clave_operacion", "observaciones", "detalles", "configuracion_version_esperada"}),
            },
            "{venta_id}/": {"get": ("VentaDetalle", False, set(), None)},
            "{venta_id}/anulacion/": {"post": ("VentaDetalle", False, set(), {"clave_operacion", "motivo", "asignaciones_historicas"})},
            "{venta_id}/movimientos/": {"get": ("MovimientoVenta", True, {"page"}, None)},
            "{venta_id}/lotes-devolucion/opciones/": {"get": ("LoteDevolucion", True, {"detalle_id", "search", "page"}, None)},
        }
        for ruta, metodos in casos.items():
            path = schema["paths"][prefix + ruta]
            self.assertEqual(set(path), set(metodos), ruta)
            for metodo, (salida, paginada, filtros, entrada) in metodos.items():
                with self.subTest(ruta=ruta, metodo=metodo):
                    op = path[metodo]
                    self.assertIn({"cookieAuth": []}, op["security"])
                    params = {p["name"] for p in op.get("parameters", []) if p["in"] == "query"}
                    self.assertEqual(params, filtros | ({'page_size'} if paginada else set()))
                    status = "201" if metodo == "post" and not ruta else "200"
                    response = resolver(op["responses"][status]["content"]["application/json"]["schema"])
                    if paginada:
                        self.assertEqual(set(response["properties"]), {"count", "next", "previous", "results"})
                        response = resolver(response["properties"]["results"]["items"])
                    self.assertEqual(response, components[salida])
                    errores = {"400", "403"}
                    if metodo == "get" or ruta:
                        errores.add("404")
                    if metodo == "post":
                        errores.add("409")
                    for codigo in errores:
                        error = resolver(op["responses"][codigo]["content"]["application/json"]["schema"])
                        self.assertEqual(error, components["Error"])
                        self.assertEqual(set(error["properties"]), {"code", "detail", "errors"})
                        mensajes = resolver(error["properties"]["errors"]["additionalProperties"])
                        self.assertEqual((mensajes["type"], resolver(mensajes["items"])["type"]), ("array", "string"))
                    if entrada is None:
                        self.assertNotIn("requestBody", op)
                    else:
                        body = resolver(op["requestBody"]["content"]["application/json"]["schema"])
                        self.assertEqual(set(body["properties"]), entrada)
                        self.assertEqual(set(body["required"]), entrada - {"observaciones", "configuracion_version_esperada", "asignaciones_historicas"})
                        self.assertEqual(body["properties"]["clave_operacion"]["format"], "uuid")
                        if not ruta:
                            linea = resolver(body["properties"]["detalles"]["items"])
                            self.assertEqual(set(linea["properties"]), {"producto_id", "cantidad", "precio_unitario_esperado", "presentacion_id", "unidad_esperada", "factor_esperado"})
                            self.assertEqual(set(linea["required"]), {"producto_id", "cantidad", "precio_unitario_esperado"})
                            self.assertEqual(linea["properties"]["producto_id"]["type"], "integer")
                            for campo in ("cantidad", "precio_unitario_esperado"):
                                self.assertEqual(linea["properties"][campo]["type"], "string")

        for nombre, campos, decimales in [
            ("VentaProductoOpcion", {"id", "negocio_id", "sku", "nombre", "unidad", "precio_venta", "disponible", "control_lotes", "control_vencimiento", "codigo_barras", "configuracion_version", "presentaciones"},
             {"precio_venta", "disponible"}),
            ("VentaResumen", {"id", "negocio_id", "estado", "total", "vendedor", "creado_en"}, {"total"}),
            ("VentaDetalle", {"id", "negocio_id", "estado", "total", "vendedor", "creado_en", "clave_operacion",
                              "observaciones", "detalles", "anulacion", "requiere_asignacion_historica"}, {"total"}),
            ("DetalleVenta", {"id", "producto_id", "sku", "nombre", "unidad", "cantidad", "precio_unitario", "subtotal", "cantidad_base", "factor_conversion", "presentacion_id", "presentacion_nombre", "origen_stock", "lotes"},
             {"cantidad", "precio_unitario", "subtotal", "cantidad_base", "factor_conversion"}),
            ("AnulacionVenta", {"id", "usuario", "motivo", "clave_operacion", "creado_en"}, set()),
            ("MovimientoVenta", {"detalle_id", "operacion", "movimiento"}, set()),
        ]:
            with self.subTest(componente=nombre):
                propiedades = components[nombre]["properties"]
                self.assertEqual(set(propiedades), campos)
                for campo in decimales:
                    self.assertEqual(propiedades[campo]["type"], "string")
                self.assertNotIn("huella_solicitud", propiedades)


@override_settings(DEBUG=True)
class FlujoDocumentacionTests(TestCase):
    def test_docs_login_creacion_listados_y_logout_con_csrf_rotado(self):
        usuario = get_user_model().objects.create_user(username="plataforma", password="Pruebas-Swagger-123!")
        asignar_superadministrador(usuario)
        client = APIClient(enforce_csrf_checks=True)
        self.assertEqual(client.get("/api/docs/").status_code, 200)
        anterior = client.cookies["csrftoken"].value
        login = client.post("/api/v1/auth/login/", {"username": "plataforma", "password": "Pruebas-Swagger-123!"},
                            format="json", HTTP_X_CSRFTOKEN=anterior)
        self.assertEqual(login.status_code, 200)
        actual = client.cookies["csrftoken"].value
        self.assertNotEqual(anterior, actual)
        nueva = client.post("/api/v1/plataforma/usuarios/", {"username": "administrador", "password": "Cuenta-Swagger-456!"},
                            format="json", HTTP_X_CSRFTOKEN=actual)
        self.assertEqual(nueva.status_code, 201)
        negocio = client.post("/api/v1/plataforma/negocios/", {
            "nombre": "Tienda", "tipo": "tienda", "administrador_id": nueva.data["id"],
        }, format="json", HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value)
        self.assertEqual(negocio.status_code, 201)
        self.assertEqual(client.get("/api/v1/plataforma/negocios/").data["count"], 1)
        self.assertEqual(client.get("/api/v1/plataforma/usuarios/").data["count"], 2)
        self.assertEqual(client.get("/api/v1/auth/me/").status_code, 200)
        self.assertEqual(client.post("/api/v1/auth/logout/", HTTP_X_CSRFTOKEN=actual).status_code, 204)
        self.assertEqual(client.get("/api/v1/auth/me/").status_code, 403)
