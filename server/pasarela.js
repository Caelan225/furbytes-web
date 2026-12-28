// =====================================================================================
// PUNTO DE INTEGRACIÓN PARA PASARELAS DE PAGO (Flow, Mercado Pago, Stripe...)
// =====================================================================================
// Hoy los pagos se registran a mano desde el panel de admin. Para cobrar en línea:
//
// 1. Implementa aquí `iniciarPagoEnLinea(factura)`: crea el cobro en la pasarela con el
//    saldo pendiente (factura.saldo, en centésimas: divide entre 100 y respeta los
//    decimales de la moneda) y devuelve la URL de pago a la que redirigir al cliente.
//    Guarda las claves de la pasarela en variables de entorno, nunca en el código.
//
// 2. Añade en server/rutas/cliente.js una ruta POST /facturas/:id/pagar que compruebe que la
//    factura es del cliente (facturaBase(db, id, { clienteId: req.usuario.id, sinBorradores: true }))
//    y que está pendiente, y devuelva { url } con el resultado del paso 1.
//
// 3. Crea un webhook (p. ej. POST /api/pasarela/webhook) FUERA de la protección CSRF y sin
//    sesión, que:
//      - verifique la firma de la notificación con el secreto de la pasarela;
//      - consulte el estado del pago en la API de la pasarela (no confíes solo en el aviso);
//      - sea idempotente (guarda el id de la transacción en pagos.referencia y no lo registres dos veces);
//      - registre el cobro con `registrarPago(db, { facturaId, importe, fecha, metodo: 'flow' | 'mercadopago' | ..., referencia })`
//        de server/repositorio.js, que ya actualiza el estado de la factura.
//
// 4. Si la pasarela carga scripts o formularios propios, amplía la CSP en server/seguridad.js
//    solo con sus dominios.
// =====================================================================================
import { ErrorHttp } from './validar.js';

export async function iniciarPagoEnLinea(/* factura */) {
  throw new ErrorHttp(501, 'El pago en línea todavía no está disponible.');
}
