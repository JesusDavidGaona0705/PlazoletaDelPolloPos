/* Sonido de venta («Con mucho gusto»), como en Nequi.
   - Suena una vez al cobrar una venta pagada (caja o mesa) y al cobrar un fiado.
   - Preferencias POR EQUIPO en localStorage `pos_sale_sound` = {enabled, volume}. No se sincronizan.
   - Audio propio del equipo en IndexedDB (base 'pos_sound', almacén 'files', clave 'custom').
   - Nunca lanza errores ni detiene el cobro o la impresión: si algo falla, simplemente no suena. */
const SALE_SOUND_KEY = "pos_sale_sound";
const SALE_SOUND_DEFAULT_SRC = "sounds/venta.mp3";
const SALE_SOUND_MAX_BYTES = 1024 * 1024;

const SaleSoundDB = {
  available() {
    try {
      return typeof indexedDB !== "undefined" && !!indexedDB;
    } catch (e) {
      return false;
    }
  },
  open() {
    return new Promise((res, rej) => {
      if (!this.available()) return rej(new Error("sin IndexedDB"));
      let rq;
      try {
        rq = indexedDB.open("pos_sound", 1);
      } catch (e) {
        return rej(e);
      }
      rq.onupgradeneeded = () => {
        const db = rq.result;
        if (!db.objectStoreNames.contains("files")) db.createObjectStore("files");
      };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error || new Error("IndexedDB"));
      rq.onblocked = () => rej(new Error("IndexedDB bloqueada"));
    });
  },
  async run(mode, fn) {
    const db = await this.open();
    try {
      return await new Promise((res, rej) => {
        const tx = db.transaction("files", mode);
        const r = fn(tx.objectStore("files"));
        tx.oncomplete = () => res(r && "result" in r ? r.result : undefined);
        tx.onerror = () => rej(tx.error || new Error("IndexedDB"));
        tx.onabort = () => rej(tx.error || new Error("IndexedDB"));
      });
    } finally {
      try {
        db.close();
      } catch (e) {}
    }
  },
  get() {
    return this.run("readonly", (st) => st.get("custom"));
  },
  put(rec) {
    return this.run("readwrite", (st) => st.put(rec, "custom"));
  },
  del() {
    return this.run("readwrite", (st) => st.delete("custom"));
  },
};

