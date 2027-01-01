<?php

use App\Http\Controllers\CorreoController;
use Illuminate\Support\Facades\Route;

// Correo entrante desde el Worker de Cloudflare (autenticado con el secreto del Worker, sin sesión).
Route::post('/correo/entrante', [CorreoController::class, 'entrante'])->middleware('throttle:120,1');
