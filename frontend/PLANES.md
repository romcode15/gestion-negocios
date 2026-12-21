# Equipo, sucursales y planes

- **Equipo y accesos:** personas del negocio y sus roles.
- **Sucursales:** locales administrados desde la sede principal.
- **Membresías y planes:** propuesta comercial mensual, separada de los roles.

| Plan propuesto | Precio mensual | Beneficios presentados |
|---|---|---|
| Básico | USD 20 | Catálogo, ventas, inventario y equipo. |
| Pro | USD 40 | Básico más sucursales, lotes, vencimientos y alertas. |
| Empresa | USD 80 | Pro más configuración avanzada, atributos, presentaciones y archivos. |

Las tarjetas proceden de Django. Se puede enviar una solicitud persistida y
consultar su estado pendiente. No hay cobro, pasarela, activación automática ni
límites comerciales impuestos sobre las funciones existentes. Cambiar el plan
solicitado conserva la anterior solicitud como reemplazada. Una solicitud
compatible repetida no se duplica. Sólo el administrador general de la sede
principal puede acceder; los administradores de sucursal no reciben esos permisos.

## Preparación

Desde `backend`, con PostgreSQL y las variables de conexión correctas:

```powershell
.\.venv\Scripts\python.exe manage.py migrate
```

No es necesario reiniciar el seeder ni eliminar datos. Volver a iniciar sesión
para recuperar los permisos añadidos al administrador principal.

## Pruebas

```powershell
# Frontend: enteros/sin unidad, 40/10, modal y envío único.
npm.cmd run test:planes
npm.cmd run build
npm.cmd run lint

# Backend: PostgreSQL temporal, permisos, historial y aislamiento.
.\.venv\Scripts\python.exe tools/verificar_postgres.py api.suscripciones.tests api.sucursales.tests api.common.test_schema api.auth.tests api.roles.tests
```