Object.assign(POSApp.prototype, {
  getSaleSoundPrefs() {
    let p = {};
    try {
      p = JSON.parse(localStorage.getItem(SALE_SOUND_KEY) || "{}") || {};
    } catch (e) {
      p = {};
    }
    const vol = Number(p.volume);
    return {
      enabled: p.enabled !== false,
      volume: Number.isFinite(vol) ? Math.min(1, Math.max(0, vol)) : 0.8,
    };
  },

  setSaleSoundPrefs(patch) {
    const p = Object.assign(this.getSaleSoundPrefs(), patch || {});
    try {
      localStorage.setItem(SALE_SOUND_KEY, JSON.stringify(p));
    } catch (e) {}
    this.updateSaleSoundButton();
    return p;
  },

  /* Prepara el reproductor (uno solo, reutilizado) y carga el audio propio si existe. */
  initSaleSound() {
    if (this._saleAudio) return this._saleSoundReady || Promise.resolve();
    try {
      if (typeof Audio === "undefined") return Promise.resolve();
      const a = new Audio();
      a.preload = "auto";
      a.src = SALE_SOUND_DEFAULT_SRC;
      this._saleAudio = a;
      this._saleSoundName = "";
    } catch (e) {
      this._saleAudio = null;
      return Promise.resolve();
    }
    this.updateSaleSoundButton();
    this._saleSoundReady = (async () => {
      try {
        const rec = SaleSoundDB.available() ? await SaleSoundDB.get() : null;
        if (rec && rec.blob) this.useSaleSoundBlob(rec.blob, rec.name);
      } catch (e) {
        /* Sin audio propio: queda el predeterminado */
      }
    })();
    return this._saleSoundReady;
  },

  useSaleSoundBlob(blob, name) {
    try {
      if (this._saleSoundUrl) URL.revokeObjectURL(this._saleSoundUrl);
      this._saleSoundUrl = URL.createObjectURL(blob);
      this._saleSoundName = String(name || "Audio propio").slice(0, 80);
      if (this._saleAudio) {
        this._saleAudio.src = this._saleSoundUrl;
        this._saleAudio.load && this._saleAudio.load();
      }
    } catch (e) {}
  },

  /* Suena al cobrar. force = true para «Probar» (suena aunque esté silenciado). */
  playSaleSound(force) {
    try {
      const p = this.getSaleSoundPrefs();
      if (!p.enabled && !force) return;
      if (!this._saleAudio) this.initSaleSound();
      const a = this._saleAudio;
      if (!a) return;
      try {
        a.pause && a.pause();
        a.currentTime = 0;
      } catch (e) {}
      a.volume = p.volume;
      const r = a.play();
      if (r && typeof r.catch === "function") r.catch(() => {});
    } catch (e) {
      /* El sonido nunca debe molestar al cobro */
    }
  },

  updateSaleSoundButton() {
    const i = document.querySelector("#saleSoundBtn i");
    if (i)
      i.className = this.getSaleSoundPrefs().enabled
        ? "ic ic-volume-2"
        : "ic ic-volume-x";
  },

  /* ---------- ventana: sección «Sonido de venta» (todos los roles) ---------- */
  renderSaleSoundSettings() {
    const p = this.getSaleSoundPrefs();
    const $ = (id) => document.getElementById(id);
    if (!$("ssEnabled")) return;
    $("ssEnabled").checked = p.enabled;
    $("ssVolume").value = String(Math.round(p.volume * 100));
    $("ssVolumeVal").textContent = Math.round(p.volume * 100) + "%";
    $("ssCurrent").textContent = this._saleSoundName
      ? this._saleSoundName
      : "Predeterminado («Con mucho gusto»)";
    $("ssReset").style.display = this._saleSoundName ? "" : "none";
    $("saleSoundBox").classList.toggle("is-off", !p.enabled);
  },

  /* El altavoz del encabezado: abre solo la sección de sonido (empleados y admin) */
  openSaleSoundSettings() {
    this.setReceiptModalMode(false);
    this.showModal("receiptSettingsModal");
    this.initSaleSound().then(() => this.renderSaleSoundSettings());
    this.renderSaleSoundSettings();
  },

  /* full = true: ajustes de factura completos (solo admin). false: solo sonido. */
  setReceiptModalMode(full) {
    const show = !!full && this.currentRole === "admin";
    const fields = document.getElementById("rcFields");
    const foot = document.getElementById("rcFooterBar");
    if (fields) fields.style.display = show ? "" : "none";
    if (foot) foot.style.display = show ? "" : "none";
    /* Solo sonido: el título de la ventana ya lo dice */
    const st = document.getElementById("saleSoundTitle");
    if (st) st.style.display = show ? "" : "none";
    const t = document.getElementById("rcModalTitle");
    if (t)
      t.innerHTML = show
        ? '<i class="ic ic-receipt"></i> Ajustes de factura'
        : '<i class="ic ic-volume-2"></i> Sonido de venta';
  },

  toggleSaleSound(on) {
    this.setSaleSoundPrefs({ enabled: !!on });
    this.renderSaleSoundSettings();
    Toast.info(on ? "Sonido de venta activado" : "Sonido de venta silenciado");
  },

  setSaleSoundVolume(v, preview) {
    const n = Math.min(100, Math.max(0, parseInt(v, 10) || 0));
    this.setSaleSoundPrefs({ volume: n / 100 });
    const lbl = document.getElementById("ssVolumeVal");
    if (lbl) lbl.textContent = n + "%";
    if (preview) this.playSaleSound(true);
  },

  testSaleSound() {
    if (!this._saleAudio) this.initSaleSound();
    const a = this._saleAudio;
    if (!a) {
      Toast.error("Este navegador no puede reproducir sonido");
      return;
    }
    try {
      a.pause && a.pause();
      a.currentTime = 0;
      a.volume = this.getSaleSoundPrefs().volume;
      const r = a.play();
      if (r && typeof r.catch === "function")
        r.catch(() =>
          Toast.warning(
            "No se pudo reproducir. Revisa el volumen del equipo o elige otro audio.",
          ),
        );
    } catch (e) {
      Toast.warning("No se pudo reproducir el sonido");
    }
  },

  chooseSaleSoundFile() {
    const f = document.getElementById("ssFile");
    if (f) {
      f.value = "";
      f.click();
    }
  },

  /* Comprueba que el navegador puede abrir el archivo antes de guardarlo. */
  checkAudioBlob(blob) {
    return new Promise((res) => {
      let url = "";
      let done = false;
      const end = (ok) => {
        if (done) return;
        done = true;
        try {
          URL.revokeObjectURL(url);
        } catch (e) {}
        res(ok);
      };
      try {
        url = URL.createObjectURL(blob);
        const t = new Audio();
        t.preload = "metadata";
        t.onloadedmetadata = () => end(true);
        t.oncanplaythrough = () => end(true);
        t.onerror = () => end(false);
        t.src = url;
        setTimeout(() => end(true), 4000);
      } catch (e) {
        end(true);
      }
    });
  },

  async pickSaleSoundFile(input) {
    const file = input && input.files && input.files[0];
    if (input) input.value = "";
    if (!file) return;
    if (!/^audio\//i.test(file.type || "")) {
      Toast.error("Ese archivo no es un audio. Elige un MP3, M4A, WAV u OGG.");
      return;
    }
    if (file.size > SALE_SOUND_MAX_BYTES) {
      const mb = (file.size / 1048576).toFixed(1).replace(".", ",");
      Toast.error(
        `El audio pesa ${mb} MB y el máximo es 1 MB. Recórtalo a 1-3 segundos.`,
      );
      return;
    }
    if (!SaleSoundDB.available()) {
      Toast.error("Este navegador no permite guardar un audio propio.");
      return;
    }
    if (!(await this.checkAudioBlob(file))) {
      Toast.error("Este equipo no puede reproducir ese archivo. Prueba con un MP3.");
      return;
    }
    try {
      await SaleSoundDB.put({
        blob: file,
        name: file.name,
        type: file.type,
        size: file.size,
        at: Date.now(),
      });
    } catch (e) {
      Toast.error(
        "No se pudo guardar el audio en este equipo (¿navegación privada o sin espacio?).",
      );
      return;
    }
    if (!this._saleAudio) this.initSaleSound();
    this.useSaleSoundBlob(file, file.name);
    this.renderSaleSoundSettings();
    Toast.success("Audio guardado en este equipo");
    this.playSaleSound(true);
  },

  async resetSaleSound() {
    try {
      if (SaleSoundDB.available()) await SaleSoundDB.del();
    } catch (e) {
      Toast.error("No se pudo quitar el audio propio");
      return;
    }
    try {
      if (this._saleSoundUrl) URL.revokeObjectURL(this._saleSoundUrl);
    } catch (e) {}
    this._saleSoundUrl = "";
    this._saleSoundName = "";
    if (this._saleAudio) {
      try {
        this._saleAudio.src = SALE_SOUND_DEFAULT_SRC;
        this._saleAudio.load && this._saleAudio.load();
      } catch (e) {}
    }
    this.renderSaleSoundSettings();
    Toast.success("Se usa el sonido predeterminado");
  },
});

/* Precarga al abrir la app (sin bloquear el arranque) */
window.addEventListener("load", () => {
  try {
    if (typeof app !== "undefined" && app && app.initSaleSound) app.initSaleSound();
  } catch (e) {}
});
