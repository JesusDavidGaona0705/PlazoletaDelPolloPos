/* Menú de la persona (mis ventas, contraseña, cambiar de persona) y entrega de turno. */

/* Turno sin entregar de cada persona en este equipo: { uid: { t: inicio, n: nombre } }. Sin montos: lo puede
   ver quien entre después. Aparte de pos_state para que sobreviva a cerrar sesión. */
const SHIFT_KEY = "pos_turno_abierto";

Object.assign(POSApp.prototype, {
  /* ---------- quién cobró ---------- */

  /* Una venta la cuenta quien recibió el dinero, cuando se pagó: la fiada es de quien la cobró, no de quien la vendió. */
  saleOwner(s) {
    return s.paidById || s.byId || "";
  },

  /* Anota quién recibió el dinero de una deuda. Solo en la factura que se está cobrando. */
  stampPaid(s) {
    s.paidBy = this.currentUserLabel();
    if (this.accountUid) s.paidById = this.accountUid;
    else delete s.paidById;
  },

  /* Lo que cobró esta persona desde el último cierre; null si este equipo no usa cuentas. Las ventas viejas
     solo traen el nombre: cuentan si nadie más se llama igual. */
  mySales() {
    const uid = this.accountUid,
      me = this.accountName,
      S = this.state;
    if (!uid) return null;
    const other = (n, id) => n === me && id && id !== uid;
    const unique =
      !!me &&
      !/^(empleado|administrador)$/i.test(me) &&
      !Cloud.nameTaken(uid, me) &&
      ![...S.sales, ...S.pendingSales].some((s) => other(s.by, s.byId) || other(s.paidBy, s.paidById));
    const mine = (id, name) => (id ? id === uid : unique && name === me);
    const sales = S.sales.filter((s) => mine(this.saleOwner(s), s.paidBy || s.by));
    const abonos = (S.abonos || []).filter((a) => mine(a.userId, a.user));
    return {
      sales,
      total:
        sales.reduce((t, s) => t + this.saleSaldo(s), 0) + abonos.reduce((t, a) => t + (+a.monto || 0), 0),
    };
  },

  /* ---------- menú de la persona ---------- */

  roleLabel() {
    return this.currentRole === "admin" ? "Administrador" : "Empleado";
  },

  /* Nombre y rol en el pie del menú */
  renderWho() {
    const role = this.roleLabel(),
      name = this.accountName || role;
    document.getElementById("navWho").textContent = name;
    document.getElementById("navRole").textContent = this.accountName ? role : "La Plazoleta del Pollo";
    document.getElementById("navAvatar").textContent = name.charAt(0).toUpperCase();
  },

  openPerson() {
    if (!this.currentRole) return;
    const esc = Utils.sanitizeInput,
      role = this.roleLabel(),
      name = this.accountName || this.accountEmail || role,
      my = this.mySales(),
      shift = this.myShift();
    const btn = (fn, icon, text, cls = "btn-outline") =>
      `<button type="button" class="btn ${cls} btn-block" onclick="${fn}"><i class="ic ic-${icon}"></i> ${text}</button>`;
    document.getElementById("personBody").innerHTML =
      `<div class="acc-profile"><span class="acc-avatar" aria-hidden="true">${esc(name.charAt(0).toUpperCase())}</span><div class="acc-profile-info"><div class="person-name">${esc(name)}</div>${name === role ? "" : `<div class="stat-sub">${role}</div>`}</div></div>` +
      (my
        ? `<div class="person-sales"><div><b>Mis ventas de hoy</b><div class="stat-sub">${Utils.formatNumber(my.sales.length)} ${my.sales.length === 1 ? "venta" : "ventas"} desde el último cierre</div></div><strong class="num">${Utils.formatCurrency(my.total)}</strong></div>` +
          (shift ? `<p class="sync-note">Turno empezado: ${Utils.formatDate(shift.t)}</p>` : "")
        : "") +
      `<div class="person-acts">${
        my
          ? btn("app.openShift()", "hand-coins", shift ? "Entregar turno" : "Empezar turno", "btn-primary") +
            btn("app.openSwitch()", "users", "Cambiar de persona") +
            btn("app.openPassword()", "key-round", "Cambiar mi contraseña")
          : ""
      }${btn("app.leave()", "log-out", "Cerrar sesión")}</div>`;
    this.showModal("personModal");
  },

  leave() {
    this.hideModal("personModal");
    this.logout();
  },

  /* Mensaje de error dentro de una ventana ("" lo quita) */
  formError(id, msg) {
    const e = document.getElementById(id);
    e.textContent = msg;
    e.hidden = !msg;
  },

  /* ---------- contraseña ---------- */

  openPassword() {
    this.hideModal("personModal");
    document.getElementById("passForm").reset();
    document.getElementById("passUser").value = this.accountEmail || "";
    this.formError("passError", "");
    this.showModal("passModal");
    document.getElementById("passCur").focus({ preventScroll: true });
  },

  async savePassword(ev) {
    ev.preventDefault();
    const b = document.getElementById("passBtn");
    if (b.disabled) return;
    const v = (id) => document.getElementById(id).value;
    const cur = v("passCur"),
      next = v("passNew");
    const err = !cur
      ? "Escribe tu contraseña actual."
      : next.length < 8
        ? "La contraseña nueva debe tener 8 o más caracteres."
        : next !== v("passRep")
          ? "Las dos contraseñas nuevas no coinciden."
          : next === cur
            ? "La contraseña nueva es igual a la actual."
            : "";
    if (err) return this.formError("passError", err);
    this.formError("passError", "");
    b.disabled = true;
    const msg = await Cloud.changePassword(cur, next);
    b.disabled = false;
    if (msg) return this.formError("passError", msg);
    document.getElementById("passForm").reset();
    this.hideModal("passModal");
    Toast.success("Contraseña cambiada");
  },

  /* ---------- cambiar de persona ---------- */

  /* Algo a medias en esta pantalla. Las mesas abiertas no estorban: las cobra quien siga. */
  switchBlock() {
    if (this._selling || this._held || this.checkoutSource)
      return "Hay un cobro abierto. Termínalo o cancélalo antes de cambiar de persona.";
    if (this.tableTarget)
      return "Estás agregando productos a una mesa. Termina o cancela antes de cambiar de persona.";
    if (this.state.cart.length)
      return "Hay un pedido sin cobrar en Nueva venta. Cóbralo, envíalo a una mesa o vacíalo.";
    if (this.entryQty().size || this._entryRaw)
      return "Hay una entrada de inventario a medias. Regístrala o bórrala en Productos.";
    if (document.querySelector(".modal-overlay.active:not(#switchModal)"))
      return "Hay una ventana abierta. Ciérrala antes de cambiar de persona.";
    return "";
  },

  async openSwitch() {
    this.hideModal("personModal");
    const show = (msg, cls) => {
      const b = document.getElementById("switchBlock");
      b.textContent = msg;
      b.className = cls;
      b.hidden = !msg;
    };
    document.getElementById("switchForm").hidden = document.getElementById("switchList").hidden = true;
    const block = this.switchBlock();
    show(block || "Comprobando que todo esté guardado…", block ? "warn-box" : "sync-note");
    this.showModal("switchModal");
    if (block) return;
    const msg = await Cloud.leaveBlock();
    show(msg, "warn-box");
    if (!msg) this.pickPerson(null);
  },

  /* null = la lista; "" = otra cuenta; correo = esa persona */
  pickPerson(email) {
    const list = document.getElementById("switchList"),
      form = document.getElementById("switchForm"),
      known = Cloud.knownPeople(),
      who = known.find((p) => p.e === email);
    if (email === null && !known.length) email = "";
    list.hidden = email !== null;
    form.hidden = email === null;
    if (email === null) {
      const esc = Utils.sanitizeInput;
      const row = (e, icon, name, sub) =>
        `<button type="button" class="person-row" data-email="${esc(e)}"><span class="acc-avatar" aria-hidden="true">${icon}</span><span class="acc-profile-info"><b>${esc(name)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</span><i class="ic ic-chevron-right" aria-hidden="true"></i></button>`;
      list.innerHTML =
        known.map((p) => row(p.e, esc((p.n || p.e).charAt(0).toUpperCase()), p.n || p.e, p.n ? p.e : "")).join("") +
        row("", '<i class="ic ic-user-plus"></i>', "Otra cuenta", "Entrar con otro correo");
      list.onclick = (ev) => {
        const b = ev.target.closest("[data-email]");
        if (b) this.pickPerson(b.dataset.email);
      };
      return;
    }
    form.reset();
    this.formError("switchError", "");
    document.getElementById("switchEmail").value = email;
    document.getElementById("switchEmailRow").hidden = !!email;
    document.getElementById("switchBack").hidden = !known.length;
    const w = document.getElementById("switchWho");
    w.textContent = email ? (who && who.n) || email : "";
    w.hidden = !email;
    document.getElementById(email ? "switchPass" : "switchEmail").focus({ preventScroll: true });
  },

  async doSwitch(ev) {
    ev.preventDefault();
    if (this._switching) return;
    const email = document.getElementById("switchEmail").value.trim(),
      pass = document.getElementById("switchPass");
    if (!email || !pass.value)
      return this.formError("switchError", email ? "Escribe la contraseña." : "Escribe el correo y la contraseña.");
    const block = this.switchBlock();
    if (block) return this.formError("switchError", block);
    const b = document.getElementById("switchBtn");
    this._switching = true; /* la ventana no se cierra hasta terminar: nadie vende a medio cambio */
    b.disabled = true;
    b.textContent = "Entrando…";
    this.formError("switchError", "");
    const msg = await Cloud.switchPerson(email, pass.value);
    pass.value = "";
    if (!msg) return; /* la página se está recargando con la persona nueva */
    this._switching = false;
    b.disabled = false;
    b.textContent = "Entrar";
    if (!this.currentRole) return this.hideModal("switchModal");
    this.formError("switchError", msg);
    pass.focus({ preventScroll: true });
  },

  /* ---------- entrega de turno ----------
     Un turno por caja física. Son dos registros que no se modifican: «{uid}_{inicio}_i» (base) y
     «{uid}_{inicio}_f» (conteo). La empleada nunca ve lo esperado ni la diferencia: los calcula el equipo
     del administrador con todo lo que entró y salió de la caja en ese periodo. */

  openShifts() {
    return Storage_get(SHIFT_KEY, {}) || {};
  },

  myShift() {
    return (this.accountUid && this.openShifts()[this.accountUid]) || null;
  },

  setShift(uid, v) {
    const all = this.openShifts();
    if (v) all[uid] = v;
    else delete all[uid];
    Storage_set(SHIFT_KEY, all);
  },

  openShift() {
    this.hideModal("personModal");
    const mine = this.myShift(),
      all = this.openShifts();
    const others = mine
      ? []
      : Object.keys(all)
          .filter((u) => u !== this.accountUid)
          .map((u) => all[u].n || "Otra persona");
    this._shift = { end: !!mine };
    document.getElementById("shiftTitle").textContent = mine ? "Entregar turno" : "Empezar turno";
    document.getElementById("shiftText").textContent = mine
      ? "Cuenta todo el efectivo que hay en la caja, también la base, y escribe el total."
      : "Cuenta el efectivo con el que recibes la caja y escríbelo.";
    document.getElementById("shiftLabel").textContent = mine ? "Efectivo contado" : "Base de la caja";
    document.getElementById("shiftBtn").textContent = mine ? "Entregar turno" : "Empezar turno";
    document.getElementById("shiftAmount").value = "";
    this.formError("shiftError", "");
    const w = document.getElementById("shiftWarn");
    w.hidden = !others.length;
    w.textContent = others.length
      ? `${others.join(", ")} no ha entregado su turno en este equipo. Primero debe entregarlo: si los turnos se cruzan, el mismo dinero cuenta en los dos.`
      : "";
    this.showModal("shiftModal");
    document.getElementById("shiftAmount").focus({ preventScroll: true });
  },

  confirmShift(ev) {
    ev.preventDefault();
    if (!this._shift) return;
    const raw = document.getElementById("shiftAmount").value;
    if (!/\d/.test(raw)) return this.formError("shiftError", "Escribe cuánto contaste. Si no hay efectivo, escribe 0.");
    this.formError("shiftError", "");
    const monto = Utils.parseFormattedNumber(raw),
      end = this._shift.end;
    this.ask(
      {
        title: `${end ? "¿Entregar el turno con" : "¿Empezar el turno con"} ${Utils.formatCurrency(monto)}?`,
        text: "Queda guardado y después no se puede cambiar.",
        ok: end ? "Entregar" : "Empezar",
        cancel: "Corregir",
        safe: true,
      },
      () => this.saveShift(monto),
    );
  },

  saveShift(monto) {
    const s = this._shift,
      uid = this.accountUid;
    this._shift = null; /* doble toque: una sola vez */
    if (!s || !uid) return;
    const open = this.myShift(),
      now = Math.round(Utils.now());
    this.hideModal("shiftModal");
    if (s.end !== !!open) return Toast.warning("Este turno ya se registró en otra ventana");
    const t = open ? open.t : now,
      id = `${uid}_${t}`;
    const rec = {
      id: id + (open ? "_f" : "_i"),
      timestamp: now,
      name: this.currentUserLabel().slice(0, 40),
      monto,
    };
    if (open) rec.ini = id + "_i";
    this.state.turnos.push(rec);
    this.logActivity(`Turno ${open ? "entregado" : "empezado"}: ${rec.name}`);
    this.saveState();
    this.setShift(uid, open ? null : { t, n: rec.name });
    this.render();
    if (!open) return Toast.success("Turno empezado");
    this.ask({
      title: "Turno entregado",
      text: `${Utils.formatDate(now)} · Contaste ${Utils.formatCurrency(monto)}.`,
      ok: "Entendido",
    });
  },

  /* Hora del último cierre del día. «drinkRank» también la trae y lo escribe un equipo en 2.14.0. */
  lastClose() {
    const at = (id) => +((this.state.settings || []).find((x) => x.id === id) || {}).at || 0;
    return Math.max(at("cierre"), at("drinkRank"));
  },

  /* Turnos sin archivar, del más nuevo al más viejo. Las ventas de antes de un cierre ya no están aquí: un
     turno que lo cruza queda «incompleto» en vez de mostrar una diferencia falsa. */
  shiftRows() {
    const S = this.state,
      by = {},
      done = new Set(S.arqueos.map((a) => a.id)),
      closed = this.lastClose();
    S.turnos.forEach((e) => {
      const id = e.id.slice(0, -2);
      (by[id] = by[id] || {})[e.id.slice(-1)] = e;
    });
    const rows = Object.keys(by)
      .filter((id) => !done.has("T" + id))
      .map((id) => {
        const { i, f } = by[id],
          cut = id.lastIndexOf("_"),
          start = +id.slice(cut + 1),
          end = f ? f.timestamp : null,
          why = !f
            ? ""
            : !i
              ? "falta el registro de inicio"
              : start < closed
                ? "el día se cerró durante este turno o antes de que llegara a la nube"
                : end < start
                  ? "la hora de ese equipo cambió"
                  : "";
        const r = {
          id,
          start,
          end,
          why,
          name: Cloud.staffName(id.slice(0, cut)) || (i || f).name || "Sin nombre",
          base: i ? i.monto : null,
          contado: f ? f.monto : null,
        };
        if (f && !why) {
          r.esperado = this.cashBetween(start, end, r.base).esperado;
          r.dif = r.contado - r.esperado;
        }
        return r;
      })
      .sort((a, b) => b.start - a.start);
    const fin = (r) => r.end || Infinity;
    rows.forEach((r, k) => {
      r.cruce = rows.filter((x) => x !== r && x.start < fin(r) && r.start < fin(x)).map((x) => x.name);
      /* La base debería ser el fondo de caja o lo que dejó contado el turno anterior */
      const prev = rows.slice(k + 1).find((x) => x.end && x.end <= r.start);
      r.otraBase =
        r.base !== null && !r.why && r.base !== (S.cashFund || 0) && !(prev && prev.contado === r.base);
    });
    return rows;
  },

  shiftDiff(d) {
    return d === 0
      ? '<span class="pay-tag cash"><i class="ic ic-circle-check" aria-hidden="true"></i>Cuadra</span>'
      : `<span class="pay-tag ${d < 0 ? "pending" : "transfer"}">${d < 0 ? "Faltó" : "Sobró"} ${Utils.formatCurrency(Math.abs(d))}</span>`;
  },

  renderShifts() {
    const c = document.getElementById("shiftsList"),
      rows = this.shiftRows(),
      esc = Utils.sanitizeInput,
      m = (n) => (n == null ? "—" : Utils.formatCurrency(n));
    if (!rows.length) {
      c.innerHTML =
        '<div class="empty-state"><i class="ic ic-hand-coins"></i><p>Sin turnos desde el último cierre</p></div>';
      return;
    }
    c.innerHTML = rows
      .map((r) => {
        const notes = [];
        if (r.why) notes.push(`Incompleto: ${r.why}. No se puede calcular la diferencia.`);
        if (r.cruce.length)
          notes.push(`Se cruza con el turno de ${r.cruce.join(", ")}: el mismo dinero cuenta en los dos.`);
        if (r.otraBase)
          notes.push(`La base no es igual al fondo de caja (${m(this.state.cashFund || 0)}).`);
        return `<div class="shift-row"><div class="shift-head"><div class="sale-info"><div class="sale-id">${esc(r.name)}</div><div class="sale-details">${Utils.formatDate(r.start)} – ${r.end ? Utils.formatDate(r.end) : "sin entregar"}</div></div>${
          !r.end
            ? `<span class="pay-tag pending"><i class="ic ic-clock" aria-hidden="true"></i>Abierto</span><button type="button" class="icon-btn danger" data-id="${esc(r.id)}" onclick="app.removeShift(this.dataset.id)" aria-label="Quitar el turno de ${esc(r.name)}" title="Quitar turno"><i class="ic ic-trash-2"></i></button>`
            : r.why
              ? '<span class="pay-tag pending">Incompleto</span>'
              : this.shiftDiff(r.dif)
        }</div><dl class="shift-nums"><div><dt>Base</dt><dd class="num">${m(r.base)}</dd></div><div><dt>Contado</dt><dd class="num">${m(r.contado)}</dd></div><div><dt>Esperado</dt><dd class="num">${m(r.esperado)}</dd></div></dl>${notes
          .map((n) => `<div class="warn-box">${esc(n)}</div>`)
          .join("")}</div>`;
      })
      .join("");
  },

  /* Un turno abierto por error o que nadie entregó */
  removeShift(id) {
    if (this.currentRole !== "admin") return;
    this.ask(
      {
        title: "¿Quitar este turno?",
        text: "Solo se borra el registro de inicio. Las ventas no cambian.",
        ok: "Quitar",
        cancel: "Cancelar",
      },
      () => {
        this.state.turnos = this.state.turnos.filter((e) => e.id !== id + "_i");
        const cut = id.lastIndexOf("_"),
          o = this.openShifts()[id.slice(0, cut)];
        if (o && o.t === +id.slice(cut + 1)) this.setShift(id.slice(0, cut), null);
        this.logActivity("Turno abierto quitado");
        this.saveState();
        this.render();
      },
    );
  },

  /* Cierre del día: cada turno terminado queda en «arqueos» con un id que sale del turno (si dos
     administradores cierran, no se repite). Los abiertos siguen. Va ANTES de vaciar las ventas. */
  freezeShifts() {
    const rows = this.shiftRows(),
      open = new Set(rows.filter((r) => !r.end).map((r) => r.id));
    rows
      .filter((r) => r.end)
      .forEach((r) =>
        this.state.arqueos.push({
          id: "T" + r.id,
          timestamp: r.end,
          physical: r.contado,
          expected: r.why ? null : r.esperado,
          difference: r.why ? null : r.dif,
          user: "turno",
          name: r.name,
          base: r.base,
          start: r.start,
          note: r.why ? "Incompleto: " + r.why : r.cruce.length ? "Se cruzó con otro turno" : "",
        }),
      );
    this.state.turnos = this.state.turnos.filter((e) => open.has(e.id.slice(0, -2)));
    this.state.settings = this.state.settings
      .filter((x) => x.id !== "cierre")
      .concat({ id: "cierre", at: Math.round(Utils.now()) });
  },
});
