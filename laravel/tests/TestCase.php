<?php

namespace Tests;

use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Support\Facades\Http;

abstract class TestCase extends BaseTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        // Los tests nunca llaman a servicios reales aunque el entorno traiga credenciales (el build de Coolify
        // pasa sus variables de producción): sin token de Cloudflare salvo que el test lo ponga, y ninguna
        // petición HTTP que el test no haya simulado con Http::fake().
        config(['furbytes.cloudflare.token' => '']);
        Http::preventStrayRequests();
    }
}
