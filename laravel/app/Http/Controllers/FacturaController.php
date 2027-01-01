<?php

namespace App\Http\Controllers;

use App\Models\Factura;

// Vista de una factura lista para imprimir o guardar como PDF (Ctrl+P). La ven los admins y el cliente dueño.
class FacturaController extends Controller
{
    public function ver(Factura $factura)
    {
        $u = auth()->user();
        abort_unless($u && $u->activo && ($u->esAdmin() || ($factura->cliente_id === $u->id && $factura->estado !== 'borrador')), 404);
        $factura->load(['cliente', 'lineas', 'pagos']);

        return view('factura', ['f' => $factura, 'emisor' => config('furbytes.emisor'),
            'volver' => $u->esAdmin() ? "/portal/admin/facturas/{$factura->id}/editar" : '/portal/cliente/facturas']);
    }
}
