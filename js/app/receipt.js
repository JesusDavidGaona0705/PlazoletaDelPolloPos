/* Factura: diseño (térmica 80 mm en blanco y negro / digital a color),
   impresión, aviso «¿imprimir?» después de cobrar y ajustes del local. */

const QR_LIB = "vendor/qr/qrcode.js";
const IMAGE_LIB = "vendor/html-to-image/html-to-image.js";

const RECEIPT_DEFAULTS = {
  id: "receipt",
  name: "La Plazoleta del Pollo",
  slogan: "¡Gracias por preferirnos!",
  phone: "+57 320 9884346",
  whatsapp: "573209884346",
  address: "Calle 4 #3-07, Barrio Tamarindo",
  nit: "",
  footer: "Escríbenos por WhatsApp para tus pedidos",
  paper: 80,
  mode: "ask",
  qr: true,
};

Object.assign(POSApp.prototype, {
  /* ---------- ajustes (se sincronizan: colección «settings») ---------- */
  getReceiptCfg() {
    const s = (this.state.settings || []).find((x) => x.id === "receipt") || {};
    return Object.assign({}, RECEIPT_DEFAULTS, s);
  },

  /* Consecutivo de facturas: contador sincronizado (no se reinicia al cerrar el día). */
  localMaxInvoice() {
    const all = [
      ...(this.state.sales || []),
      ...(this.state.pendingSales || []),
    ];
    /* parseInt: los números provisionales («124-K3») cuentan por su parte numérica */
    const maxUsed = all.reduce((m, s) => Math.max(m, parseInt(s.number, 10) || 0), 0);
    return Math.max(+this.state.invoiceSeq || 0, maxUsed);
  },

  /* Con internet, Firebase reparte el número (transacción: dos cajas nunca reciben el mismo).
     Sin internet, número provisional con la marca de esta caja («124-K3») para no chocar con otra. */
  async nextInvoiceNumber() {
    const floor = this.localMaxInvoice();
    let n = null;
    if (typeof Cloud !== "undefined" && Cloud.reserveInvoice) {
      try {
        n = await Cloud.reserveInvoice(floor);
      } catch (e) {}
    }
    if (n) {
      this.state.invoiceSeq = n;
      return n;
    }
    n = floor + 1;
    this.state.invoiceSeq = n;
    const syncing = typeof Cloud !== "undefined" && Cloud.info && Cloud.info().status !== "local";
    return syncing && Cloud.deviceTag ? n + "-" + Cloud.deviceTag() : n;
  },

  currentUserLabel() {
    /* Nombre de la persona; si aún no tiene, su rol. Nunca el correo. */
    if (this.accountName) return this.accountName;
    return this.currentRole === "admin" ? "Administrador" : "Empleado";
  },

  /* ---------- librerías de la factura (QR e imagen) ----------
     Son grandes y solo se usan aquí: se descargan al abrir el cobro o la factura. */
  preloadReceiptLibs() {
    if (this.getReceiptCfg().mode === "never") return;
    [QR_LIB, IMAGE_LIB].forEach((u) => Utils.loadOnce(u).catch(() => {}));
  },

  /* Sigue con `fn` cuando el QR esté listo. Si no se pudo cargar, avisa y la factura sale sin él. */
  withQR(fn) {
    if (!this.getReceiptCfg().qr || typeof qrcode === "function") return fn();
    Utils.loadOnce(QR_LIB)
      .catch(() => Toast.warning("No se pudo cargar el código QR: la factura sale sin él"))
      .then(fn);
  },

  /* ---------- diseño de la factura ---------- */
  receiptMoney(n) {
    return Utils.formatCurrency(n);
  },

  /* Rutas absolutas de la tipografía: la factura se abre en un marco/ventana aparte */
  receiptFontCSS() {
    const base = new URL(".", location.href).href;
    return `@font-face{font-family:"Geist";font-weight:100 900;src:url("${base}vendor/geist/geist-latin-wght-normal.woff2") format("woff2-variations")}
@font-face{font-family:"Geist Mono";font-weight:100 900;src:url("${base}vendor/geist/geist-mono-latin-wght-normal.woff2") format("woff2-variations")}`;
  },

  /* Diseño de la factura. mode: "print" (térmica, blanco y negro puro), "screen" (vista previa)
     o "image" (la que se envía por WhatsApp). Todo el CSS va dentro de .rcpt para poder
     insertarlo en la página sin chocar con los estilos de la app. */
  receiptParts(s, mode) {
    const c = this.getReceiptCfg();
    const e = (v) => Utils.sanitizeInput(String(v == null ? "" : v));
    const print = mode === "print";
    const image = mode === "image";
    const pending = s.status !== "pagado";
    const client = (this.state.clients || []).find((x) => x.id === s.clientId);
    const dt = new Date(s.timestamp);
    const p2 = (n) => String(n).padStart(2, "0");
    const when = `${p2(dt.getDate())}/${p2(dt.getMonth() + 1)}/${dt.getFullYear()} · ${p2(dt.getHours())}:${p2(dt.getMinutes())}`;
    const num = s.number ? String(s.number).padStart(6, "0") : "";
    const subtotal = (s.items || []).reduce((t, i) => t + i.price * i.quantity, 0);
    const money = (n) => this.receiptMoney(n);
    const delivery = this.saleDelivery(s);
    const abonado = this.saleAbonado(s);
    const saldo = this.saleSaldo(s);
    const who = s.invoiceName || s.customer || "Cliente";
    const line = (a, b, cls) =>
      `<div class="kv ${cls || ""}"><span>${a}</span><b>${b}</b></div>`;
    const rows = (s.items || [])
      .map(
        (i) => `<div class="it"><div class="nm">${e(i.name)}</div>
          <div class="ln"><span class="mono">${Utils.formatNumber(i.quantity)} × ${money(i.price)}</span><b class="mono">${money(i.price * i.quantity)}</b></div></div>`,
      )
      .join("");
    let pay = "";
    const metodo = { efectivo: "Efectivo", transferencia: "Transferencia", mixto: "Mixto" }[s.paymentMethod] || "Efectivo";
    if (abonado > 0) pay += line("Abonado antes", money(abonado));
    if (abonado > 0 && !pending && saldo <= 0) {
      pay += line("Pago", "Con abonos");
    } else if (s.paymentMethod === "mixto") {
      pay += line("Efectivo", money(s.mixtoEfectivo || 0));
      pay += line("Transferencia", money(s.mixtoTransferencia || 0));
    } else {
      pay += line("Pago", metodo);
      if (s.paymentMethod === "efectivo" && s.cashReceived && !pending) {
        pay += line("Recibido", money(s.cashReceived));
        pay += line("Cambio", money(s.change || 0));
      }
    }
    let qr = "";
    if (c.qr && typeof qrcode === "function") {
      try {
        const q = qrcode(0, "M");
        q.addData("https://wa.me/" + String(c.whatsapp).replace(/\D/g, ""));
        q.make();
        qr = `<div class="qr">${q.createSvgTag({ cellSize: 3, margin: 0, scalable: true })}</div><div class="qrt">Escríbenos por WhatsApp</div>`;
      } catch (err) {
        qr = "";
      }
    }
    const logo = print ? RECEIPT_LOGO.print : RECEIPT_LOGO.color;
    const W = print ? (c.paper === 58 ? "48mm" : "72mm") : image ? "380px" : "340px";
    const pad = print ? (c.paper === 58 ? "1mm 2mm 3mm" : "1mm 3mm 3mm") : "0 20px 20px";
    const f = print ? 12 : 13.5;
    const muted = print ? "#000" : "#78716c";
    const rule = print ? "#000" : "#e8e5e1";
    const ink = print ? "#000" : "#1c1917";
    const css = `
.rcpt{font-family:"Geist",system-ui,-apple-system,"Segoe UI",sans-serif;color:#000;font-size:${f}px;line-height:1.35;
  width:${W};margin:0 auto;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact;
  ${print || image ? "" : "border-radius:16px;overflow:hidden;box-shadow:0 12px 32px -12px rgba(28,25,23,.28);"}}
.rcpt *{box-sizing:border-box;margin:0;padding:0}
.rcpt .mono{font-family:"Geist Mono",ui-monospace,Menlo,monospace;font-variant-numeric:tabular-nums;letter-spacing:-.02em}
.rcpt .bar{height:${print ? 0 : 6}px;background:#facc15}
.rcpt .in{padding:${pad}}
.rcpt .hd{text-align:center;padding:${print ? "0 0 2mm" : "18px 0 12px"}}
.rcpt .hd img{display:block;width:${print ? "66%" : "58%"};margin:0 auto}
.rcpt .sl{text-align:center;font-size:${f - 1.5}px;color:${muted};margin-top:4px}
.rcpt hr{border:0;border-top:1px solid ${rule};margin:${print ? "2mm 0" : "12px 0"}}
.rcpt hr.dash{border-top-style:dashed}
.rcpt .meta{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.rcpt .meta b{font-weight:650;font-size:${f + 1}px}
.rcpt .meta span{color:${muted};font-size:${f - 1}px}
.rcpt .kv{display:flex;justify-content:space-between;gap:10px;margin:3px 0}
.rcpt .kv span{color:${muted}}
.rcpt .kv b{font-weight:550;text-align:right;overflow-wrap:anywhere}
.rcpt .it{padding:5px 0}
.rcpt .it .nm{font-weight:650;font-size:${f + 0.5}px}
.rcpt .it .ln{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-top:1px}
.rcpt .it .ln span{color:${muted}}
.rcpt .it .ln b{font-weight:600}
.rcpt .tot{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:${print ? "2.5mm 0 2mm" : "14px 0 10px"};
  padding:${print ? "7px 9px" : "12px 14px"};background:${ink};color:#fff;border-radius:${print ? 0 : 10}px}
.rcpt .tot span{font-weight:550;letter-spacing:.08em;font-size:${f - 1}px}
.rcpt .tot b{font-size:${print ? 21 : 24}px;font-weight:600}
.rcpt .pill{display:block;width:max-content;margin:${print ? "3mm" : "14px"} auto 0;padding:4px 18px;border-radius:999px;
  border:2px solid ${print ? "#000" : pending ? "#b45309" : "#15803d"};color:${print ? "#000" : pending ? "#b45309" : "#15803d"};
  background:${print ? "#fff" : pending ? "#fef3c7" : "#dcfce7"};font-weight:650;letter-spacing:.14em;font-size:${f + 1}px}
.rcpt .debt{border:1.5px solid ${ink};border-radius:${print ? 0 : 8}px;padding:6px 9px;margin-top:10px;font-weight:600}
.rcpt .debt .nt{font-weight:400;margin-top:2px;overflow-wrap:anywhere}
.rcpt .ft{text-align:center;margin-top:${print ? "2mm" : "4px"};font-size:${f - 1}px;color:${muted}}
.rcpt .ft .th{font-weight:650;font-size:${f + 1}px;color:#000;margin-bottom:3px}
.rcpt .qr{width:${print ? "26mm" : "104px"};margin:10px auto 3px}
.rcpt .qr svg{width:100%;height:auto;display:block;shape-rendering:crispEdges}
.rcpt .qrt{font-size:${f - 2}px}
.rcpt .cut{height:${print ? "4mm" : "0"}}`;
    const body = `<div class="rcpt">
      <div class="bar"></div>
      <div class="in">
        <div class="hd"><img src="${logo}" alt="${e(c.name)}"></div>
        <hr>
        <div class="meta"><b>Factura No. ${e(num || "—")}</b><span class="mono">${e(when)}</span></div>
        <hr class="dash">
        ${s.table ? line("Mesa", e(s.table)) : ""}
        ${s.table && !s.invoiceName && s.customer === s.table ? "" : line("Cliente", e(who))}
        ${client && client.phone && !s.invoiceName ? line("Teléfono", e(client.phone)) : ""}
        ${s.by ? line("Atendió", e(s.by)) : ""}
        <hr>
        ${rows}
        <hr class="dash">
        ${s.discount || delivery ? line("Subtotal", money(subtotal)) : ""}
        ${s.discount ? line("Descuento", "-" + money(s.discount)) : ""}
        ${delivery ? line("Domicilio", money(delivery)) : ""}
        ${delivery && s.delivery.address ? line("Dirección", e(s.delivery.address)) : ""}
        <div class="tot"><span>TOTAL</span><b class="mono">${money(s.total)}</b></div>
        ${pay}
        <div class="pill">${pending ? "PENDIENTE" : "PAGADO"}</div>
        ${pending ? `<div class="debt">${line("Saldo pendiente", money(saldo))}${s.notes ? `<div class="nt">${e(s.notes)}</div>` : ""}</div>` : ""}
        <hr>
        <div class="ft">
          <div class="th">${e(c.slogan)}</div>
          <div>${e(c.address)}</div>
          <div>Tel. ${e(c.phone)}${c.nit ? " · NIT " + e(c.nit) : ""}</div>
          ${qr}
          <div>${e(c.footer)}</div>
        </div>
        <div class="cut"></div>
      </div>
    </div>`;
    return { css, body, title: "Factura " + num };
  },

  buildReceiptHTML(s, mode) {
    const print = mode !== "screen";
    const { css, body, title } = this.receiptParts(s, print ? "print" : "screen");
    return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>${Utils.sanitizeInput(title)}</title>
      <meta name="viewport" content="width=device-width,initial-scale=1"><style>
      ${this.receiptFontCSS()}
      @page{margin:0}
      html,body{margin:0;padding:0;background:${print ? "#fff" : "#f1efec"}}
      body{${print ? "" : "padding:16px 0 18px;"}}
      ${css}</style></head><body>${body}</body></html>`;
  },

  /* Imagen PNG de la factura (para WhatsApp). Se arma en la propia página, fuera de la pantalla. */
  async receiptImageBlob(s) {
    await Promise.all([Utils.loadOnce(IMAGE_LIB), new Promise((r) => this.withQR(r))]);
    const { css, body } = this.receiptParts(s, "image");
    const host = document.createElement("div");
    host.setAttribute("aria-hidden", "true");
    host.style.cssText = "position:fixed;left:-10000px;top:0;width:380px;background:#fff;pointer-events:none";
    host.innerHTML = `<style>${css}</style>${body}`;
    document.body.appendChild(host);
    try {
      const imgs = Array.from(host.querySelectorAll("img"));
      await Promise.all(imgs.map((i) => (i.complete ? 1 : new Promise((r) => (i.onload = i.onerror = r)))));
      if (document.fonts && document.fonts.load) {
        await Promise.all([
          document.fonts.load('600 14px "Geist"'),
          document.fonts.load('600 14px "Geist Mono"'),
        ]).catch(() => {});
        await document.fonts.ready;
      }
      const node = host.querySelector(".rcpt");
      /* Dos pasadas: Safari a veces deja la primera sin tipografía */
      await htmlToImage.toBlob(node, { pixelRatio: 2, backgroundColor: "#ffffff" }).catch(() => null);
      const blob = await htmlToImage.toBlob(node, { pixelRatio: 2, backgroundColor: "#ffffff" });
      if (!blob) throw new Error("no se pudo crear la imagen");
      return blob;
    } finally {
      host.remove();
    }
  },

  /* Deja lista la imagen mientras se ve el aviso/vista previa: al tocar «WhatsApp» sale al instante */
  prepareReceiptImage(s) {
    if (!s) return;
    const key =
      s.id + ":" + (s.total || 0) + ":" + (s.status || "") + ":" + JSON.stringify(s.delivery || "");
    if (this._rcImg && this._rcImg.key === key) return this._rcImg.promise;
    const promise = this.receiptImageBlob(s);
    /* Si falló no se guarda: al volver a tocar se intenta de nuevo */
    promise.catch(() => {
      if (this._rcImg && this._rcImg.promise === promise) this._rcImg = null;
    });
    this._rcImg = { key, promise };
    return promise;
  },

  /* Imprime en un marco invisible (no depende de ventanas emergentes). */
  printHtml(html) {
    const old = document.getElementById("printFrame");
    if (old) old.remove();
    const paper = this.getReceiptCfg().paper === 58 ? 58 : 80;
    const f = document.createElement("iframe");
    f.id = "printFrame";
    f.setAttribute("aria-hidden", "true");
    /* Fuera de la pantalla pero con el ancho real del papel, para medir el alto exacto */
    f.style.cssText = `position:fixed;left:-10000px;top:0;width:${paper}mm;height:200px;border:0`;
    document.body.appendChild(f);
    const d = f.contentWindow.document;
    d.open();
    d.write(html);
    d.close();
    const go = () => {
      try {
        /* Página del tamaño exacto de la factura: sin hoja en blanco ni espacio de más */
        const rc = d.querySelector(".rcpt, .rc");
        let px = rc ? Math.ceil(rc.getBoundingClientRect().height) : 0;
        /* Si no se encontró el bloque, medir todo el documento (nunca dejar la página mínima) */
        if (!px) px = Math.ceil(d.documentElement.scrollHeight || d.body.scrollHeight || 0);
        /* El alto siempre mayor que el ancho: si no, el navegador pone la hoja horizontal */
        const mm = Math.max(paper + 1, Math.ceil((px * 25.4) / 96) + 2);
        const st = d.createElement("style");
        st.textContent = `@page{size:${paper}mm ${mm}mm;margin:0}html,body{height:auto}`;
        d.head.appendChild(st);
        f.contentWindow.focus();
        f.contentWindow.print();
      } catch (err) {
        Toast.error("No se pudo abrir la impresión");
      }
    };
    const imgs = Array.from(d.images || []);
    Promise.all([
      ...imgs.map((i) =>
        i.complete ? 1 : new Promise((r) => (i.onload = i.onerror = r)),
      ),
      d.fonts && d.fonts.ready ? d.fonts.ready.catch(() => {}) : 1,
    ]).then(() => setTimeout(go, 250));
  },

  printReceipt(s) {
    if (!s) return;
    this.withQR(() => this.printHtml(this.buildReceiptHTML(s, "print")));
    this.logActivity("Factura impresa" + (s.number ? " No. " + s.number : ""));
  },

  printTicket() {
    this.printReceipt(this.currentSaleDetail);
  },

  /* ---------- después de cobrar ---------- */
  afterSale(sale) {
    this._lastSale = sale;
    const mode = this.getReceiptCfg().mode;
    if (mode === "never") return;
    if (mode === "always") {
      this.printReceipt(sale);
      return;
    }
    const pending = sale.status !== "pagado";
    document.getElementById("saleDoneTitle").textContent = pending
      ? "Venta pendiente guardada"
      : "Venta registrada";
    document.getElementById("saleDoneInfo").innerHTML = `
      <div class="done-meta">${
        sale.number ? "Factura No. " + String(sale.number).padStart(6, "0") : ""
      } · ${Utils.sanitizeInput(sale.customer || "")}</div>
      <div class="done-total num">${Utils.formatCurrency(sale.total)}</div>${
        this.saleDelivery(sale)
          ? `<div class="done-ask">Incluye domicilio de ${Utils.formatCurrency(this.saleDelivery(sale))}</div>`
          : ""
      }
      <div class="done-ask">¿Imprimir la factura?</div>`;
    /* El círculo con la palomita se dibuja cada vez que se abre */
    const dm = document.querySelector("#saleDoneModal .modal");
    if (dm) {
      dm.classList.toggle("is-pending", pending);
      dm.classList.remove("show-done");
      void dm.offsetWidth;
      dm.classList.add("show-done");
    }
    this.showModal("saleDoneModal");
    this.prepareReceiptImage(sale);
    setTimeout(() => document.getElementById("saleDonePrintBtn")?.focus(), 80);
  },

  saleDonePrint() {
    this.hideModal("saleDoneModal");
    this.printReceipt(this._lastSale);
  },

  saleDonePreview() {
    this.hideModal("saleDoneModal");
    this.openReceiptPreview(this._lastSale);
  },

  openReceiptPreview(sale) {
    if (!sale) return;
    this._previewSale = sale;
    const frame = document.getElementById("receiptPreviewFrame");
    frame.srcdoc = ""; /* nunca se ve la factura anterior mientras carga el QR */
    this.withQR(() => (frame.srcdoc = this.buildReceiptHTML(this._previewSale, "screen")));
    this.showModal("receiptPreviewModal");
    this.prepareReceiptImage(sale);
  },

  previewPrint() {
    this.printReceipt(this._previewSale);
  },

  receiptText(s) {
    const c = this.getReceiptCfg();
    const fee = this.saleDelivery(s);
    const sub = (s.items || []).reduce((t, i) => t + i.price * i.quantity, 0);
    const lines = [
      `*${c.name}*`,
      s.number ? `Factura No. ${String(s.number).padStart(6, "0")}` : "",
      new Date(s.timestamp).toLocaleString("es-CO"),
      s.invoiceName ? `Cliente: ${s.invoiceName}` : "",
      "",
      ...(s.items || []).map(
        (i) =>
          `• ${i.name} x${i.quantity} — ${Utils.formatCurrency(i.price * i.quantity)}`,
      ),
      "",
      fee ? `Subtotal: ${Utils.formatCurrency(sub)}` : "",
      s.discount ? `Descuento: -${Utils.formatCurrency(s.discount)}` : "",
      fee ? `Domicilio: ${Utils.formatCurrency(fee)}` : "",
      fee && s.delivery.address ? `Dirección: ${s.delivery.address}` : "",
      `*TOTAL: ${Utils.formatCurrency(s.total)}*`,
      s.status === "pagado" ? "Estado: PAGADO" : "Estado: PENDIENTE",
      "",
      c.slogan,
      c.address,
      `Tel. ${c.phone}`,
    ];
    return lines
      .filter((x, i, a) => x !== "" || (a[i - 1] !== "" && i))
      .join("\n");
  },

  /* WhatsApp: la factura se envía como IMAGEN.
     Celular: menú de compartir del teléfono (eliges WhatsApp o el chat del cliente).
     Computador: WhatsApp no deja adjuntar desde una página; se descarga la imagen y se abre el chat. */
  async shareReceipt(sale) {
    const s = sale || this._lastSale || this._previewSale;
    if (!s) return;
    const cl = (this.state.clients || []).find((x) => x.id === s.clientId);
    let ph = cl && cl.phone ? String(cl.phone).replace(/\D/g, "") : "";
    if (ph.length === 10) ph = "57" + ph;
    const num = s.number ? String(s.number).padStart(6, "0") : "";
    const name = `Factura-${num || "venta"}.png`;
    const short = `Factura No. ${num} · ${Utils.formatCurrency(s.total)}`;
    let blob = null;
    try {
      Toast.info("Preparando la factura…");
      blob = await this.prepareReceiptImage(s);
    } catch (err) {
      blob = null;
    }
    if (!blob) {
      Toast.warning("No se pudo crear la imagen; se envía como texto");
      window.open(`https://wa.me/${ph}?text=${encodeURIComponent(this.receiptText(s))}`, "_blank", "noopener");
      return;
    }
    const file = new File([blob], name, { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: "Factura", text: short });
        this.logActivity("Factura compartida" + (num ? " No. " + num : ""));
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return; /* cerró el menú de compartir */
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    Toast.success("Imagen descargada: adjúntala en el chat de WhatsApp");
    window.open(`https://wa.me/${ph}?text=${encodeURIComponent(short)}`, "_blank", "noopener");
  },

  /* ---------- ajustes de factura (solo admin) ---------- */
  openReceiptSettings() {
    if (this.currentRole !== "admin") {
      Toast.error("Solo el administrador");
      return;
    }
    const c = this.getReceiptCfg();
    const set = (id, v) =>
      (document.getElementById(id).value = v == null ? "" : v);
    set("rcName", c.name);
    set("rcSlogan", c.slogan);
    set("rcPhone", c.phone);
    set("rcWhatsapp", c.whatsapp);
    set("rcAddress", c.address);
    set("rcNit", c.nit);
    set("rcFooter", c.footer);
    set("rcPaper", String(c.paper));
    set("rcMode", c.mode);
    document.getElementById("rcQr").checked = !!c.qr;
    /* Ventana completa (factura + sonido de venta del equipo) */
    if (this.setReceiptModalMode) {
      this.setReceiptModalMode(true);
      this.initSaleSound().then(() => this.renderSaleSoundSettings());
      this.renderSaleSoundSettings();
    }
    this.showModal("receiptSettingsModal");
  },

  saveReceiptSettings() {
    if (this.currentRole !== "admin") return false;
    const v = (id) => document.getElementById(id).value.trim();
    const wa = v("rcWhatsapp").replace(/\D/g, "");
    if (!v("rcName")) {
      Toast.error("Escribe el nombre del local");
      return false;
    }
    if (document.getElementById("rcQr").checked && wa.length < 10) {
      Toast.error("WhatsApp con indicativo, por ejemplo 573209884346");
      return false;
    }
    const rec = {
      id: "receipt",
      name: v("rcName"),
      slogan: v("rcSlogan"),
      phone: v("rcPhone"),
      whatsapp: wa || RECEIPT_DEFAULTS.whatsapp,
      address: v("rcAddress"),
      nit: v("rcNit"),
      footer: v("rcFooter"),
      paper: v("rcPaper") === "58" ? 58 : 80,
      mode: ["ask", "always", "never"].includes(v("rcMode"))
        ? v("rcMode")
        : "ask",
      qr: document.getElementById("rcQr").checked,
    };
    this.state.settings = (this.state.settings || []).filter(
      (x) => x.id !== "receipt",
    );
    this.state.settings.push(rec);
    this.hideModal("receiptSettingsModal");
    this.saveState();
    Toast.success("Ajustes de factura guardados");
    return true;
  },

  previewSettingsReceipt() {
    const demo = {
      id: "demo",
      number: 123,
      timestamp: Utils.now(),
      customer: "Cliente de ejemplo",
      by: this.currentUserLabel(),
      items: [
        { name: "Medio pollo asado", price: 21000, quantity: 1 },
        { name: "Gaseosa 400ml", price: 2000, quantity: 2 },
      ],
      total: 25000,
      discount: 0,
      paymentMethod: "efectivo",
      cashReceived: 30000,
      change: 5000,
      status: "pagado",
    };
    if (!this.saveReceiptSettings()) return;
    this.openReceiptPreview(demo);
  },
});
