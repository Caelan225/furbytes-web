<?php

use App\Support\Facturas;
use Illuminate\Support\Facades\Schedule;

// Recordatorios de facturas (uno antes de vencer y otro al vencer). Cada hora, como la app Node: no repite avisos.
Schedule::call(fn () => Facturas::revisarVencimientos())->hourly()->name('recordatorios-facturas')->withoutOverlapping();

// Enlaces de restablecimiento caducados.
Schedule::command('auth:clear-resets')->daily();
