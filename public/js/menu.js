// Barra lateral móvil (abrir/cerrar con overlay).
document.addEventListener("click", (e) => {
  const sidebar = document.getElementById("sidebar");
  const overlay = document.getElementById("overlay");
  if (!sidebar) return;
  if (e.target.closest(".burger")) { sidebar.classList.add("open"); overlay && overlay.classList.add("show"); return; }
  if (e.target.closest("#overlay") || e.target.closest(".sidebar nav a")) {
    sidebar.classList.remove("open"); overlay && overlay.classList.remove("show");
  }
});
