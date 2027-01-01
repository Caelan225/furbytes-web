# furbytes.xyz

Portfolio de desarrollo de software + portal de clientes, devs y tutores, con facturación, casos y webmail @furbytes.xyz.
Todo es dinámico: los textos, proyectos, catálogo y blog se editan desde el panel de administración.

- `/`, `/proyectos`, `/planes`, `/blog`, `/contacto`: sitio público (Blade), contenido editable en *Sitio web*.
- `/portal/admin`: panel de administración (Filament): cuentas, casos, devs, facturas, pagos, servicios, sitio web, correo, módulos y actividad.
- `/portal/cliente`: facturas, pagos, servicios y casos del cliente.
- `/portal/dev`: casos asignados, entregas, ganancias y webmail del dev. `/postular` es la postulación.
- `/portal/tutor`: autorización y seguimiento de devs menores de edad.

## Arquitectura

**Laravel 13 + Filament 5** (Livewire) sobre **PHP 8.4**, servido por **FrankenPHP** en un único contenedor.
Base de datos **SQLite** en el volumen `/data` (`/data/furbytes.sqlite`).

```
laravel/
  app/Filament/{Admin,Cliente,Dev,Tutor}   Paneles (recursos, páginas, widgets)
  app/Filament/Compartido/Correos          Webmail (paneles admin y dev)
  app/Support/                             Reglas de negocio: Facturas, Casos, Cuentas, Webmail, Cloudflare, Avisos…
  app/Seguridad/HasherFurbytes.php         bcrypt + verificación de las claves scrypt de la app Node (libsodium por FFI)
  app/Console/Commands/                    furbytes:arrancar, furbytes:importar, furbytes:crear-admin
  database/migrations/                     Esquema (copiado 1:1 del de la app Node, v7) + CMS
  routes/                                  web.php, api.php (correo entrante), console.php (tareas programadas)
  tests/                                   Pest (se ejecutan al construir la imagen)
  docker/                                  php.ini y script de arranque
Dockerfile
```

Piezas open source en lugar de código propio: Filament (paneles y formularios), stechstudio/filament-impersonate ("ver como"),
zbateson/mail-mime-parser (correo entrante), el Mailer de Laravel/Symfony (SMTP), el scheduler de Laravel (recordatorios),
laravel-lang (traducciones) y FrankenPHP (servidor).

### Migración desde la app Node

Al arrancar, `php artisan furbytes:arrancar` ejecuta las migraciones y, **si la base de Laravel no tiene cuentas**, importa
`/data/portal.db` (la base de la app Node, esquema v7) tabla por tabla, comprobando el número de filas y las claves foráneas.
La base Node solo se lee: queda intacta como respaldo. Las contraseñas scrypt se verifican en el primer inicio de sesión y se
guardan en bcrypt. Las sesiones no se migran (todos inician sesión de nuevo). El secreto del Worker de correo se conserva.

### Red: Cloudflare Tunnel → Traefik → contenedor

El TLS termina en Cloudflare; el tráfico llega al contenedor en HTTP y `X-Forwarded-Proto` puede venir como `http`. Por eso
los enlaces se generan con el protocolo de `APP_URL`/`PUBLIC_URL` (https), se confía en las cabeceras del proxy y la cookie
de sesión lleva `Secure` siempre en producción.

## Variables de entorno

Se mantienen los nombres de la app Node para que la configuración de Coolify siga valiendo.

