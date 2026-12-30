# furbytes.xyz

Portfolio de desarrollo de software + **área de clientes** con panel de administración.

- `/` y `/contacto.html`: el sitio estático de siempre (HTML y CSS a mano, sin frameworks).
- `/portal/`: los clientes inician sesión y ven su resumen, servicios contratados, facturas (imprimibles / PDF), pagos y perfil.
- `/portal/admin/`: panel del administrador: clientes, servicios, facturas con líneas, pagos, enlaces de invitación y de restablecimiento.

## Arquitectura

Un único contenedor **Node.js 24** (`node:24-alpine`) con **Express 5** sirve el sitio estático y la API.
La base de datos es **SQLite** mediante el módulo integrado `node:sqlite` (sin dependencias nativas), en `/data/portal.db`.
La única dependencia de npm es `express`.

```
public/                  Sitio estático (lo único que se sirve por HTTP)
  index.html, contacto.html, css/, js/, img/, gpg.asc, robots.txt
  css/portal.css         Estilos del portal (reutiliza estilo.css)
  portal/                Login, panel del cliente, factura imprimible, elegir contraseña
  portal/admin/          Panel de administración (solo se sirve a admins)
  portal/js/             JS del portal (módulos ES, sin innerHTML)
server/
  index.js               Arranque (config, base de datos, primer admin, servidor)
  app.js                 App Express: cabeceras, sesiones, API, estáticos, errores
  config.js              Variables de entorno
  db.js                  SQLite, migraciones y transacciones
  seguridad.js           scrypt, tokens, cabeceras de seguridad (CSP...)
  sesiones.js            Sesiones, cookie, CSRF, roles y forward-auth
  limitador.js           Límite de intentos de inicio de sesión
  validar.js             Validación de entradas
  facturas.js            Reglas de facturas (estados, totales, redondeo)
  repositorio.js         Consultas compartidas, registro de pagos, enlaces
  usuarios.js            Alta del administrador
  pasarela.js            Punto de integración para Flow / Mercado Pago / Stripe
  crear-admin.js         Script "npm run crear-admin"
  rutas/                 auth.js, cliente.js, admin.js
test/                    Tests con node --test
Dockerfile
```

### Modelo de datos

`usuarios` (rol `admin` o `cliente`), `sesiones`, `enlaces` (invitación / restablecimiento),
`servicios`, `facturas`, `factura_lineas` y `pagos`.

- Los importes se guardan como **enteros en centésimas** (CLP 15.000 → `1500000`). CLP no admite decimales; USD y EUR, dos.
- La moneda es CLP por defecto y se elige por factura (CLP, USD, EUR).
- Estados de factura guardados: `borrador`, `pendiente`, `pagada`, `anulada`. **`vencida` se calcula**: una pendiente cuyo vencimiento ya pasó (en la zona horaria `America/Santiago`).
- **Numeración correlativa**: el número (`F-000001`) se asigna al **emitir**. Los borradores no tienen número, no los ve el cliente y se pueden borrar. Una factura emitida no se borra: se anula (conserva su número).
- Una factura emitida solo admite cambios de vencimiento y notas. Para corregir importes, anúlala y emite otra.
- Registrar pagos que completan el total marca la factura como pagada. "Marcar como pagada" registra un pago por el saldo.
- Las facturas son **documentos de cobro**, no documentos tributarios electrónicos del SII (el pie de la factura lo indica; texto configurable con `NOTA_FACTURA`).

### Seguridad

