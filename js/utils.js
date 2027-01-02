/* Utilidades: formato de números/fechas, avisos (Toast) y campos de dinero. */

/* Iconos de productos y categorías (Lucide + 4 dibujados aquí). Los datos guardan "ic:nombre";
   los emojis de datos viejos se muestran con el icono equivalente. */
const ICON_PICKER = [
  "drumstick", "beef", "ham", "egg", "flame", "fries", "potato", "corn",
  "soup", "salad", "sandwich", "pizza", "croissant", "popcorn", "wheat", "utensils",
  "cup-soda", "glass-water", "juice", "milk", "coffee", "beer", "wine", "droplet",
  "cake-slice", "cookie", "ice-cream-cone", "dessert", "apple", "citrus", "grape", "package-open",
];
const EMOJI_ICON = {
  "🍗": "drumstick", "🥩": "beef", "🥓": "ham", "🥚": "egg", "🔥": "flame", "🍟": "fries",
  "🥔": "potato", "🌽": "corn", "🍲": "soup", "🥗": "salad", "🥪": "sandwich", "🍕": "pizza",
  "🥐": "croissant", "🍿": "popcorn", "🌾": "wheat", "🍽": "utensils", "🥤": "cup-soda",
  "💧": "droplet", "🧃": "juice", "🥛": "milk", "☕": "coffee", "🍺": "beer", "🍷": "wine",
  "🍰": "cake-slice", "🥧": "cookie", "🍪": "cookie", "🍦": "ice-cream-cone", "🍎": "apple",
  "🍋": "citrus", "🍇": "grape", "📦": "package-open", "🧑‍🍳": "utensils",
};

/* Crear un formateador es lento y una lista lo usa cientos de veces: se crean una sola vez */
const FMT_MONEY = new Intl.NumberFormat(CONFIG.locale, {
  style: "currency",
  currency: CONFIG.currency,
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});
const FMT_NUMBER = new Intl.NumberFormat(CONFIG.locale);

