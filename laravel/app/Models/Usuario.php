<?php

namespace App\Models;

use App\Models\Concerns\TextosNoNulos;
use Filament\Models\Contracts\FilamentUser;
use Filament\Models\Contracts\HasName;
use Filament\Panel;
use Illuminate\Auth\MustVerifyEmail as VerificaCorreo;
use Illuminate\Contracts\Auth\MustVerifyEmail;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;

class Usuario extends Authenticatable implements FilamentUser, HasName, MustVerifyEmail
{
    use Notifiable, TextosNoNulos, VerificaCorreo;

    const CREATED_AT = 'creado_en';
    const UPDATED_AT = 'actualizado_en';
    const ROLES = ['admin', 'cliente', 'dev', 'tutor'];

    protected $table = 'usuarios';
    protected $dateFormat = 'Y-m-d\TH:i:s.v\Z';
    protected $authPasswordName = 'clave_hash';
    protected $guarded = ['id', 'clave_hash', 'remember_token'];
    protected $hidden = ['clave_hash', 'remember_token'];

    protected function casts(): array
    {
        return ['activo' => 'boolean', 'verificado' => 'boolean', 'clave_hash' => 'hashed'];
    }

    // Filament usa "name" y "password"; las columnas heredadas son "nombre" y "clave_hash".
    public function getNameAttribute(): string
    {
        return (string) ($this->attributes["nombre"] ?? "");
    }

    public function setNameAttribute(?string $valor): void
    {
        $this->attributes["nombre"] = (string) $valor;
    }

    public function setPasswordAttribute(#[\SensitiveParameter] ?string $valor): void
    {
        if ($valor !== null && $valor !== "") {
            $this->attributes["clave_hash"] = \Illuminate\Support\Facades\Hash::isHashed($valor) ? $valor : \Illuminate\Support\Facades\Hash::make($valor);
        }
    }

    public function rolesExtra(): HasMany
    {
        return $this->hasMany(UsuarioRol::class, 'usuario_id');
    }

    // Roles efectivos: el principal más los adicionales. Un admin tiene además todos los demás.
    public function roles(): array
    {
        if ($this->rol === 'admin') {
            return self::ROLES;
        }

        return array_values(array_unique([$this->rol, ...$this->rolesExtra->pluck('rol')->all()]));
    }

    public function tieneRol(string $rol): bool
    {
        return in_array($rol, $this->roles(), true);
    }

    public function esAdmin(): bool
    {
        return $this->rol === 'admin';
    }

    // Cada panel de Filament (admin, cliente, dev, tutor) exige el rol del mismo nombre.
    public function canAccessPanel(Panel $panel): bool
    {
        return $this->activo && $this->tieneRol($panel->getId());
    }

    // "Ver como" (filament-impersonate): solo los admins activos, y nunca a otro admin ni a una cuenta inactiva.
    public function canImpersonate(): bool
    {
        return $this->esAdmin() && $this->activo;
    }

    public function canBeImpersonated(): bool
    {
        return ! $this->esAdmin() && $this->activo;
    }

    public function getFilamentName(): string
    {
        return $this->nombre !== '' ? $this->nombre : $this->email;
    }

    // Verificación de correo: la app Node guardaba un entero "verificado".
    public function hasVerifiedEmail(): bool
    {
        return (bool) $this->verificado;
    }

    public function markEmailAsVerified(): bool
    {
        return $this->forceFill(['verificado' => true])->save();
    }

    public function dev(): HasOne
    {
        return $this->hasOne(Dev::class, 'usuario_id');
    }

    public function buzon(): HasOne
    {
        return $this->hasOne(Buzon::class, 'usuario_id');
    }

    public function servicios(): HasMany
    {
        return $this->hasMany(Servicio::class, 'cliente_id');
    }

    public function facturas(): HasMany
    {
        return $this->hasMany(Factura::class, 'cliente_id');
    }

    public function casos(): HasMany
    {
        return $this->hasMany(Caso::class, 'cliente_id');
    }

    public function casosAsignados(): HasMany
    {
        return $this->hasMany(Caso::class, 'asignado_a');
    }
}