- Contraseñas con `crypto.scrypt` (N=2^15, r=8, p=1), sal aleatoria por usuario, comparación con `timingSafeEqual`. Mínimo 10 caracteres.
- Sesiones en la base de datos (solo se guarda el SHA-256 del token). Cookie `HttpOnly`, `SameSite=Lax`, `Secure` y con caducidad (`SESSION_HOURS`). La sesión se regenera al iniciar sesión; cambiar o restablecer la contraseña cierra las demás sesiones; desactivar un cliente cierra las suyas.
- CSRF en todo `POST/PUT/DELETE`: token por sesión en la cabecera `X-CSRF-Token`, comprobación de `Origin` y `Sec-Fetch-Site`, y cuerpo JSON obligatorio.
- Límite de intentos de inicio de sesión por IP (20 / 15 min) y por correo (5 / 15 min), en memoria. También para los enlaces y el cambio de contraseña.
- SQL siempre parametrizado. Validación de todas las entradas en el servidor. El frontend construye el DOM con `textContent` (nunca `innerHTML`).
- Cada consulta de cliente filtra por su id en el servidor: un cliente solo ve lo suyo (hay tests de aislamiento).
- Cabeceras en todo el sitio: CSP sin `unsafe-inline` (ni scripts ni estilos en línea), `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` y HSTS.
- Enlaces de invitación y restablecimiento de un solo uso, con caducidad, guardados como hash. El token va en el fragmento `#` de la URL, así no queda en registros ni en `Referer`.
- No hay envío de correo: el admin copia el enlace y se lo hace llegar al cliente.

### Red: Cloudflare Tunnel → Traefik → contenedor

El TLS termina en Cloudflare. Desde ahí el tráfico viaja por Cloudflare Tunnel (cloudflared) a Traefik y al contenedor **en HTTP plano**, así que `X-Forwarded-Proto` puede llegar como `http` aunque el visitante use HTTPS. Por eso:

- La app **no usa** `req.secure` ni `req.protocol`. Las URL públicas (enlaces de invitación, redirecciones del forward-auth) salen de `PUBLIC_URL` (por defecto `https://www.furbytes.xyz`).
- La cookie lleva `Secure` siempre con `NODE_ENV=production` (el Dockerfile lo fija). El navegador la acepta porque habla HTTPS con Cloudflare.
- `trust proxy` está activado para tomar la IP de `X-Forwarded-For`. Con `IP_HEADER=cf-connecting-ip` se usa la IP que pone Cloudflare (recomendado si todo el tráfico pasa por Cloudflare).

## Variables de entorno