const Utils = {
  formatCurrency(amount) {
    return FMT_MONEY.format(amount || 0);
  },
  formatNumber(num) {
    return FMT_NUMBER.format(num || 0);
  },
  /* Espera a que se deje de escribir. flush() hace ya lo pendiente (y dice si había algo); cancel() lo descarta. */
  debounce(fn, ms = 150) {
    let t = null;
    const run = () => {
      clearTimeout(t);
      t = null;
      fn();
    };
    const later = () => {
      clearTimeout(t);
      t = setTimeout(run, ms);
    };
    later.cancel = () => {
      clearTimeout(t);
      t = null;
    };
    later.flush = () => {
      if (!t) return false;
      run();
      return true;
    };
    return later;
  },
  /* Descarga un script propio la primera vez que se necesita. Si falla, el siguiente intento empieza de nuevo. */
  loadOnce(src) {
    const all = this._scripts || (this._scripts = {});
    if (!all[src]) {
      all[src] = new Promise((res, rej) => {
        const s = document.createElement("script");
        s.src = src;
        const fail = () => {
          delete all[src];
          s.remove();
          rej(new Error("no se pudo descargar " + src.split("/").pop()));
        };
        const t = setTimeout(fail, 10000);
        s.onload = () => {
          clearTimeout(t);
          res();
        };
        s.onerror = () => {
          clearTimeout(t);
          fail();
        };
        document.head.appendChild(s);
      });
    }
    return all[src];
  },
  formatDate(ts) {
    return new Date(ts).toLocaleString(CONFIG.locale, {
      hour: "2-digit",
      minute: "2-digit",
      day: "2-digit",
      month: "2-digit",
    });
  },
  formatDateFull(ts) {
    return new Date(ts).toLocaleString(CONFIG.locale);
  },
  now() {
    try {
      return Cloud.now();
    } catch (e) {
      return Date.now();
    }
  },
  localDate(d) {
    d = d || new Date();
    const z = (n) => String(n).padStart(2, "0");
    return d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate());
  },
  generateId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  },
  csvCell(v) {
    let s = String(v == null ? "" : v);
    if (typeof v !== "number" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  },
  downloadCSV(name, rows) {
    const csv =
      "\ufeff" +
      rows.map((r) => r.map((c) => Utils.csvCell(c)).join(";")).join("\r\n");
    Utils.downloadFile(name, new Blob([csv], { type: "text/csv;charset=utf-8" }));
  },
  downloadFile(name, blob) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  },
  /* Pollos como fracción legible: 9.75 → "9 ¾", 0.5 → "½", 0.125 → "⅛". */
  formatChickens(n) {
    n = Number(n) || 0;
    const sign = n < 0 ? "-" : "";
    n = Math.abs(n);
    let whole = Math.floor(n + 1e-9);
    let eighths = Math.round((n - whole) * 8);
    if (Math.abs(n - (whole + eighths / 8)) > 1e-6) {
      return sign + Utils.formatNumber(Math.round(n * 100) / 100);
    }
    if (eighths === 8) {
      whole += 1;
      eighths = 0;
    }
    /* ⅛ ⅜ ⅝ ⅞ no existen en la tipografía de las cifras (se veían como «%»): se escriben 1/8, 3/8… */
    const frac = ["", "1/8", "¼", "3/8", "½", "5/8", "¾", "7/8"][eighths];
    if (!frac) return sign + whole;
    return sign + (whole ? whole + " " : "") + frac;
  },

  /* Cantidad escrita por una persona: acepta "1/2", "2 1/4", "0,5", "0.5", "¼"... */
  parseQty(value) {
    let s = String(value == null ? "" : value)
      .trim()
      .replace(/\s+/g, " ");
    if (!s) return 0;
    const uni = {
      "⅛": " 1/8",
      "¼": " 1/4",
      "⅜": " 3/8",
      "½": " 1/2",
      "⅝": " 5/8",
      "¾": " 3/4",
      "⅞": " 7/8",
    };
    s = s.replace(/[⅛¼⅜½⅝¾⅞]/g, (c) => uni[c]).trim();
    let m = s.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
    if (m) return +m[1] + +m[2] / (+m[3] || 1);
    m = s.match(/^(\d+)\s*\/\s*(\d+)$/);
    if (m) return +m[1] / (+m[2] || 1);
    const n = parseFloat(s.replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  },

  /* Cantidad para mostrar dentro de un campo de texto (con coma decimal). */
  formatQty(n) {
    n = Number(n) || 0;
    if (!n) return "";
    return String(Math.round(n * 1000) / 1000).replace(".", ",");
  },

  /* Reduce la letra de un texto de una línea hasta que quepa en su caja (mínimo `min` px). */
  fitText(el, min = 11) {
    if (!el) return;
    el.style.fontSize = "";
    if (!el.offsetParent || !el.clientWidth) return;
    let size = parseFloat(getComputedStyle(el).fontSize) || 16;
    while (el.scrollWidth > el.clientWidth + 1 && size > min) {
      size -= 1;
      el.style.fontSize = size + "px";
    }
  },
  sanitizeInput(input) {
    if (!input) return "";
    const d = document.createElement("div");
    d.textContent = String(input);
    return d.innerHTML.replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  },
  /* Foto de un producto: solo una imagen guardada en el registro o un archivo de la propia app; si no, "" */
  imgSrc(v) {
    return /^(data:image\/(jpeg|png|webp|gif);base64,[\w+/=]+|[\w-]+(\/[\w.-]+)*\.\w+)$/.test(v || "") ? v : "";
  },
  validateNumber(value, min = 0) {
    const n = parseFloat(String(value).replace(/\./g, ""));
    return !isNaN(n) && n >= min ? n : null;
  },
  parseFormattedNumber(value) {
    return (
      parseFloat(
        String(value || "0")
          .replace(/\./g, "")
          .replace(/,/g, "."),
      ) || 0
    );
  },
  compressImage(file, maxW = 400, q = 0.7) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const c = document.createElement("canvas");
          let w = img.width,
            h = img.height;
          if (w > maxW) {
            h = (h * maxW) / w;
            w = maxW;
          }
          c.width = w;
          c.height = h;
          c.getContext("2d").drawImage(img, 0, 0, w, h);
          /* Safari no crea WebP: toDataURL devuelve otro tipo y se usa JPEG */
          const webp = c.toDataURL("image/webp", q);
          res(webp.startsWith("data:image/webp") ? webp : c.toDataURL("image/jpeg", q));
        };
        img.onerror = rej;
        img.src = e.target.result;
      };
      r.onerror = rej;
      r.readAsDataURL(file);
    });
  },

  /* Nombre del icono para un valor guardado: "ic:nombre", un emoji viejo o nada. */
  iconName(value) {
    const v = String(value == null ? "" : value).replace(/\uFE0F/g, "").trim();
    if (v.startsWith("ic:")) {
      const n = v.slice(3);
      return ICON_PICKER.includes(n) ? n : "package-open";
    }
    return EMOJI_ICON[v] || "package-open";
  },

  iconHTML(value) {
    return `<i class="ic ic-${this.iconName(value)}"></i>`;
  },

  /* Cuadrícula para elegir icono. Escribe "ic:nombre" en el campo oculto `targetId`. */
  renderIconPicker(boxId, targetId, current) {
    const box = document.getElementById(boxId),
      target = document.getElementById(targetId);
    if (!box || !target) return;
    const sel = current ? this.iconName(current) : "";
    target.value = sel ? "ic:" + sel : "";
    box.innerHTML = ICON_PICKER.map(
      (n) =>
        `<button type="button" class="icon-pick${n === sel ? " active" : ""}" data-icon="${n}" title="${n}" aria-label="Icono ${n}"><i class="ic ic-${n}"></i></button>`,
    ).join("");
    box.onclick = (e) => {
      const b = e.target.closest(".icon-pick");
      if (!b) return;
      box.querySelectorAll(".icon-pick").forEach((x) => x.classList.toggle("active", x === b));
      target.value = "ic:" + b.dataset.icon;
    };
  },

  /* ¿El usuario pidió menos movimiento? */
  reducedMotion() {
    return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  },

  /* Cambia el texto de un total con una animación corta: los números "ruedan"
     hacia arriba si suben y hacia abajo si bajan. El contenedor lleva la clase .roll. */
  roll(el, text, dir) {
    if (!el) return;
    let cur = el.lastElementChild;
    if (!cur) {
      el.innerHTML = "<span></span>";
      el.firstElementChild.textContent = text;
      return;
    }
    if (cur.textContent === text) return;
    /* Si cambia varias veces seguidas, solo queda el último valor */
    Array.from(el.children).forEach((c) => c !== cur && c.remove());
    if (this.reducedMotion() || !cur.animate) {
      cur.textContent = text;
      return;
    }
    const nx = document.createElement("span");
    nx.textContent = text;
    el.appendChild(nx);
    const d = dir >= 0 ? 1 : -1;
    const o = { duration: 260, easing: "cubic-bezier(0.23, 1, 0.32, 1)", fill: "forwards" };
    cur.animate(
      [
        { transform: "translateY(0)", opacity: 1, filter: "blur(0)" },
        { transform: `translateY(${-60 * d}%)`, opacity: 0, filter: "blur(2px)" },
      ],
      o,
    );
    nx.animate(
      [
        { transform: `translateY(${60 * d}%)`, opacity: 0, filter: "blur(2px)" },
        { transform: "translateY(0)", opacity: 1, filter: "blur(0)" },
      ],
      o,
    );
    setTimeout(() => cur.remove(), 280);
  },
};

