// Oculta en la web pública los enlaces a módulos que un admin desactivó (atributo data-modulo).
(async () => {
  try {
    const r = await fetch('/api/modulos', { headers: { Accept: 'application/json' } });
    if (!r.ok) return;
    const { modulos } = await r.json();
    for (const nodo of document.querySelectorAll('[data-modulo]')) {
      if (modulos[nodo.dataset.modulo] === false) nodo.hidden = true;
    }
  } catch {
    // Sin conexión con la API: se deja todo visible.
  }
})();
