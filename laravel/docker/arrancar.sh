#!/bin/sh
# Arranque del contenedor: prepara la base de datos y levanta FrankenPHP y el programador de tareas.
set -e
cd /app

# APP_KEY: si Coolify no la define, se genera una sola vez y se guarda en el volumen (no cambia entre despliegues).
if [ -z "$APP_KEY" ]; then
  if [ ! -s /data/app.key ]; then
    php -r 'echo "base64:".base64_encode(random_bytes(32));' > /data/app.key
    chmod 600 /data/app.key
  fi
  APP_KEY="$(cat /data/app.key)"
  export APP_KEY
fi

touch "$DB_DATABASE"
php artisan optimize
php artisan filament:optimize
# Migraciones, importación única desde la base Node (que queda intacta como respaldo), contenido y admin inicial.
php artisan furbytes:arrancar

# Recordatorios de facturas y limpieza (cada hora / cada día). Si se cae, se reinicia.
( while true; do php artisan schedule:work || sleep 10; done ) &

exec frankenphp php-server --root /app/public --listen :80
