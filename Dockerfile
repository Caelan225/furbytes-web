# furbytes.xyz: sitio y portal en Laravel 13 + Filament 5, servido por FrankenPHP (PHP 8.4).
# La base de datos SQLite vive en el volumen /data, junto a la base de la app Node anterior (portal.db),
# que se importa la primera vez y queda intacta como respaldo.

FROM dunglas/frankenphp:1-php8.4-alpine AS base
RUN install-php-extensions pdo_sqlite intl ffi zip opcache pcntl bcmath \
 && apk add --no-cache libsodium libcap \
 && ln -sf "$(ls /usr/lib/libsodium.so.* | head -n1)" /usr/lib/libsodium-furbytes.so \
 # Mismo uid/gid que el usuario "node" de la imagen anterior: así puede escribir en el volumen /data que ya existe.
 && addgroup -g 1000 furbytes && adduser -D -u 1000 -G furbytes furbytes
ENV LIBSODIUM_PATH=/usr/lib/libsodium-furbytes.so
COPY laravel/docker/php.ini /usr/local/etc/php/conf.d/zz-furbytes.ini
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer
WORKDIR /app

# Etapa de pruebas: si los tests de Pest fallan, la imagen no se construye y Coolify no despliega.
# Pest corre con el entorno vacío: Coolify pasa al build sus variables de producción (tokens, SMTP) y los tests
# no deben verlas ni llamar a servicios reales.
FROM base AS prueba
COPY laravel/composer.json laravel/composer.lock ./
RUN composer install --no-interaction --no-progress --no-scripts --prefer-dist
COPY laravel/ ./
RUN composer dump-autoload \
 && cp .env.example .env && php artisan key:generate --force \
 && env -i PATH="$PATH" HOME=/tmp LIBSODIUM_PATH="$LIBSODIUM_PATH" php vendor/bin/pest \
 && touch /tmp/pruebas-ok

FROM base
ENV APP_ENV=production \
    APP_DEBUG=false \
    LOG_CHANNEL=stderr \
    DB_CONNECTION=sqlite \
    DB_DATABASE=/data/furbytes.sqlite \
    DB_NODE_PATH=/data/portal.db \
    DATA_DIR=/data \
    SESSION_LIFETIME=720 \
    SESSION_SECURE_COOKIE=true \
    TZ=America/Santiago \
    XDG_CONFIG_HOME=/tmp/caddy \
    XDG_DATA_HOME=/tmp/caddy

COPY laravel/composer.json laravel/composer.lock ./
RUN composer install --no-dev --no-interaction --no-progress --no-scripts --prefer-dist
COPY laravel/ ./
RUN composer dump-autoload --optimize --no-dev \
 && php artisan filament:assets \
 && rm -f .env database/database.sqlite \
 && mkdir -p /data storage/framework/cache storage/framework/sessions storage/framework/views storage/logs bootstrap/cache \
 && chown -R furbytes:furbytes /data storage bootstrap/cache \
 && chmod +x docker/arrancar.sh \
 # Sin root: permite a FrankenPHP abrir el puerto 80.
 && setcap CAP_NET_BIND_SERVICE=+eip /usr/local/bin/frankenphp
# Obliga a BuildKit a ejecutar la etapa de pruebas.
COPY --from=prueba /tmp/pruebas-ok /tmp/pruebas-ok

VOLUME ["/data"]
USER furbytes
EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -qO- "http://127.0.0.1/healthz" >/dev/null || exit 1

CMD ["/app/docker/arrancar.sh"]
