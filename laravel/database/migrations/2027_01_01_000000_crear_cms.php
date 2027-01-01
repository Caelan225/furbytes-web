<?php

// Contenido editable del sitio público desde el panel de admin (antes estaba escrito a mano en index.html
// y contacto.html). Los textos sueltos (hero, encabezados, contacto, pie) viven en la tabla "ajustes"
// con claves "sitio.*".

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // "¿Qué puedo hacer por ti?"
        Schema::create('ofertas', function (Blueprint $t) {
            $t->id();
            $t->string('titulo');
            $t->string('icono')->default('web');
            $t->text('descripcion')->nullable();
            $t->unsignedInteger('orden')->default(0);
            $t->boolean('visible')->default(true);
            $t->timestamps();
        });

        // "Stack y experiencia" (barras de dominio por área).
        Schema::create('habilidades', function (Blueprint $t) {
            $t->id();
            $t->string('area');
            $t->string('detalle')->nullable();
            $t->unsignedTinyInteger('nivel')->default(50);
            $t->unsignedInteger('orden')->default(0);
            $t->boolean('visible')->default(true);
            $t->timestamps();
        });

        Schema::create('proyectos', function (Blueprint $t) {
            $t->id();
            $t->string('titulo');
            $t->string('slug')->unique();
            $t->text('resumen')->nullable();
            $t->longText('cuerpo')->nullable();
            $t->json('etiquetas')->nullable();
            $t->string('imagen')->nullable();
            $t->json('galeria')->nullable();
            $t->string('enlace')->nullable();
            $t->unsignedInteger('orden')->default(0);
            $t->boolean('destacado')->default(true);
            $t->boolean('publicado')->default(true);
            $t->timestamps();
        });

        // "Cómo trabajo".
        Schema::create('pasos', function (Blueprint $t) {
            $t->id();
            $t->string('etiqueta')->nullable();
            $t->string('titulo');
            $t->text('descripcion')->nullable();
            $t->unsignedInteger('orden')->default(0);
            $t->timestamps();
        });

        // Preguntas frecuentes (página de contacto).
        Schema::create('preguntas', function (Blueprint $t) {
            $t->id();
            $t->string('pregunta');
            $t->text('respuesta');
            $t->unsignedInteger('orden')->default(0);
            $t->boolean('visible')->default(true);
            $t->timestamps();
        });

        Schema::create('articulos', function (Blueprint $t) {
            $t->id();
            $t->string('titulo');
            $t->string('slug')->unique();
            $t->text('resumen')->nullable();
            $t->longText('cuerpo');
            $t->string('portada')->nullable();
            $t->json('etiquetas')->nullable();
            $t->foreignId('autor_id')->nullable()->constrained('usuarios')->nullOnDelete();
            $t->timestamp('publicado_en')->nullable()->index();
            $t->timestamps();
        });
    }

    public function down(): void
    {
        foreach (['articulos', 'preguntas', 'pasos', 'proyectos', 'habilidades', 'ofertas'] as $t) {
            Schema::dropIfExists($t);
        }
    }
};
