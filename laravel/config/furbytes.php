<?php

// Configuración del negocio (port de server/config.js). Todo se lee del entorno (variables de Coolify).
return [
    'zona' => env('ZONA_HORARIA', 'America/Santiago'),
    'factura_inicial' => (int) env('FACTURA_INICIAL', 1),
    'recordatorio_dias' => (int) env('RECORDATORIO_DIAS', 3),
    'invitacion_horas' => (int) env('INVITE_HOURS', 168),
    'restablecer_horas' => (int) env('RESET_HOURS', 24),
    'verificacion_horas' => (int) env('VERIFY_HOURS', 48),
    'registro_abierto' => env('REGISTRO_ABIERTO', '1') !== '0',
    'postulacion_abierta' => env('POSTULACION_ABIERTA', '1') !== '0',
    'menores_habilitados' => filter_var(env('MENORES_HABILITADOS', false), FILTER_VALIDATE_BOOL),
    'edad_minima' => (int) env('EDAD_MINIMA', 15),
    'emisor' => [
        'nombre' => env('EMISOR_NOMBRE', 'furbytes'),
        'rut' => env('EMISOR_RUT', ''),
        'correo' => env('EMISOR_CORREO', ''),
        'web' => env('EMISOR_WEB', 'furbytes.xyz'),
        'direccion' => env('EMISOR_DIRECCION', ''),
        'nota' => env('NOTA_FACTURA', 'Documento de cobro. No constituye un documento tributario electrónico (SII).'),
    ],
    'cloudflare' => [
        'token' => env('CLOUDFLARE_API_TOKEN', ''),
        'cuenta_id' => env('CLOUDFLARE_ACCOUNT_ID', '04e91ccdfc341d6edef7e9c396f98a03'),
        'zona_id' => env('CLOUDFLARE_ZONE_ID', ''),
        'dominio' => 'furbytes.xyz',
    ],
    // Ruta de libsodium para verificar las contraseñas scrypt heredadas por FFI (se autodetecta si está vacía).
    'libsodium' => env('LIBSODIUM_PATH'),
    // Dominio al que un admin puede volver tras el login (?next=), p. ej. un panel protegido con forward-auth.
    'dominio_next' => ltrim(strtolower(trim((string) env('NEXT_DOMAIN', 'furbytes.xyz'))), '.'),
    'admin_email' => env('ADMIN_EMAIL', ''),
    'admin_password' => env('ADMIN_PASSWORD', ''),
    // Base de datos de la app Node a importar la primera vez (F5).
    'db_node' => env('DB_NODE_PATH', env('DATA_DIR', '/data').'/portal.db'),
];
