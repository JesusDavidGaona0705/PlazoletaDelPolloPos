/* Transferencias por verificar (solo administradores): la plata transferida no pasa por la caja, así que alguien
   tiene que mirar en el banco si llegó. Nunca cambia ventas ni totales.

   Cada marca es un registro propio en «settings» (lo escribe solo el administrador y ya sincroniza):
     «trv-{venta}» o «tra-{abono}» → la marca («ok» llegó, «no» no llegó) y el monto que se revisó;
     «tpv-…» o «tpa-…» → ficha de una transferencia sin revisar cuyo día ya se cerró (la venta ya no está aquí).
   El id sale de la venta o del abono: dos administradores nunca crean dos, y al ser registros aparte la ficha de
   un cierre atrasado no borra la marca que otro puso. */

const TRANSFER_REC = /^t[rp][va]-/;
const TRANSFER_DAYS = 30; /* lo marcado de días cerrados se borra pasado este tiempo */

Object.assign(POSApp.prototype, {
  /* Cumple SAFE_ID (64) aunque el id de origen sea largo; `src` guarda el verdadero */
  transferId(type, k, src) {
    const s = String(src).replace(/\./g, "_");
    return `t${type}${k}-${s.length > 60 ? s.slice(0, 30) + s.slice(-30) : s}`;
  },

  /* Todo lo transferido: lo de hoy (ventas cobradas y abonos, con las mismas cuentas de dayTotals) y lo de días
     cerrados que quedó guardado en «settings». `st`: "" por verificar, "ok" llegó, "no" no llegó. */
  transferRows() {
    const S = this.state,
      live = new Map(),
      marks = new Map(),
      saved = new Map(),
      closed = this.lastClose();
    const add = (k, x, monto, n, f, q) =>
      live.set(k + x.id, { k, src: String(x.id), monto, ts: +x.timestamp || 0, n, f, q: q || "", live: true });
    /* Devuelta a pendiente: no hay nada que verificar, aunque tenga una marca de antes */
    S.pendingSales.forEach((s) => add("v", s, 0));
    S.sales.forEach((s) =>
      add("v", s, this.saleTransfer(s), this.saleName(s), this.saleNumberText(s), s.paidBy || s.by),
    );
    (S.abonos || []).forEach((a) => add("a", a, this.abonoTransfer(a), a.clientName || "Cliente", "", a.user));
    (S.settings || []).forEach((m) => {
      if (TRANSFER_REC.test(m.id)) (m.id[1] === "r" ? marks : saved).set(m.id[2] + m.src, m);
    });
    const rows = new Map();
    live.forEach((r, key) => r.monto > 0 && rows.set(key, r));
    const old = (m, key) => {
      if (live.has(key) || rows.has(key)) return;
      rows.set(key, {
        k: m.id[2],
        src: String(m.src),
        monto: +m.monto || 0,
        ts: +m.ts || 0,
        n: m.n || "Cliente",
        f: m.f || "",
        q: m.q || "",
      });
    };
    saved.forEach(old);
    /* Una marca sin su venta es de un día cerrado; si es de hoy, la venta se eliminó y no se muestra */
    marks.forEach((m, key) => +m.ts <= closed && old(m, key));
    return [...rows.entries()]
      .map(([key, r]) => {
        const m = marks.get(key);
        /* Se revisó otro monto (la factura se editó): hay que volver a mirar */
        const vale = m && Math.abs(+m.monto - r.monto) < 0.5 && (m.st === "ok" || m.st === "no");
        return { ...r, key, st: vale ? m.st : "", at: vale ? +m.at || 0 : 0, mark: vale ? m : null };
      })
      .sort((a, b) => b.ts - a.ts);
  },

  transferSum(rows) {
    return rows.reduce((t, r) => t + r.monto, 0);
  },

  transferRecord(type, r) {
    const now = Math.round(Utils.now());
    return {
      id: this.transferId(type, r.k, r.src),
      src: r.src,
      monto: r.monto,
      ts: Math.min(r.ts, now),
      n: String(r.n).slice(0, 60),
      f: String(r.f),
      q: String(r.q).slice(0, 40),
      ...(type === "r" ? { st: r.st, at: now } : {}),
    };
  },

  markTransfer(key, st) {
    if (this.currentRole !== "admin" || (st !== "ok" && st !== "no")) return;
    /* Al marcar, las filas se mueven: un doble toque no puede marcar la que quedó debajo del dedo */
    const last = this._trTap;
    if (last && last.key !== key && Date.now() - last.t < 400) return;
    this._trTap = { key, t: Date.now() };
    const r = this.transferRows().find((x) => x.key === key);
    if (!r || r.st === st) return;
    this.dropTransfer(r.k, r.src);
    this.state.settings.push(this.transferRecord("r", { ...r, st }));
    this.saveState();
    this.render();
    const b = Array.from(document.querySelectorAll("#transfersCard [data-st]")).find(
      (x) => x.dataset.key === key && x.dataset.st === st,
    );
    if (b) b.focus({ preventScroll: true });
  },

  /* Quita la marca y la ficha de una venta o un abono. No guarda el estado: lo hace quien llama. */
  dropTransfer(k, src) {
    const ids = [this.transferId("r", k, src), this.transferId("p", k, src)];
    if (this.state.settings.some((x) => ids.includes(x.id)))
      this.state.settings = this.state.settings.filter((x) => !ids.includes(x.id));
  },

  /* Cierre del día, ANTES de vaciar las ventas y de anotar la hora del cierre: lo que falta por verificar queda
     guardado con sus datos; lo marcado se conserva 30 días; lo que ya no corresponde a nada se quita. */
  keepTransfers() {
    const cut = Utils.now() - TRANSFER_DAYS * 864e5;
    const keep = this.transferRows()
      .filter((r) => !r.mark || r.at >= cut)
      .map((r) => r.mark || this.transferRecord("p", r));
    this.state.settings = this.state.settings.filter((x) => !TRANSFER_REC.test(x.id)).concat(keep);
  },

  /* Insignias: la de la tarjeta cuenta lo que falta por verificar; la del menú suma los pendientes por cobrar */
  paintTransferBadge() {
    const admin = this.currentRole === "admin",
      n = admin ? this.transferRows().filter((r) => !r.st).length : 0,
      fiados = this.state.pendingSales.length;
    const put = (id, total, title) => {
      const b = document.getElementById(id);
      if (!b) return;
      b.textContent = Utils.formatNumber(total);
      b.style.display = total > 0 ? "block" : "none";
      b.title = title;
    };
    const falta = `${n} ${n === 1 ? "transferencia" : "transferencias"} por verificar`;
    put("transferBadge", n, falta);
    put("pendingBadge", fiados + n, `${fiados} por cobrar · ${falta}`);
  },

  renderTransfers() {
    const admin = this.currentRole === "admin",
      rows = admin ? this.transferRows() : [],
      esc = Utils.sanitizeInput,
      money = (list) => `<strong class="num">${Utils.formatCurrency(this.transferSum(list))}</strong>`;
    const falta = rows.filter((r) => !r.st),
      no = rows.filter((r) => r.st === "no");
    document.getElementById("transfersSummary").innerHTML = rows.length
      ? `<div><dt>Por verificar (${falta.length})</dt><dd>${money(falta)}</dd></div><div><dt>No llegó (${no.length})</dt><dd${no.length ? ' class="bad"' : ""}>${money(no)}</dd></div>`
      : "";
    const tag = {
      "": '<span class="pay-tag"><i class="ic ic-clock" aria-hidden="true"></i>Por verificar</span>',
      ok: '<span class="pay-tag cash"><i class="ic ic-circle-check" aria-hidden="true"></i>Sí llegó</span>',
      no: '<span class="pay-tag pending"><i class="ic ic-circle-x" aria-hidden="true"></i>No llegó</span>',
    };
    const btn = (r, st, text) =>
      `<button type="button" class="btn btn-outline btn-sm${r.st === st ? " active" : ""}" data-key="${esc(r.key)}" data-st="${st}" aria-pressed="${r.st === st}" aria-label="${text}: ${esc(r.n)}, ${Utils.formatCurrency(r.monto)}" onclick="app.markTransfer(this.dataset.key, this.dataset.st)">${text}</button>`;
    const row = (r) =>
      `<div class="shift-row transfer-row${r.st === "no" ? " is-no" : ""}"><div class="shift-head"><div class="sale-info"><div class="sale-id">${esc(r.n)}</div><div class="sale-details">${Utils.formatDate(r.ts)} · ${r.k === "a" ? "Abono" : "Factura " + esc(r.f)}${r.q ? " · Cobró: " + esc(r.q) : ""}</div>${tag[r.st]}</div><div class="sale-amount num">${Utils.formatCurrency(r.monto)}</div></div><div class="transfer-acts">${btn(r, "ok", "Sí llegó")}${btn(r, "no", "No llegó")}${
        r.st === "no" && r.live && r.k === "v"
          ? `<button type="button" class="btn btn-outline btn-sm" data-id="${esc(r.src)}" onclick="app.requestEditSale(this.dataset.id, false)"><i class="ic ic-pencil" aria-hidden="true"></i> Editar factura</button>`
          : ""
      }</div></div>`;
    /* A la vista: lo de hoy y lo que falta. Lo ya verificado de días cerrados queda plegado. */
    const old = rows.filter((r) => r.st === "ok" && !r.live),
      now = rows.filter((r) => r.st !== "ok" || r.live);
    const draw = (id, key, list) =>
      (document.getElementById(id).innerHTML =
        this.listPage(key, "", list).map(row).join("") + this.moreButton(key, list.length));
    if (now.length) draw("transfersList", "transfers", now);
    else
      document.getElementById("transfersList").innerHTML =
        '<div class="empty-state"><i class="ic ic-smartphone"></i><p>Sin transferencias por verificar</p></div>';
    const fold = document.getElementById("transfersOld");
    fold.hidden = !old.length;
    fold.firstElementChild.textContent = `Verificadas de días anteriores (${old.length})`;
    if (fold.open) draw("transfersOldList", "transfersOld", old);
    else document.getElementById("transfersOldList").textContent = "";
  },
});