| Variable | Por defecto | Para qué |
|---|---|---|
| `PORT` | `80` | Puerto de escucha |
| `DATA_DIR` | `/data` | Carpeta de la base de datos (`portal.db`). Monta aquí el volumen |
| `DB_PATH` | `$DATA_DIR/portal.db` | Ruta exacta de la base de datos (opcional) |
| `NODE_ENV` | `production` (Dockerfile) | En producción la cookie siempre es `Secure` |
| `PUBLIC_URL` | `https://www.furbytes.xyz` | URL pública: enlaces de invitación y redirecciones |
| `COOKIE_DOMAIN` | *(vacío)* | Dominio de la cookie, p. ej. `.furbytes.xyz`, para que valga en `panel.furbytes.xyz` (forward-auth). Vacío = solo el host actual |
| `COOKIE_SECURE` | `true` | Solo para desarrollo local sin HTTPS (`false`). Se ignora con `NODE_ENV=production` |
| `NEXT_DOMAIN` | `furbytes.xyz` | Dominio (y subdominios) permitidos como destino `next` tras el login |
| `TRUST_PROXY` | `true` | Valor de `trust proxy` de Express (`true`, `false`, nº de saltos o lista de IP) |
| `IP_HEADER` | *(vacío)* | Cabecera con la IP real, p. ej. `cf-connecting-ip` |
| `SESSION_HOURS` | `12` | Duración de la sesión |
| `INVITE_HOURS` / `RESET_HOURS` | `168` / `24` | Caducidad de los enlaces de invitación / restablecimiento |
| `LOGIN_MAX_IP` / `LOGIN_MAX_EMAIL` | `20` / `5` | Intentos fallidos permitidos en 15 minutos |
| `ZONA_HORARIA` | `America/Santiago` | Zona para "hoy" (vencimientos, ingresos del mes) |
| `FACTURA_INICIAL` | `1` | Primer número de factura (si continúas una numeración anterior) |
| `EMISOR_NOMBRE`, `EMISOR_RUT`, `EMISOR_CORREO`, `EMISOR_WEB`, `EMISOR_DIRECCION` | `furbytes`, —, `xnicolasvegacl@proton.me`, `furbytes.xyz`, — | Datos del emisor en la factura |
| `NOTA_FACTURA` | aviso de documento no tributario | Pie de las facturas |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | *(vacío)* | Primer admin: solo se usan en el arranque si **no existe ningún admin** |
| `CLOUDFLARE_API_TOKEN` | *(vacío)* | Opcional. Token de Cloudflare con permisos **Cuenta → Email Routing Addresses → Edit**, **Zona → Email Routing Rules → Edit** y **Zona → Zona → Read** (zona furbytes.xyz). Con él, activar/desactivar/quitar el correo @furbytes.xyz de un dev crea, apaga o borra el reenvío en Cloudflare. Sin él, se configura a mano |
| `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_ZONE_ID` | *(cuenta de furbytes / se busca sola)* | Solo si cambian la cuenta o la zona de Cloudflare |
| `REGISTRO_ABIERTO` | `1` | `0` desactiva el registro público en `/portal/registro.html` (las cuentas solo las crea el admin) |
| `REGISTRO_MAX_IP` | `5` | Registros permitidos por IP cada hora |
| `SMTP_HOST` | — | Servidor SMTP. Sin él (o sin `SMTP_PASS`) no se envían correos y el registro no pide confirmación. Resend: `smtp.resend.com` |
| `SMTP_PORT` | `465` | Puerto (465 = TLS directo; 587 = STARTTLS) |
| `SMTP_USER` | `resend` | Usuario SMTP |
| `SMTP_PASS` | — | Contraseña SMTP (en Resend, la API key). Márcala como secreta en Coolify |
| `SMTP_FROM` | `furbytes <no-responder@furbytes.xyz>` | Remitente (el dominio debe estar verificado en el proveedor) |
| `SMTP_REPLY_TO` | — | Dirección a la que llegan las respuestas, opcional |
| `VERIFY_HOURS` | `48` | Validez del enlace de confirmación de correo |
| `RECORDATORIO_DIAS` | `3` | Días antes del vencimiento para el recordatorio (0 = solo aviso de vencida) |
| `CORREO_MAX_IP` | `10` | Peticiones de "olvidé mi contraseña" o reenvío por IP cada hora |

## Primer administrador

Elige **una** de estas dos formas:

1. **Variables de entorno (lo más cómodo en Coolify).** Antes del primer despliegue define `ADMIN_EMAIL` y `ADMIN_PASSWORD` (mínimo 10 caracteres; márcala como secreta). En el primer arranque, si no hay ningún admin, se crea. Después **borra `ADMIN_PASSWORD`** de las variables y vuelve a desplegar: ya no se usa.
2. **Script.** En la terminal del contenedor (Coolify → la app → *Terminal*):
   ```sh
   npm run crear-admin -- tu@correo.com
   ```
   Pide la contraseña dos veces sin mostrarla. Si el correo ya es de un admin, le cambia la contraseña y cierra sus sesiones (sirve para recuperar el acceso). Sin terminal interactiva: `ADMIN_PASSWORD='...' npm run crear-admin -- tu@correo.com`.

Los clientes no se registran solos: el admin los crea en *Clientes → Nuevo cliente*, y el panel genera un enlace de invitación de un solo uso para que el cliente elija su contraseña. Si un cliente olvida la contraseña, en su ficha se genera un enlace de restablecimiento.

## Desarrollo local

Requiere Node.js 24.