const Toast = {
  show(msg, type = "info", dur = 2500) {
    const c = document.getElementById("toastContainer"),
      t = document.createElement("div");
    t.className = `toast ${type}`;
    t.textContent = msg;
    c.appendChild(t);
    setTimeout(() => {
      t.classList.add("out");
      setTimeout(() => t.remove(), 220);
    }, dur);
  },
  /* Aviso con un botón (p. ej. «Imprimir comanda»). Se quita solo; el resto de la pantalla sigue
     libre para continuar vendiendo. */
  action(msg, label, fn, type = "success", dur = 9000) {
    const c = document.getElementById("toastContainer"),
      t = document.createElement("div");
    t.className = `toast ${type} has-action`;
    const tx = document.createElement("span");
    tx.className = "toast-msg";
    tx.setAttribute("role", "status");
    tx.textContent = msg;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn btn-primary btn-sm toast-btn";
    b.textContent = label;
    const x = document.createElement("button");
    x.type = "button";
    x.className = "icon-btn toast-x";
    x.setAttribute("aria-label", "Cerrar aviso");
    x.innerHTML = '<i class="ic ic-x"></i>';
    t.append(tx, b, x);
    const close = () => {
      if (t.dataset.out) return;
      t.dataset.out = "1";
      t.classList.add("out");
      setTimeout(() => t.remove(), 220);
    };
    b.onclick = () => {
      if (t.dataset.out) return; /* doble toque */
      close();
      fn();
    };
    x.onclick = close;
    c.appendChild(t);
    setTimeout(close, dur);
  },
  success(m) {
    this.show(m, "success");
  },
  error(m) {
    this.show(m, "error");
  },
  warning(m) {
    this.show(m, "warning");
  },
  info(m) {
    this.show(m, "info");
  },
};

