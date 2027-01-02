/* Panel de inicio, reportes y registro de actividad. */

Object.assign(POSApp.prototype, {
  toggleVentasDesglose() {
    if (this.currentRole !== "admin") return;
    this.ventasDesgloseOpen = !this.ventasDesgloseOpen;
    this.ventasMetodo = null;
    this.paintVentasDesglose();
    this.fitDashboard();
  },

  /* Abierta ocupa todo el ancho: en media columna las cifras no caben */
  paintVentasDesglose() {
    const open = !!this.ventasDesgloseOpen;
    document.getElementById("ventasDesglose").classList.toggle("active", open);
    document.getElementById("ventasCard").classList.toggle("wide", open);
    document.getElementById("ventasChevron").className = open
      ? "ic ic-chevron-up"
      : "ic ic-chevron-down";
    const b = document.getElementById("ventasToggle");
    if (b) b.setAttribute("aria-expanded", String(open));
    this.renderVentasMetodo();
  },

  /* Tocar «Efectivo» o «Transferencia»: despliega lo que suma ese total (sin cerrar la tarjeta) */
  toggleVentasMetodo(ev, metodo) {
    if (ev) ev.stopPropagation();
    this.ventasMetodo = this.ventasMetodo === metodo ? null : metodo;
    this.renderVentasMetodo();
  },

  /* Ventas y abonos que forman el total de un método. Usa las mismas cuentas que dayTotals, así
     que la suma de la lista es siempre el total que se ve arriba. */
  metodoMovimientos(metodo) {
    const cash = metodo === "efectivo";
    const S = this.state;
    const rows = [];
    (S.sales || []).forEach((s) => {
      const v = cash ? this.saleCash(s) : this.saleTransfer(s);
      if (v)
        rows.push({
          id: s.id,
          name: this.saleName(s),
          ts: s.timestamp || 0,
          v,
          mixto: s.paymentMethod === "mixto",
          saldo: this.saleAbonado(s) > 0,
        });
    });
    (S.abonos || []).forEach((a) => {
      const v = cash ? this.abonoCash(a) : this.abonoTransfer(a);
      if (!v) return;
      const cl = (S.clients || []).find((x) => x.id === a.clientId);
      rows.push({
        abono: true,
        name: (cl && cl.name) || a.clientName || "Cliente",
        ts: a.timestamp || 0,
        v,
        mixto: a.paymentMethod === "mixto",
      });
    });
    return rows.sort((a, b) => b.ts - a.ts);
  },

  renderVentasMetodo() {
    const box = document.getElementById("ventasMetodoLista");
    if (!box) return;
    const m = this.ventasDesgloseOpen ? this.ventasMetodo : null;
    [["efectivo", "btnVentasEfectivo"], ["transferencia", "btnVentasTransferencia"]].forEach(
      ([k, id]) => document.getElementById(id).setAttribute("aria-expanded", String(m === k)),
    );
    box.hidden = !m;
    if (!m) {
      box.innerHTML = "";
      box._html = "";
      return;
    }
    const rows = this.metodoMovimientos(m);
    const word = m === "efectivo" ? "efectivo" : "transferencia";
    const today = Utils.localDate(new Date(Utils.now()));
    /* La cuenta va desde el último cierre: si es de otro día se muestra también la fecha */
    const when = (ts) =>
      Utils.localDate(new Date(ts)) === today
        ? new Date(ts).toLocaleTimeString(CONFIG.locale, { hour: "2-digit", minute: "2-digit" })
        : Utils.formatDate(ts);
    const tag = (icon, t, cls = "") =>
      `<span class="pay-tag ${cls}"><i class="ic ic-${icon}" aria-hidden="true"></i>${t}</span>`;
    const html = rows.length
      ? `<div class="mv-head">Pagado por ${word} · ${Utils.formatNumber(rows.length)} ${rows.length === 1 ? "movimiento" : "movimientos"}</div><div class="mv-list" tabindex="-1">${rows
          .map((r) => {
            const tags =
              (r.abono ? tag("coins", "Abono") : "") +
              (r.mixto ? tag("arrow-left-right", "Mixto", "mixed") : "") +
              (r.saldo ? tag("coins", "Saldo") : "");
            const inner = `<span class="mv-info"><b>${Utils.sanitizeInput(r.name)}</b><small>${when(r.ts)}${tags}</small></span><span class="mv-amt num">${Utils.formatCurrency(r.v)}</span>`;
            return r.abono
              ? `<div class="mv-row">${inner}</div>`
              : `<button type="button" class="mv-row" data-id="${Utils.sanitizeInput(r.id)}">${inner}<i class="ic ic-chevron-right" aria-hidden="true"></i></button>`;
          })
          .join("")}</div>`
      : `<div class="mv-empty">Todavía no hay pagos por ${word} desde el último cierre.</div>`;
    /* Un toque dentro de la lista no debe cerrar la tarjeta */
    box.onclick = (ev) => {
      ev.stopPropagation();
      const el = ev.target.closest("[data-id]");
      if (el) this.showSaleDetail(el.dataset.id, false);
    };
    if (box._html === html) return;
    /* Al llegar una venta se vuelve a pintar sin perder el desplazamiento ni el foco */
    const old = box.querySelector(".mv-list");
    const top = old ? old.scrollTop : 0;
    const focus = box.contains(document.activeElement) ? document.activeElement.dataset.id : null;
    box.innerHTML = html;
    box._html = html;
    const list = box.querySelector(".mv-list");
    if (list) list.scrollTop = top;
    if (focus) {
      const el = Array.from(box.querySelectorAll("[data-id]")).find((x) => x.dataset.id === focus);
      if (el) el.focus({ preventScroll: true });
    }
  },

  /* «Pollos vendidos»: se abre igual que «Ventas de hoy» y muestra asados y broaster */
  togglePollosDesglose() {
    this.pollosDesgloseOpen = !this.pollosDesgloseOpen;
    const d = document.getElementById("pollosDesglose"),
      c = document.getElementById("pollosChevron"),
      card = document.getElementById("pollosCard");
    if (d) d.classList.toggle("active", this.pollosDesgloseOpen);
    if (card) card.classList.toggle("wide", this.pollosDesgloseOpen);
    if (c)
      c.className = this.pollosDesgloseOpen
        ? "ic ic-chevron-up"
        : "ic ic-chevron-down";
    this.fitDashboard();
  },

  /* Pollos vendidos hoy: total y por tipo. «sin desglose» = lo vendido antes de la 2.9.0 o de
     productos sin tipo (no se reparte para no inventar). */
  chickensSoldSplit() {
    const S = this.state;
    const total = Math.max(0, S.totalChickensSold || 0);
    const cooked = Math.max(0, S.soldCooked || 0);
    const fried = Math.max(0, S.soldFried || 0);
    const rest = total - cooked - fried;
    return { total, cooked, fried, rest: rest > 1e-9 ? rest : 0 };
  },

  /* Las cifras grandes se achican hasta caber en su recuadro (nunca se salen). */
  fitDashboard() {
    const run = () =>
      document
        .querySelectorAll(
          "#homeSection .card-value, #homeSection .desglose-value",
        )
        .forEach((el) => Utils.fitText(el));
    if (typeof requestAnimationFrame === "function")
      requestAnimationFrame(run);
    else run();
  },

  /* Documento para imprimir o guardar como PDF, con el mismo estilo de la app (Geist, tarjetas, líneas finas) */
  reportDoc(title, subtitle, body) {
    const base = new URL(".", location.href).href;
    return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${Utils.sanitizeInput(title)}</title>
<style>
@font-face{font-family:"Geist";font-weight:100 900;src:url("${base}vendor/geist/geist-latin-wght-normal.woff2") format("woff2-variations")}
@font-face{font-family:"Geist Mono";font-weight:100 900;src:url("${base}vendor/geist/geist-mono-latin-wght-normal.woff2") format("woff2-variations")}
*{box-sizing:border-box}
body{font-family:"Geist",system-ui,sans-serif;color:#1c1917;margin:0;padding:28px;font-size:13px;line-height:1.45;background:#fff}
.hd{display:flex;align-items:center;justify-content:space-between;gap:16px;padding-bottom:14px;border-bottom:3px solid #facc15;margin-bottom:18px}
.hd img{height:44px}
.hd h1{font-size:22px;margin:0;letter-spacing:-.02em}
.hd p{margin:2px 0 0;color:#78716c;text-transform:capitalize}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:0 0 20px}
.stat{border:1px solid #e8e5e1;border-radius:10px;padding:12px 14px}
.stat span{display:block;color:#78716c;font-size:12px}
.stat b{display:block;font-family:"Geist Mono",monospace;font-size:20px;letter-spacing:-.03em;margin-top:2px}
h2{font-size:15px;margin:22px 0 8px;letter-spacing:-.01em}
table{width:100%;border-collapse:collapse}
th{font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:#78716c;text-align:left;border-bottom:1.5px solid #1c1917;padding:6px 8px}
td{padding:7px 8px;border-bottom:1px solid #e8e5e1}
td.r,th.r{text-align:right;font-family:"Geist Mono",monospace}
.tot{margin-top:18px;display:flex;justify-content:space-between;align-items:center;padding:12px 16px;background:#1c1917;color:#fff;border-radius:10px;font-size:15px;font-weight:600}
.tot b{font-family:"Geist Mono",monospace;font-size:20px}
@media print{body{padding:14mm}.stat,.tot{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style></head><body>
<div class="hd"><div><h1>${Utils.sanitizeInput(title)}</h1><p>${Utils.sanitizeInput(subtitle)}</p></div><img src="${base}icons/logo-plazoleta.png" alt=""></div>
${body}</body></html>`;
  },

  openReportWindow(html) {
    const w = window.open("", "_blank", "width=860,height=700");
    if (!w) {
      Toast.error("Permite las ventanas emergentes para imprimir");
      return false;
    }
    w.document.write(html);
    w.document.close();
    setTimeout(() => {
      try {
        w.focus();
        w.print();
      } catch (e) {}
    }, 700); /* da tiempo a cargar la tipografía y el logo */
    return true;
  },

  exportReportPDF() {
    const S = this.state;
    const T = this.dayTotals();
    const totalVentas = T.ventas;
    const totalGastos = T.gastos;
    const efectivo = T.efectivo;
    const transf = T.transferencia;
    const abonosTotal = T.abonosCash + T.abonosTransfer;
    const m = (n) => Utils.formatCurrency(n);
    const stat = (a, b) => `<div class="stat"><span>${a}</span><b>${b}</b></div>`;
    const metodo = (p) =>
      ({ efectivo: "Efectivo", transferencia: "Transferencia", mixto: "Mixto" })[p] || p;
    const date = new Date().toLocaleDateString("es-CO", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
    const ps = this.chickensSoldSplit();
    const body = `<div class="stats">${stat("Ventas", m(totalVentas))}${stat("Transacciones", Utils.formatNumber(S.sales.length))}${stat("Pollos vendidos", Utils.formatChickens(ps.total))}${stat("Asados vendidos", Utils.formatChickens(ps.cooked))}${stat("Broaster vendidos", Utils.formatChickens(ps.fried))}${stat("Gastos", m(totalGastos))}${stat("Efectivo", m(efectivo))}${stat("Transferencia", m(transf))}${abonosTotal ? stat("Abonos incluidos", m(abonosTotal)) : ""}${this.deliveryTotal() ? stat("Domicilios incluidos", m(this.deliveryTotal())) : ""}</div>
<h2>Ventas</h2>
<table><thead><tr><th>Hora</th><th>Cliente</th><th class="r">Productos</th><th>Método</th><th class="r">Total</th></tr></thead>
<tbody>${S.sales.map((s) => `<tr><td>${Utils.formatDate(s.timestamp)}</td><td>${Utils.sanitizeInput(s.customer)}</td><td class="r">${s.items.length}</td><td>${metodo(s.paymentMethod)}</td><td class="r">${m(s.total)}</td></tr>`).join("") || '<tr><td colspan="5">Sin ventas</td></tr>'}</tbody></table>
${(S.abonos || []).length ? `<h2>Abonos a deudas</h2>
<table><thead><tr><th>Hora</th><th>Cliente</th><th>Método</th><th class="r">Monto</th></tr></thead>
<tbody>${S.abonos.map((a) => `<tr><td>${Utils.formatDate(a.timestamp)}</td><td>${Utils.sanitizeInput(a.clientName || "Cliente")}</td><td>${metodo(a.paymentMethod)}</td><td class="r">${m(a.monto)}</td></tr>`).join("")}</tbody></table>` : ""}
<h2>Gastos</h2>
<table><thead><tr><th>Hora</th><th>Categoría</th><th>Detalle</th><th class="r">Monto</th></tr></thead>
<tbody>${S.expenses.map((e) => `<tr><td>${Utils.formatDate(e.timestamp)}</td><td>${Utils.sanitizeInput(e.category)}</td><td>${Utils.sanitizeInput(e.detail || "")}</td><td class="r">${m(e.amount)}</td></tr>`).join("") || '<tr><td colspan="4">Sin gastos</td></tr>'}</tbody></table>
<div class="tot"><span>Utilidad del día</span><b>${m(totalVentas - totalGastos)}</b></div>`;
    if (this.openReportWindow(this.reportDoc("Reporte del día", date, body)))
      this.logActivity("Reporte PDF");
  },

  exportReportCSV() {
    const rows = [
      ["Fecha", "Cliente", "Items", "Metodo", "Total", "Descuento", "Domicilio"],
    ];
    this.state.sales.forEach((s) =>
      rows.push([
        new Date(s.timestamp).toLocaleString("es-CO"),
        s.customer,
        s.items.length,
        s.paymentMethod,
        s.total,
        s.discount || 0,
        this.saleDelivery(s),
      ]),
    );
    (this.state.abonos || []).forEach((a) =>
      rows.push([
        new Date(a.timestamp).toLocaleString("es-CO"),
        "Abono: " + (a.clientName || "Cliente"),
        0,
        a.paymentMethod,
        a.monto,
        0,
        0,
      ]),
    );
    Utils.downloadCSV(`reporte_${Utils.localDate()}.csv`, rows);
    Toast.success("CSV exportado");
  },

  printReport() {
    this.exportReportPDF();
  },

  clearLog() {
    if (confirm("¿Limpiar log?")) {
      this.state.activityLog = [];
      this.saveState();
      this.render();
      Toast.success("Limpiado");
    }
  },

  renderDashboard() {
    const r = this.state.chickens.raw || 0,
      c = this.state.chickens.cooked || 0;
    document.getElementById("homeCrudos").textContent = Utils.formatChickens(r);
    document.getElementById("homeAsados").textContent = Utils.formatChickens(c);
    document.getElementById("homeTotal").textContent = Utils.formatChickens(
      r + c,
    );
    const hf = document.getElementById("homeFried");
    if (hf) hf.textContent = Utils.formatNumber(this.state.chickens.fried || 0);
    document.getElementById("headerCrudos").textContent =
      Utils.formatChickens(r);
    document.getElementById("headerAsados").textContent =
      Utils.formatChickens(c);
    const cb = document.getElementById("cookBtn");
    if (cb) cb.disabled = r <= 0;
    /* Lo cobrado hoy: ventas + abonos a deudas, separado por método. La empleada solo ve lo suyo y sin
       separar el efectivo: al entregar el turno cuenta la caja a ciegas. */
    const admin = this.currentRole === "admin",
      T = admin ? this.dayTotals() : null,
      my = admin ? null : this.mySales(),
      money = (id, v) => (document.getElementById(id).textContent = Utils.formatCurrency(v));
    ["ventasCard", "transCard"].forEach(
      (id) => (document.getElementById(id).style.display = admin || my ? "" : "none"),
    );
    document.getElementById("ventasCard").classList.toggle("card-clickable", admin);
    document.getElementById("ventasToggle").style.display = admin ? "" : "none";
    document.getElementById("ventasTitle").textContent = admin ? "Ventas de hoy" : "Mis ventas de hoy";
    document.getElementById("recentTitle").textContent = admin ? "Últimas ventas" : "Mis últimas ventas";
    money("dashVentas", admin ? T.ventas : my ? my.total : 0);
    document.getElementById("dashTransacciones").textContent = Utils.formatNumber(
      (admin ? this.state : my || { sales: [] }).sales.length,
    );
    if (admin) {
      money("ventasEfectivo", T.efectivo);
      money("ventasTransferencia", T.transferencia);
      money("cashExpected", T.esperado);
      money("cashFund", this.state.cashFund);
    } else this.ventasDesgloseOpen = false;
    const ps = this.chickensSoldSplit();
    document.getElementById("dashPollosVendidos").textContent =
      Utils.formatChickens(ps.total);
    const setTxt = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = v;
    };
    setTxt("pollosAsados", Utils.formatChickens(ps.cooked));
    setTxt("pollosBroaster", Utils.formatChickens(ps.fried));
    const sd = document.getElementById("pollosSinDesglose");
    if (sd) {
      sd.style.display = ps.rest ? "" : "none";
      sd.textContent = ps.rest
        ? `${Utils.formatChickens(ps.rest)} sin desglose (vendidos antes de la actualización)`
        : "";
    }
    const pcd = document.getElementById("pollosCard");
    if (pcd) pcd.classList.toggle("wide", !!this.pollosDesgloseOpen);
    const pd = document.getElementById("pollosDesglose");
    if (pd) pd.classList.toggle("active", !!this.pollosDesgloseOpen);
    const pch = document.getElementById("pollosChevron");
    if (pch)
      pch.className = this.pollosDesgloseOpen
        ? "ic ic-chevron-up"
        : "ic ic-chevron-down";
    document.getElementById("dashPendientes").textContent = Utils.formatNumber(
      this.state.pendingSales.length,
    );
    this.paintVentasDesglose();
    this.fitDashboard();
    const pc = this.state.pendingSales.length;
    ["pendingBadge", "pendingBadgeCash"].forEach((id) => {
      const b = document.getElementById(id);
      if (b) {
        b.textContent = Utils.formatNumber(pc);
        b.style.display = pc > 0 ? "block" : "none";
      }
    });
    document.getElementById("goalCurrent").textContent = Utils.formatChickens(
      this.state.totalChickensSold || 0,
    );
    document.getElementById("goalTarget").textContent = Utils.formatNumber(
      this.state.dailyGoal,
    );
    const pct = Math.min(
      100,
      Math.round(
        ((this.state.totalChickensSold || 0) / this.state.dailyGoal) * 100,
      ),
    );
    document.getElementById("goalBar").style.width = pct + "%";
    document.getElementById("goalBar").textContent = "";
    const gp = document.getElementById("goalPct");
    if (gp) gp.textContent = pct + "%";
    const gm = document.getElementById("goalMessage");
    if (pct >= 100) gm.textContent = "¡Meta alcanzada!";
    else if (pct >= 75) gm.textContent = "¡Casi llegas!";
    else if (pct >= 50) gm.textContent = "Vas bien";
    else gm.textContent = "A vender";
  },

  renderActivityLog() {
    const c = document.getElementById("activityLogList");
    if (!this.state.activityLog || this.state.activityLog.length === 0) {
      c.innerHTML =
        '<div class="empty-state"><i class="ic ic-history"></i><p>Sin actividades</p></div>';
      return;
    }
    c.innerHTML = this.state.activityLog
      .slice(0, 50)
      .map(
        (l) =>
          `<div class="log-item"><div class="log-time">${Utils.formatDateFull(l.time)} • ${Utils.sanitizeInput(l.user)}</div><div>${Utils.sanitizeInput(l.msg)}</div></div>`,
      )
      .join("");
  },

  renderReports() {
    const S = this.state;
    const tv = this.dayTotals().ventas;
    const te = S.expenses.reduce((t, e) => t + e.amount, 0);
    /* La venta promedio es de comida: el domicilio se muestra aparte */
    const dom = this.deliveryTotal();
    const avg =
      S.sales.length > 0
        ? (S.sales.reduce((t, s) => t + s.total, 0) - dom) / S.sales.length
        : 0;
    const set = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = v;
    };
    const m = (n) => Utils.formatCurrency(n);
    set("repDate", new Date().toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long" }));
    set("repVentasHoy", m(tv));
    set("repGastos", m(te));
    set("repUtilidad", m(tv - te));
    set("repPromedio", m(avg));
    set("repPromedioSub", dom ? "sin contar domicilios" : "");
    set("repDomicilios", m(dom));
    const nd = S.sales.filter((s) => this.saleDelivery(s)).length;
    set("repDomiciliosSub", nd ? `${Utils.formatNumber(nd)} ${nd === 1 ? "venta" : "ventas"} · ya incluidos en Ventas` : "ninguno hoy");
    const ut = document.getElementById("repUtilidad");
    if (ut) ut.style.color = tv - te < 0 ? "var(--danger)" : "";

    /* Unidades vendidas por producto (sin separar variantes) */
    const prodCount = {};
    S.sales.forEach((s) =>
      s.items.forEach((i) => {
        const key = String(i.name).split(" - ")[0];
        prodCount[key] = (prodCount[key] || 0) + i.quantity;
      }),
    );
    const ranking = Object.entries(prodCount).sort((a, b) => b[1] - a[1]);
    set("repTop", ranking[0] ? ranking[0][0] : "Sin ventas");
    set("repTopQty", ranking[0] ? `${Utils.formatNumber(ranking[0][1])} vendidos` : "");
    set(
      "repStockBajo",
      Utils.formatNumber(
        S.products.filter(
          (p) => !this.isChickenProduct(p) && p.active !== false && p.stock <= 3,
        ).length,
      ),
    );

    /* Ventas por hora: columnas desde la primera hasta la última hora con ventas */
    const hours = {};
    S.sales.forEach((s) => {
      const h = new Date(s.timestamp).getHours();
      hours[h] = (hours[h] || 0) + s.total;
    });
    const hs = Object.keys(hours).map(Number);
    const chart = document.getElementById("salesByHourChart");
    if (!hs.length) {
      chart.innerHTML =
        '<div class="empty-state"><i class="ic ic-chart-column"></i><p>Sin ventas todavía</p></div>';
    } else {
      const from = Math.min(...hs),
        to = Math.max(...hs);
      const max = Math.max(...Object.values(hours));
      const peak = Number(Object.keys(hours).find((h) => hours[h] === max));
      let cols = "";
      for (let h = from; h <= to; h++) {
        const v = hours[h] || 0;
        const pct = max ? Math.max(v ? 4 : 0, (v / max) * 100) : 0;
        const label = (h % 12 || 12) + (h < 12 ? "a" : "p");
        cols += `<div class="hcol${h === peak ? " peak" : ""}" title="${h}:00 · ${m(v)}"><div class="hval num">${v ? Utils.formatCurrency(v).replace("$ ", "") : ""}</div><div class="hbar"><i style="height:${pct}%"></i></div><div class="hlab">${label}</div></div>`;
      }
      chart.innerHTML = `<div class="hchart">${cols}</div><div class="stat-sub" style="margin-top:8px">Hora más fuerte: <b>${(peak % 12 || 12) + (peak < 12 ? " a. m." : " p. m.")}</b> · ${m(max)}</div>`;
    }

    /* Top 5 con barras */
    const top5 = ranking.slice(0, 5);
    const maxTop = top5.length ? top5[0][1] : 1;
    document.getElementById("topProductsChart").innerHTML = top5.length
      ? top5
          .map(
            ([n, v], i) =>
              `<div class="trow"><span class="trank">${i + 1}</span><div class="tmain"><div class="tname" title="${Utils.sanitizeInput(n)}">${Utils.sanitizeInput(n)}</div><div class="tbar"><i style="width:${(v / maxTop) * 100}%"></i></div></div><b class="tqty num">${Utils.formatNumber(v)}</b></div>`,
          )
          .join("")
      : '<div class="empty-state"><i class="ic ic-chart-column"></i><p>Sin ventas todavía</p></div>';
  },
});
