# Despliegue del frontend de Drooopy en Lightsail

## Estado y alcance

El workflow `Frontend Lightsail` toma el SHA completo de `main`. En un `push`,
publica solo si `AUTO_DEPLOY_ENABLED=true`. La opción manual `check` comprueba la
preparación; `deploy` compila y publica el SHA de esa ejecución.

El backend FastAPI, PostgreSQL, S3, DNS y Cloudflare quedan fuera del despliegue.
El servicio Next existente sigue usando Nginx, HTTPS, las rutas `/api`,
`/api/backend` y `/api/ws/`.

## Rutas y procesos en el servidor

- Instancia: Lightsail `drooopy-web`, `ubuntu@3.128.210.4`.
- Frontend activo: `/srv/drooopy/frontend/current`.
- Versiones activas e históricas: `/srv/drooopy/frontend/releases/`.
- Builds en preparación: `/srv/drooopy/frontend-actions/staging/`.
- Usuario del servicio Next: `drooopy`; `systemd` ejecuta Node 24.12.0 y
  `npm start` en `127.0.0.1:3000`.
- Nginx público conserva los puertos 80/443 y reenvía al Nginx interno en
  `127.0.0.1:8081`; este conserva FastAPI y WebSockets.
- El frontend conserva el bloqueo de salida por defecto de systemd y permite
  únicamente loopback y los prefijos oficiales de S3 `us-east-1` para optimizar
  imágenes. `drooopy-frontend-s3-egress.timer` actualiza la lista a diario y
  reinicia solo Next si AWS cambia sus prefijos; el backend no se modifica.
- El drop-in `/etc/systemd/system/drooopy-frontend.service.d/staging.conf`
  permite escribir en `/srv/drooopy/shared` para que la caché de cada release
  sobreviva a la limpieza. No apunta a una release concreta.
- Los assets `/_next/static/` de las últimas versiones se sirven desde
  `/var/www/drooopy-static/`. El recolector conserva assets de la versión activa
  y las dos anteriores.
- Entorno de producción: `/etc/drooopy/frontend.env` (solo lectura para el
  servicio). Un refresco limitado copia ese archivo a
  `/etc/drooopy-frontend-actions.env`, con dueño `root`, grupo
  `frontend-deploy` y modo `0640`, para que el build use las mismas URLs y claves.
- Herramientas de despliegue protegidas por `root`: `/opt/drooopy-deploy/` y
  `/usr/local/bin/deploy-drooopy-frontend*`.
- Sus fuentes versionadas están en `ops/lightsail-frontend/`.
- Logs de builds: `/srv/drooopy/frontend-actions/logs/`; logs de la cola antigua
  continúan en `/srv/drooopy/deploy/logs/`.

## Acceso SSH limitado

GitHub Actions se conecta como `drooopy-actions`. La llave dedicada está
restringida en `authorized_keys` a
`/usr/local/bin/deploy-drooopy-frontend-dispatch`, sin PTY, reenvíos, agente ni
comandos interactivos. El dispatcher acepta solo `check|deploy` y un SHA de 40
caracteres hexadecimales.

La compilación corre como `frontend-deployer`, sin permisos para cambiar el
enlace activo o reiniciar servicios. `sudoers` permite únicamente el helper de
activación del frontend y la copia limitada del entorno frontend. El helper de
activación, los dispatchers, las unidades y la configuración Nginx son de
`root`. El usuario de la cola de despliegues y Actions comparten un bloqueo para
evitar publicaciones simultáneas.

La clave pública del host se obtuvo con una conexión administrativa confiable.
Huella ED25519 comprobada: `SHA256:6XI4xPrNCwW6lBuTMKGmKIJrT3HNTvc4S2xovfxBevQ`.
GitHub almacena la entrada `known_hosts`; el workflow usa
`StrictHostKeyChecking=yes`.

Variables del entorno GitHub `production-frontend`:

| Nombre | Valor |
| --- | --- |
| `LIGHTSAIL_HOST` | `3.128.210.4` |
| `LIGHTSAIL_PORT` | `22` |
| `LIGHTSAIL_USER` | `drooopy-actions` |
| `FRONTEND_URL` | `https://drooopy.com` |
| `AUTO_DEPLOY_ENABLED` | Mantener `false` hasta concluir la publicación y sus comprobaciones |

Secretos del mismo entorno: `LIGHTSAIL_SSH_PRIVATE_KEY` y
`LIGHTSAIL_SSH_KNOWN_HOSTS`. No se guardan llaves ni credenciales en el
repositorio o en los registros.

## Cómo funciona

1. El workflow valida variables y secretos y pasa el SHA de GitHub por el canal
   SSH restringido.
2. `check` comprueba herramienta Node/npm, servicio, configuración, recursos,
   acceso HTTPS y que el SHA solicitado sea exactamente el `main` remoto.
3. `deploy` repite esas comprobaciones, crea una carpeta independiente, ejecuta
   `npm ci`, `npm test` y `npm run build` con el `.npmrc` del repositorio y
   `NODE_OPTIONS=--max-old-space-size=1400`. El script del repositorio limpia
   `.next/cache` antes de compilar. El cache temporal de npm se limpia al acabar
   cada build. Los límites de tiempo y memoria detienen un build que pueda
   agotar los recursos.
4. Next inicia temporalmente en un puerto de comprobación. La ruta dinámica
   `/deploy-version` lee el SHA de `.deploy.json` y no permite caché.
5. El activador root vuelve a comprobar `main`, copia los assets estáticos,
   mueve la caché de runtime a un directorio compartido protegido y cambia
   atómicamente `current`. Después reinicia solo `drooopy-frontend.service`.
6. Si el proceso o la versión servida no pasan la comprobación, restaura
   `current`, reinicia solo frontend y verifica la versión anterior.
7. Tras una publicación válida, conserva la versión activa y dos versiones de
   rollback. La limpieza diaria también elimina assets y cachés huérfanos del
   frontend.

La activación usa un reinicio breve de Next; no promete cero interrupciones.
`/api`, `/api/backend`, WebSockets y la base de datos no se reinician.

## Comprobaciones de publicación

El helper verifica SHA activo local y público, `/`, `/login`,
`/api/business-types`, `/api/backend/business-types`, assets JS/CSS y una imagen
optimizada desde S3. El workflow vuelve a comprobar los endpoints principales y compara
`/deploy-version` con el SHA solicitado. Las comprobaciones son lecturas GET; no
realizan pagos, compras, pedidos ni cambios de datos.

La operación manual se ejecuta desde Actions → Frontend Lightsail → Run
workflow: primero elegir `check`; después, con ese resultado correcto, ejecutar
`deploy` para el SHA de `main`. Los pushes a `main` siguen sin publicar mientras
`AUTO_DEPLOY_ENABLED=false`.

## Recuperación

Por SSH administrativo, el comando exacto para volver a la versión anterior es:

```sh
sudo /usr/local/sbin/rollback-drooopy-frontend
```

El comando valida la carpeta anterior, cambia el enlace, reinicia solo frontend
y confirma salud y versión. Si la recuperación falla, intenta volver a la
versión que estaba activa al comenzar.

El comando `--recovery-self-test` fuerza un fallo de verificación dentro de un
directorio temporal, con llamadas al servicio simuladas, y confirma que vuelve
al release anterior. No toca el servicio activo.

## Registros y cambios de configuración

- Compilación y pruebas: `/srv/drooopy/frontend-actions/logs/`.
- Historial del worker: `sudo -u deploy python3 /opt/drooopy-deploy/drooopy_deploy.py status`.
- Backups previos a esta integración: `/opt/drooopy-deploy/backups/<fecha-UTC>/`.
- El script de versiones conserva metadatos `.deploy.json` por SHA en cada
  release.

Revisar este documento después de cambiar rutas, usuario, herramientas, unidad
systemd, entorno o política de retención.