| Variable | Por defecto | Para qué |
|---|---|---|
| `PUBLIC_URL` (o `APP_URL`) | — | URL pública, p. ej. `https://www.furbytes.xyz`: enlaces de los correos |
| `APP_KEY` | se genera y se guarda en `/data/app.key` | Clave de cifrado de Laravel. Opcional |
| `COOKIE_DOMAIN` | *(vacío)* | Dominio de la cookie (p. ej. `.furbytes.xyz`) si hace falta en subdominios |
| `NEXT_DOMAIN` | `furbytes.xyz` | Destinos permitidos para `?next=` tras el login de un admin |
| `SESSION_LIFETIME` | `720` (minutos) | Duración de la sesión |
| `INVITE_HOURS` / `RESET_HOURS` | `168` / `24` | Caducidad de los enlaces (los de Laravel usan `RESET_HOURS`) |
| `ZONA_HORARIA` | `America/Santiago` | Zona para "hoy" (vencimientos, ingresos del mes) |
| `FACTURA_INICIAL` | `1` | Primer número de factura |
| `EMISOR_NOMBRE`, `EMISOR_RUT`, `EMISOR_CORREO`, `EMISOR_WEB`, `EMISOR_DIRECCION`, `NOTA_FACTURA` | | Datos de la factura |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | *(vacío)* | Primer admin: solo si **no existe ningún admin** |
| `REGISTRO_ABIERTO`, `POSTULACION_ABIERTA`, `MENORES_HABILITADOS`, `EDAD_MINIMA` | `1`, `1`, `0`, `15` | Valores iniciales de los módulos (luego se cambian en *Configuración → Módulos*) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_REPLY_TO` | —, `465`, `resend`, —, `furbytes <no-responder@furbytes.xyz>`, — | Correo saliente (Resend). Sin `SMTP_HOST`/`SMTP_PASS` los correos solo se anotan en el registro |
| `RECORDATORIO_DIAS` | `3` | Días antes del vencimiento para el recordatorio |
| `CLOUDFLARE_API_TOKEN` | *(vacío)* | Email Routing (direcciones y reglas, zona furbytes.xyz) y *Cuenta → Workers Scripts → Edit* para el Worker de correo |
| `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_ZONE_ID` | cuenta de furbytes / se busca sola | Solo si cambian |

## Primer administrador

Con `ADMIN_EMAIL` y `ADMIN_PASSWORD` se crea el primer admin en el arranque (solo si no hay ninguno). Después, borra
`ADMIN_PASSWORD`. Para crear otro admin o cambiarle la contraseña desde la consola del contenedor:

```sh
php artisan furbytes:crear-admin correo@ejemplo.com
```

## Desarrollo local

Requiere PHP 8.4 con `pdo_sqlite`, `intl`, `ffi` y `zip`, y Composer.

```sh
cd laravel
composer install
cp .env.example .env && php artisan key:generate
php artisan furbytes:arrancar   # migraciones, contenido inicial (e importación si DB_NODE_PATH apunta a una base Node)
php artisan serve
php vendor/bin/pest             # tests
```

## Despliegue en Coolify

Se despliega desde GitHub (rama `main`) con el `Dockerfile`; cada push a `main` despliega solo. Si los tests fallan, la
imagen no se construye.

1. *Ports Exposes* = `80`. Healthcheck: `/healthz` (también en el `Dockerfile`).
2. **Volumen persistente en `/data`** (el mismo de la app Node): ahí están `portal.db` (se importa la primera vez) y la
   base nueva `furbytes.sqlite`. El contenedor corre con el UID 1000, como el usuario `node` de antes.
3. Variables: las de la tabla (las de la app Node siguen valiendo).
4. Copia de seguridad: `furbytes.sqlite` (y `-wal` si existe), mejor con `sqlite3 furbytes.sqlite ".backup copia.db"`.

**Volver a la app Node**: el código Node se borró del repo tras la migración; para volver, revertir ese commit y el del
`Dockerfile`, y desplegar. `portal.db` no se modificó, pero lo creado después
en Laravel no estará ahí.

## Forward-auth

`GET /portal/api/forward-auth` responde `200` (cabecera `X-Auth-User`) con una sesión de admin y, si no, `302` al login con
`?next=` (solo destinos de `NEXT_DOMAIN`). Existe por compatibilidad; **el panel de Coolify no se protege con él**.

## Pagos en línea

Hoy los pagos se registran a mano. Una pasarela debe registrar el cobro con `Facturas::registrarPago()`, que ya actualiza el
estado de la factura.