/* Campos de cantidad con fracciones (pollos): aceptan 1/2, 0,5 y traen botones +⅛ +¼ +½ +1. */
function setupQtyInputs() {
  const chips = [
    ["⅛", 0.125],
    ["¼", 0.25],
    ["½", 0.5],
    ["1", 1],
  ];
  document.querySelectorAll(".qty-input").forEach((input) => {
    if (input.dataset.qtyBound) return;
    input.dataset.qtyBound = "1";
    input.inputMode = "decimal";
    input.autocomplete = "off";
    input.addEventListener("input", () => {
      const clean = input.value.replace(/[^0-9.,/ ¼½¾⅛⅜⅝⅞]/g, "");
      if (clean !== input.value) input.value = clean;
    });
    const row = document.createElement("div");
    row.className = "qty-chips";
    row.innerHTML =
      chips
        .map(
          ([label, v]) =>
            `<button type="button" class="qty-chip"
              onclick="app.addQtyChip('${input.id}', ${v})">+${label}</button>`,
        )
        .join("") +
      `<button type="button" class="qty-chip"
        onclick="app.addQtyChip('${input.id}', 0)">Borrar</button>`;
    input.insertAdjacentElement("afterend", row);
  });
}

function setupMoneyInputs() {
  setupQtyInputs();
  document.querySelectorAll(".money-input").forEach((input) => {
    if (input.dataset.setup) return;
    input.dataset.setup = "1";
    input.type = "text";
    input.inputMode = "numeric";
    const update = () => {
      const raw = input.value.replace(/\D/g, "");
      /* Campo borrado = vacío, no «0»: en un conteo de caja no es lo mismo */
      const formatted = raw && new Intl.NumberFormat(CONFIG.locale).format(raw);
      const cursor = input.selectionStart || input.value.length;
      const oldLen = input.value.length;
      input.value = formatted;
      const newLen = formatted.length;
      const diff = newLen - oldLen;
      try {
        input.setSelectionRange(cursor + diff, cursor + diff);
      } catch (e) {}
    };
    input.addEventListener("input", update);
    input.addEventListener("focus", () => {
      if (input.value === "0") input.value = "";
    });
  });
}
