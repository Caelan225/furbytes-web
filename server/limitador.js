// Límite de intentos fallidos en memoria (ventana deslizante).
// Al reiniciar el contenedor se vacía; para un único contenedor es suficiente.
export class Limitador {
  constructor({ max, ventanaMin }) {
    this.max = max;
    this.ventana = ventanaMin * 60_000;
    this.registros = new Map();
  }

  #vigentes(clave, ahora = Date.now()) {
    const lista = this.registros.get(clave);
    if (!lista) return [];
    const vigentes = lista.filter((t) => ahora - t < this.ventana);
    if (vigentes.length) this.registros.set(clave, vigentes);
    else this.registros.delete(clave);
    return vigentes;
  }

  bloqueado(clave) {
    return this.#vigentes(clave).length >= this.max;
  }

  fallo(clave) {
    const vigentes = this.#vigentes(clave);
    vigentes.push(Date.now());
    this.registros.set(clave, vigentes.slice(-this.max));
  }

  limpiar(clave) {
    this.registros.delete(clave);
  }

  // Segundos hasta que vuelva a haber un intento disponible.
  segundosRestantes(clave) {
    const vigentes = this.#vigentes(clave);
    if (vigentes.length < this.max) return 0;
    const libera = vigentes[vigentes.length - this.max] + this.ventana;
    return Math.max(1, Math.ceil((libera - Date.now()) / 1000));
  }

  purgar() {
    for (const clave of [...this.registros.keys()]) this.#vigentes(clave);
  }
}