```sh
npm install
cp .env.example .env      # COOKIE_SECURE=false, DATA_DIR=./datos, puerto 8080
npm run crear-admin -- admin@ejemplo.com
npm run dev               # http://localhost:8080
npm test
```

Con Docker: `docker build -t furbytes-web . && docker run -p 8080:80 -e COOKIE_SECURE=false -e NODE_ENV=development -e PUBLIC_URL=http://localhost:8080 -v furbytes-datos:/data furbytes-web`

> Las dependencias están fijadas en `package-lock.json` y el Dockerfile usa `npm ci`. Para actualizarlas: `npm update`, prueba con `npm test` y sube el lockfile.

## Despliegue en Coolify

La app se despliega desde GitHub (`Caelan225/furbytes-web`, rama `main`) con el `Dockerfile` (build pack *Dockerfile*). Cada push a `main` despliega solo: un webhook de GitHub avisa a Coolify (firmado con el secreto de Coolify → Webhooks). Si los tests fallan, no se despliega.

1. **Puerto**: *Ports Exposes* = `80`.
2. **Volumen persistente** (imprescindible: sin él se pierden clientes y facturas en cada despliegue): *Persistent Storage* → *Add* → volumen con destino **`/data`**. Usa un volumen de Docker (no un bind mount de una carpeta del host) para que conserve los permisos del usuario `node` del contenedor. Si usas un bind mount, la carpeta del host debe pertenecer al UID 1000.
3. **Healthcheck**: activa el healthcheck con ruta **`/healthz`**, puerto `80`, esperando `200` (también viene en el `Dockerfile`).
4. **Variables de entorno** (*Environment Variables*):
   - `PUBLIC_URL=https://www.furbytes.xyz`
   - `IP_HEADER=cf-connecting-ip`
   - `ADMIN_EMAIL` y `ADMIN_PASSWORD` (solo para el primer arranque; ver arriba)
   - `COOKIE_DOMAIN=.furbytes.xyz` **solo** si vas a proteger el panel de Coolify (siguiente sección)
   - Opcionales: `EMISOR_RUT`, `EMISOR_DIRECCION`, `FACTURA_INICIAL`...
5. Despliega, entra en `https://www.furbytes.xyz/portal/` con el admin y borra `ADMIN_PASSWORD`.

Copia de seguridad: basta con copiar `portal.db` (y `portal.db-wal` si existe) del volumen, mejor con la app parada o con `sqlite3 portal.db ".backup copia.db"`.

## Proteger el panel de Coolify

Objetivo: que `https://panel.furbytes.xyz` solo se abra con una sesión de **admin** del portal. Traefik (el proxy de Coolify) llama con el middleware **forwardAuth** a `GET /portal/api/forward-auth` antes de cada petición al panel:

- sesión de admin válida → `200` y Traefik deja pasar;
- si no → `302` a `https://www.furbytes.xyz/portal/?next=<URL del panel>`; tras iniciar sesión como admin, el portal devuelve al panel. Solo se aceptan destinos `https://*.furbytes.xyz` (no hay redirección abierta).

El endpoint hace una única consulta por clave primaria y no tiene CSRF ni límite de intentos (es un GET que Traefik repite en cada petición). Como `X-Forwarded-Proto` llega como `http` por el túnel, la URL `next` se construye siempre con `https`.

> ⚠️ **Riesgo de quedarte fuera del panel.** Si el portal se cae, no arranca o hay un error en esta configuración, Traefik bloqueará `panel.furbytes.xyz` y no podrás entrar a Coolify para arreglarlo. Antes de activarlo, comprueba que tienes una de estas salidas:
> - Entrar por **`http://IP-DEL-SERVIDOR:8000`** (el puerto directo de Coolify no pasa por Traefik). Si lo cerraste en el firewall, ábrelo temporalmente o usa un túnel SSH: `ssh -L 8000:localhost:8000 usuario@servidor` y abre `http://localhost:8000`.
> - **Quitar el middleware por SSH**: borra o renombra el archivo dinámico `/data/coolify/proxy/dynamic/furbytes-auth.yaml` y quita la línea `middlewares` del router de Coolify (ver abajo). Traefik recarga los archivos dinámicos solo, sin reiniciar.

