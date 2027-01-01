/* App instalable: registro del service worker, paso a la versión nueva y botón «Instalar». */

const PWA = (() => {
  let deferred = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e;
    try {
      if (typeof Cloud !== "undefined") Cloud.renderModal();
    } catch (x) {}
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
  });
  function register() {
    if (!("serviceWorker" in navigator) || !/^https?:$/.test(location.protocol))
      return;
    /* Después de cargar la página: guardar los archivos no compite con abrir la app */
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start);
  }

  /* ---------- paso a la versión nueva ----------
     El service worker la descarga por detrás y queda en espera. Se aplica al tocar «Actualizar», al
     salir de la app sin nada pendiente, o al cerrarla y abrirla. Nunca con trabajo a medias. */
  let reg = null,
    stale = false /* otra pestaña ya activó una versión distinta de la que corre aquí */,
    asked = false,
    lastCheck = 0;

  /* ¿Algo se perdería al recargar? Pedido, mesa, ventana abierta, entrada de mercancía o un campo escrito */
  function busy() {
    const where = app.currentRole ? ".section.active" : "#loginScreen";
    return (
      app.hasWorkInProgress() ||
      app.entryQty().size > 0 ||
      !!app._entryRaw ||
      Array.from(document.querySelectorAll(`${where} input, ${where} textarea`)).some(
        (i) => !/checkbox|radio|hidden/.test(i.type) && i.value !== i.defaultValue,
      ) ||
      Cloud.info().pendingWrites > 0 /* se está enviando una venta: esperar la confirmación */
    );
  }
  const pending = () => stale || !!(reg && reg.waiting && navigator.serviceWorker.controller);
  function apply() {
    if (!pending() || busy()) return;
    asked = true;
    if (stale) {
      app.allowUnload();
      location.reload();
    } else reg.waiting.postMessage({ activar: true });
  }
  function offer() {
    if (!pending() || busy()) return;
    Toast.action(
      "Hay una versión nueva de la app",
      "Actualizar",
      () =>
        busy()
          ? Toast.warning("Termina lo que tienes abierto y vuelve a intentarlo")
          : apply(),
      "info",
      15000,
    );
  }
  function check() {
    if (Date.now() - lastCheck < 10 * 60000) return;
    lastCheck = Date.now();
    reg.update().catch(() => {}); /* sin internet: se intenta la próxima vez */
  }
  async function start() {
    const sw = navigator.serviceWorker;
    try {
      reg = await sw.register("sw.js");
    } catch (e) {
      return;
    }
    lastCheck = Date.now(); /* abrir la página ya busca versión nueva */
    const ready = () => {
      if (!reg.waiting) return;
      /* Viene de la 2.12 (abría desde la red): esta página ya es la nueva, se activa sin recargar */
      reg.waiting.postMessage({ activar: true, v: APP_VERSION });
      setTimeout(offer, 1000);
    };
    ready();
    reg.addEventListener("updatefound", () => {
      const w = reg.installing;
      w.addEventListener("statechange", () => w.state === "installed" && ready());
    });
    sw.addEventListener("controllerchange", async () => {
      /* ¿La versión que se acaba de activar es la de esta página? config.js ya sale de la copia nueva */
      const cfg = await fetch("js/config.js").then((r) => r.text(), () => "");
      stale = !cfg.includes(`"${APP_VERSION}"`);
      if (asked || document.hidden) apply();
      else offer();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) return apply();
      check();
      offer();
    });
    setInterval(check, 30 * 60000);
  }
  return {
    canInstall: () => !!deferred,
    install: async () => {
      if (!deferred) return;
      deferred.prompt();
      try {
        await deferred.userChoice;
      } catch (e) {}
      deferred = null;
      try {
        Cloud.renderModal();
      } catch (e) {}
    },
    register,
  };
})();
