# Preparación del despliegue del frontend en Lightsail

## Estado inicial

La configuración de GitHub está preparada con el despliegue automático desactivado.
El workflow no conecta por SSH durante un push mientras `AUTO_DEPLOY_ENABLED` sea
`false` o esté ausente. El servidor y el sitio existente no se modifican con esta
preparación. El script antiguo `deploy.sh` tampoco se ejecuta desde este workflow.

## GitHub

Entorno: `production-frontend`, limitado a la rama `main`, sin etiquetas.
Actions está habilitado, con permisos de token de solo lectura por defecto y
la política que exige SHA completo para acciones externas. Este workflow no usa
acciones externas y solicita `permissions: {}`.

Variables del entorno:

| Nombre | Valor / estado |
| --- | --- |
| `AUTO_DEPLOY_ENABLED` | `false`; activar solo después de una publicación controlada correcta |
| `LIGHTSAIL_HOST` | IP estática de `drooopy-web`, verificada en la consola |
| `LIGHTSAIL_PORT` | `22` |
| `FRONTEND_URL` | `https://drooopy.com` |
| `LIGHTSAIL_USER` | Pendiente: usuario dedicado con permisos limitados al frontend |

Secretos del mismo entorno, pendientes:

| Nombre | Contenido |
| --- | --- |
| `LIGHTSAIL_SSH_PRIVATE_KEY` | Llave exclusiva para esta automatización; no reutilizar la llave de administración |
| `LIGHTSAIL_SSH_KNOWN_HOSTS` | Entrada OpenSSH del host, cuya huella debe comprobarse mediante un acceso ya confiable al servidor |

Las variables de la aplicación y las credenciales de OAuth permanecen en el
servidor. No guardar secretos en el repositorio ni imprimirlos en los registros.

## Trabajo pendiente en el servidor

Antes de usar `Run workflow`, revisar la ruta real del frontend, el servicio que
lo mantiene encendido, su usuario, versión de Node y variables de producción.
Lightsail informa el usuario administrativo `ubuntu`; no se ha configurado ese
usuario como cuenta de la automatización.

Implementar y verificar `/usr/local/bin/deploy-drooopy-frontend` antes de activar
el workflow. Este archivo aún no se instala ni se implementa con esta preparación.
Su interfaz será:

```text
/usr/local/bin/deploy-drooopy-frontend check <sha-completo>
/usr/local/bin/deploy-drooopy-frontend deploy <sha-completo>
```

- `check`: validar acceso de lectura al repositorio, existencia del SHA en `main`,
  configuración de producción, espacio y servicio; sin detener ni publicar.
- `deploy`: tomar exactamente ese SHA, instalar con `npm ci`, compilar en una
  carpeta de versión separada y comprobarla antes de cambiar la versión activa.
- Mantener el servicio actual durante la compilación, serializar despliegues
  también en el servidor y restaurar la versión anterior si falla la activación.
- Guardar el SHA publicado y verificarlo localmente tras la activación. El HTTP
  200 del dominio es una comprobación adicional; por sí solo no prueba la versión.
- No modificar el backend, la base de datos, S3 ni la configuración de Cloudflare.
- Limitar la llave SSH a este punto de entrada, sin shell interactivo,
  reenvío de puertos ni permisos administrativos generales. El punto de entrada
  debe validar de nuevo la operación, el SHA y su pertenencia a `main`.

Un fallo o cancelación del workflow no implementa por sí mismo una restauración:
la recuperación debe estar implementada y probada en el servidor.

## Primera ejecución

1. Completar usuario, llave, huella verificada y punto de entrada del servidor.
2. En Actions → Frontend Lightsail → Run workflow, elegir `main` y `check`.
3. Si la comprobación es correcta, ejecutar `deploy` de forma controlada y revisar
   versión servida, imágenes, login y rutas del frontend.
4. Cambiar `AUTO_DEPLOY_ENABLED` a `true` después de esa verificación.

Cada push posterior a `main` solicitará publicar su SHA. Las ejecuciones no
cancelan un despliegue que ya esté en curso; GitHub puede sustituir ejecuciones
pendientes por una más reciente. El servidor debe rechazar versiones obsoletas
para evitar que una ejecución reintentada haga retroceder producción.