### Pasos

1. **Cookie compartida con el subdominio.** En la app del portal añade `COOKIE_DOMAIN=.furbytes.xyz` y vuelve a desplegar. (Cambia el nombre de la cookie a `__Secure-furbytes_sesion`: todos tendrán que iniciar sesión de nuevo.)
2. **Nombre estable del contenedor del portal.** Coolify cambia el nombre del contenedor en cada despliegue, así que Traefik necesita un nombre fijo en la red `coolify`. En la app → *Advanced* → *Custom Docker Options* añade `--network-alias=furbytes-portal` (o el equivalente de tu versión de Coolify) y vuelve a desplegar. Compruébalo desde el servidor:
   ```sh
   docker exec coolify-proxy wget -qO- http://furbytes-portal:80/healthz   # debe responder {"ok":true}
   ```
   (Si `wget` no existe en la imagen del proxy, prueba desde otro contenedor de la red `coolify`.)
3. **Middleware.** En Coolify → *Servers* → tu servidor → *Proxy* → *Dynamic Configurations* (o por SSH en `/data/coolify/proxy/dynamic/`) crea `furbytes-auth.yaml`:
   ```yaml
   http:
     middlewares:
       furbytes-admin:
         forwardAuth:
           address: "http://furbytes-portal:80/portal/api/forward-auth"
           trustForwardHeader: true
           authResponseHeaders:
             - X-Auth-User
   ```
4. **Router del panel.** Coolify define el router de su propio panel en el archivo dinámico `coolify.yaml` (en la misma carpeta) cuando le pones un dominio a la instancia. Añade el middleware al router HTTPS del panel (el que tiene ``Host(`panel.furbytes.xyz`)`` y apunta al servicio `coolify`):
   ```yaml
   http:
     routers:
       coolify-https:          # el nombre puede variar: busca el router con Host(`panel.furbytes.xyz`)
         # ...deja rule, service, entryPoints y tls como están...
         middlewares:
           - furbytes-admin@file
   ```
   Coolify puede regenerar `coolify.yaml` al cambiar el dominio de la instancia o al actualizarse: revisa después de cada actualización que el middleware sigue puesto.
5. **Excepciones necesarias.** Las peticiones que no vienen de tu navegador no tienen la cookie y quedarían bloqueadas. Como mínimo, los **webhooks de GitHub** (despliegue automático: `/webhooks/...`) y, si la usas, la **API de Coolify** con token (`/api/...`). Crea en `furbytes-auth.yaml` un router sin el middleware y con más prioridad, copiando `service`, `entryPoints` y `tls` del router del panel:
   ```yaml
   http:
     routers:
       coolify-sin-login:
         rule: "Host(`panel.furbytes.xyz`) && (PathPrefix(`/webhooks`) || PathPrefix(`/api`))"
         priority: 1000
         entryPoints: [https]
         service: coolify@file   # el mismo servicio que usa el router del panel
         tls: {}                 # igual que en el router del panel (certresolver si lo tiene)
   ```
   Esas rutas siguen protegidas por Coolify (firma del webhook y token de API).
6. Prueba en una ventana privada: `https://panel.furbytes.xyz` debe llevarte al login de `www.furbytes.xyz/portal/`; tras entrar como admin vuelves al panel, donde Coolify pedirá también su propio login (las dos capas son independientes).

## Pagos en línea

Hoy los pagos se registran a mano en el panel. Para integrar Flow, Mercado Pago o Stripe, sigue las instrucciones de `server/pasarela.js`: el cobro se registra siempre con `registrarPago()` de `server/repositorio.js`, que ya actualiza el estado de la factura.
