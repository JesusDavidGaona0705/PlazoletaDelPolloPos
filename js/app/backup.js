/* Copia de seguridad en un archivo (solo administradores, ventana ☁️).

   La copia trae todo lo del negocio que hay en la nube, cierres incluidos. No trae cuentas ni contraseñas.
   Restaurar SOLO AGREGA registros que hoy no existen en la nube: se comparan otra vez justo antes de escribir y se
   mandan directo a la nube; los equipos (también este) los reciben como un cambio de otro. Así no se toca el
   inventario, no suena nada y ninguna comparación puede creer que aquí se borró algo. */

const BACKUP_FORMAT = "plazoleta-pos-copia";
const BACKUP_MAX = 150e6; /* bytes */
const BACKUP_DAYS = 7;
/* Lo del día abierto: al cerrar sale de aquí y queda en el cierre. Traerlo de vuelta duplicaría dinero. */
const DAY_COLS = ["sales", "abonos", "expenses", "mermas", "usageHistory", "arqueos", "turnos"];
/* Ajustes que dependen de cada momento (hora del cierre, orden de gaseosas, fecha de la copia) */
const MOMENT_SETTINGS = ["cierre", "drinkRank", "copia"];
const GROUP_NAME = {
  products: ["producto", "productos"],
  categories: ["categoría", "categorías"],
  clients: ["cliente", "clientes"],
  settings: ["ajuste", "ajustes"],
  archives: ["cierre de día", "cierres de día"],
  stockHistory: ["entrada de inventario", "entradas de inventario"],
  activityLog: ["registro de actividad", "registros de actividad"],
  sales: ["venta", "ventas"],
  abonos: ["abono", "abonos"],
  expenses: ["gasto", "gastos"],
  mermas: ["merma", "mermas"],
  usageHistory: ["uso de sobrantes", "usos de sobrantes"],
  arqueos: ["arqueo", "arqueos"],
  turnos: ["registro de turno", "registros de turno"],
};
/* Error cuyo texto se le muestra a la persona tal cual */
const notice = (m) => Object.assign(new Error(m), { notice: true });
const countOf = (c, n) => `${Utils.formatNumber(n)} ${GROUP_NAME[c][n === 1 ? 0 : 1]}`;

Object.assign(POSApp.prototype, {
  /* ---------- descargar ---------- */

  lastBackup() {
    return +((this.state.settings || []).find((x) => x.id === "copia") || {}).at || 0;
  },

  /* Parte de la ventana ☁️ */
  backupCard() {
    const at = this.lastBackup();
    return `<div class="sync-sep"></div><div class="form-group"><label class="form-label"><i class="ic ic-save"></i> Copia de seguridad</label>
      <p class="sync-note">Última copia: <b>${at ? Utils.formatDateFull(at) : "nunca"}</b>. Guarda el archivo fuera de este equipo (USB, Drive). Trae ventas, nombres y teléfonos de clientes: no lo compartas.</p>
      <button type="button" class="btn btn-primary btn-block" onclick="app.downloadBackup()"${this._copying ? " disabled" : ""}><i class="ic ic-download"></i> ${this._copying ? "Preparando la copia…" : "Descargar copia"}</button>
      <button type="button" class="btn btn-outline btn-block" style="margin-top:.5rem" onclick="app.openRestore()"><i class="ic ic-upload"></i> Restaurar una copia</button></div>`;
  },

  /* Arma el archivo con lo que hay en la nube: { text, bad } o { error } */
  async makeBackup() {
    const c = await Cloud.snapshot();
    if (c.error) return c;
    let bad = 0;
    const ok = (v) => v || (bad++, false);
    const datos = {};
    Cloud.COLS.forEach((n) => {
      datos[n] = Object.values(c.nodes[n] || {}).filter((s) => ok(Cloud.checkRec(n, s)));
    });
    const archives = Object.entries(c.archives).filter((a) => ok(this.checkArchive(a)));
    return {
      bad,
      text: JSON.stringify({
        formato: BACKUP_FORMAT,
        version: 1,
        app: APP_VERSION,
        fecha: Math.round(Utils.now()),
        datos,
        stock: c.nodes.stock || {},
        cfg: c.nodes.cfg || {},
        cnt: c.nodes.cnt || {},
        archives,
      }),
    };
  },

  /* before: la copia que se guarda antes de restaurar. Devuelve si se pudo. */
  async downloadBackup(before) {
    if (this.currentRole !== "admin" || this._copying) return false;
    this._copying = true;
    Cloud.renderModal();
    let r;
    try {
      r = await this.makeBackup();
      if (!r.error) {
        const d = new Date(),
          z = (n) => String(n).padStart(2, "0");
        Utils.downloadFile(
          `${before === true ? "copia-antes-de-restaurar" : "copia-plazoleta"}-${Utils.localDate(d)}-${z(d.getHours())}${z(d.getMinutes())}.json`,
          new Blob([r.text], { type: "application/json" }),
        );
      }
    } catch (e) {
      r = { error: "No se pudo crear el archivo en este equipo. Inténtalo desde un computador." };
    }
    this._copying = false;
    if (r.error) Toast.error("No se hizo la copia. " + r.error);
    else if (before !== true) {
      this.state.settings = this.state.settings
        .filter((x) => x.id !== "copia")
        .concat({ id: "copia", at: Math.round(Utils.now()) });
      this.logActivity("Copia de seguridad descargada");
      this.saveState();
      if (r.bad)
        Toast.warning(`Copia descargada, pero ${r.bad} registro(s) dañado(s) de la nube no se pudieron incluir`);
      else Toast.success("Copia descargada. Guárdala fuera de este equipo");
    }
    Cloud.renderModal();
    return !r.error;
  },

  /* Una vez por sesión, cuando ya entró el administrador y llegaron los datos de la nube (lo que pase de último) */
  remindBackup() {
    if (this._copyReminded || this.currentRole !== "admin") return;
    const at = this.lastBackup(),
      recent = Utils.now() - at < BACKUP_DAYS * 864e5;
    if (!recent && !Cloud.info().ready) return;
    this._copyReminded = true;
    if (recent) return;
    Toast.action(
      at
        ? `La última copia de seguridad es de hace ${Math.floor((Utils.now() - at) / 864e5)} días`
        : "Todavía no has hecho una copia de seguridad",
      "Hacer copia",
      () => Cloud.openModal(),
      "warning",
    );
  },

  /* ---------- leer y revisar el archivo ---------- */

  /* [clave, texto] de un cierre → { k, str, a } o null */
  checkArchive(x) {
    try {
      const [k, str] = x;
      if (x.length !== 2 || typeof k !== "string" || !/^[\w-]{1,40}$/.test(k) || k in {}) return null;
      const a = JSON.parse(str),
        t = a.trimmed || {},
        list = (v) => v == null || (Array.isArray(v) && v.every((e) => e && typeof e === "object"));
      const good =
        !Array.isArray(a) &&
        typeof t === "object" &&
        [a.sales, a.abonos, a.expenses, a.mermas, a.usageHistory, a.arqueosDia, a.pendingSales].every(list) &&
        [t.stockHistory, t.arqueos].every(list) &&
        !/"__proto__"\s*:/.test(JSON.stringify(a));
      return good ? { k, str, a } : null;
    } catch (e) {
      return null;
    }
  },

  /* Revisa TODO el archivo antes de ofrecer nada. Lanza un aviso con lo que está mal. */
  readBackup(text) {
    const fail = (m) => {
      throw notice(m);
    };
    const DAMAGED = "El archivo está dañado, incompleto o fue modificado. No se cambió nada.";
    let f;
    try {
      f = JSON.parse(text);
    } catch (e) {
      fail(DAMAGED);
    }
    if (!f || f.formato !== BACKUP_FORMAT) fail("Ese archivo no es una copia de seguridad de esta app. No se cambió nada.");
    if (f.version !== 1)
      fail("Esta copia se hizo con una versión más nueva de la app. Actualiza este equipo y vuelve a intentarlo.");
    if (!f.datos || typeof f.datos !== "object" || !(f.fecha > 0) || !Number.isFinite(f.fecha) || !Array.isArray(f.archives))
      fail(DAMAGED);
    const data = {};
    Cloud.COLS.forEach((c) => {
      if (!Array.isArray(f.datos[c])) fail(DAMAGED);
      data[c] = f.datos[c].map((s) => Cloud.checkRec(c, s) || fail(DAMAGED));
      if (new Set(data[c].map((r) => r.k)).size !== data[c].length) fail(DAMAGED);
    });
    const archives = f.archives.map((x) => (Array.isArray(x) && this.checkArchive(x)) || fail(DAMAGED));
    if (new Set(archives.map((r) => r.k)).size !== archives.length) fail(DAMAGED);
    const nums = (o, good) => {
      if (!o || typeof o !== "object" || Array.isArray(o)) fail(DAMAGED);
      return new Map(
        Object.entries(o).map(([k, v]) =>
          good(k) && typeof v === "number" && Math.abs(v) <= 1e9 ? [k, v] : fail(DAMAGED),
        ),
      );
    };
    return {
      fecha: f.fecha,
      data,
      archives,
      stock: nums(f.stock, (k) => /^[\w-]{1,64}$/.test(k) && !(k in {})),
      cfg: nums(f.cfg, (k) => Cloud.CFG_KEYS.includes(k)),
      cnt: nums(f.cnt, (k) => Cloud.CNT_KEYS.includes(k)),
    };
  },

  /* ¿La nube está recién creada? Estricto: sin un solo registro del negocio, sin cierres, con los contadores en 0 y
     con los productos y categorías de ejemplo tal como vienen (nadie los ha tocado). */
  cloudIsEmpty(cloud) {
    const N = cloud.nodes,
      none = (o) => !Object.keys(o || {}).length;
    const sample = (c, list, skip) => {
      const by = new Map(list.map((x) => [x.id, x]));
      return Object.values(N[c] || {}).every((s) => {
        const r = Cloud.checkRec(c, s),
          d = r && by.get(r.e.id);
        return (
          !!d &&
          Object.keys(d).every((k) => skip.includes(k) || JSON.stringify(d[k]) === JSON.stringify(r.e[k])) &&
          (r.e.chickenUnits == null || r.e.chickenUnits === (d.chickenUnits || this.guessChickenUnits(d.name)))
        );
      });
    };
    const products = this.getDefaultProducts().concat(this.broasterProducts());
    return (
      none(cloud.archives) &&
      Cloud.COLS.every((c) => ["products", "categories", "settings", "activityLog"].includes(c) || none(N[c])) &&
      Object.keys(N.settings || {}).every((k) => k === "copia") &&
      Object.values(N.cnt || {}).every((v) => !v) &&
      !+(N.cfg || {}).cashFund &&
      [0, 30].includes(+(N.cfg || {}).dailyGoal || 0) &&
      Object.keys(N.stock || {}).every((k) => +N.stock[k] === ((products.find((p) => p.id === k) || {}).stock || 0)) &&
      sample("products", products, ["stock", "_o"]) &&
      sample("categories", this.defaultCategories().concat(this.broasterCategory()), [])
    );
  },

  /* Qué falta en la nube y qué se puede agregar sin duplicar dinero ni revivir lo ya cobrado.
     groups: { id, on, label, note, recs: [[colección, registro]] } · picks: igual, de a uno (fiados y mesas) */
  restorePlan(file, cloud) {
    const N = cloud.nodes,
      D = file.data,
      empty = this.cloudIsEmpty(cloud);
    const inCloud = (c, k) => Object.prototype.hasOwnProperty.call(N[c] || {}, k);
    const cloudArchives = Object.entries(cloud.archives)
      .map((x) => this.checkArchive(x))
      .filter(Boolean);
    /* Todo lo que ya está dentro de un cierre, de la nube o de esta misma copia */
    const closed = new Set();
    const archives = cloudArchives.concat(file.archives);
    archives.forEach(({ a }) => {
      const t = a.trimmed || {};
      [
        ["sales", a.sales],
        ["abonos", a.abonos],
        ["expenses", a.expenses],
        ["mermas", a.mermas],
        ["usageHistory", a.usageHistory],
        ["arqueos", a.arqueosDia],
        ["arqueos", t.arqueos],
        ["stockHistory", t.stockHistory],
      ].forEach(([c, list]) =>
        (list || []).forEach((e) => closed.add(c + "/" + String(e.id).replace(/\./g, "_"))),
      );
    });
    /* El último cierre que se conoce, por la nube o por la copia */
    const lastClose = D.settings
      .filter((r) => r.e.id === "cierre" || r.e.id === "drinkRank")
      .map((r) => r.e.at)
      .concat(archives.map((x) => x.a.archivedAt))
      .reduce((a, b) => Math.max(a, +b || 0), this.lastClose());
    const missing = (c) => D[c].filter((r) => !inCloud(c, r.k));
    const groups = [],
      picks = [],
      skipped = { cerrado: 0, viejo: 0, pagado: 0, mesa: 0, repetido: 0 };
    const names = (list) => {
      const t = list.slice(0, 6).map((r) => r.e.name).join(", ");
      return list.length > 6 ? `${t} y ${list.length - 6} más` : t;
    };
    const group = (c, list, note, on = true) =>
      list.length && groups.push({ id: c, on, label: countOf(c, list.length), note, recs: list.map((r) => [c, r]) });

    /* Base vacía: los productos y categorías de ejemplo que también están en la copia se cambian por los suyos */
    const own = (c) => (empty ? D[c].filter((r) => N[c]?.[r.k] !== r.str) : missing(c));
    const prods = own("products");
    group("products", prods, names(prods) + (empty ? "" : ". Vuelven con 0 existencias: revísalas después."));
    const cats = own("categories");
    group("categories", cats, names(cats));
    const clients = missing("clients");
    group("clients", clients, names(clients));
    group(
      "settings",
      missing("settings").filter(
        (r) => r.e.id !== "copia" && (empty || !(MOMENT_SETTINGS.includes(r.e.id) || TRANSFER_REC.test(r.e.id))),
      ),
      empty ? "Factura, pronóstico, mesas y transferencias por verificar" : "Factura, pronóstico o número de mesas",
    );

    /* Un cierre con ventas que siguen abiertas en la nube las contaría dos veces */
    const open = (x) =>
      [["sales", x.a.sales], ["abonos", x.a.abonos], ["expenses", x.a.expenses]].some(([c, list]) =>
        (list || []).some((e) => inCloud(c, String(e.id).replace(/\./g, "_"))),
      );
    const arch = file.archives.filter((x) => !Object.prototype.hasOwnProperty.call(cloud.archives, x.k));
    skipped.repetido = arch.filter(open).length;
    group("archives", arch.filter((x) => !open(x)), "Quedan en el archivo de la nube; no cambian la caja de hoy");

    const old = Utils.now() - 180 * 864e5;
    group(
      "stockHistory",
      missing("stockHistory").filter((r) => !closed.has("stockHistory/" + r.k) && (+r.e.timestamp || 0) >= old),
      "Solo el historial: no cambia las existencias",
    );
    if (empty)
      group(
        "activityLog",
        missing("activityLog")
          .sort((a, b) => (+b.e.time || 0) - (+a.e.time || 0))
          .slice(0, Math.max(0, 200 - Object.keys(N.activityLog || {}).length)),
        "",
      );

    /* El día abierto */
    const moved = (c, k) => c === "sales" && inCloud("pendingSales", k);
    const turnClosed = (r) => {
      const t = "arqueos/T" + r.e.id.slice(0, -2).replace(/\./g, "_");
      return closed.has(t) || inCloud("arqueos", t.slice(8));
    };
    const day = [];
    DAY_COLS.forEach((c) =>
      missing(c).forEach((r) => {
        if (closed.has(c + "/" + r.k) || (c === "turnos" && turnClosed(r))) return skipped.cerrado++;
        if (moved(c, r.k)) return;
        const ts = c === "turnos" ? +r.e.id.split("_").slice(-2)[0] : +r.e.timestamp || 0;
        /* De un día ya cerrado y sin cierre que lo tenga: sumarlo a hoy sería falso */
        if (!empty && ts <= lastClose) return skipped.viejo++;
        day.push([c, r]);
      }),
    );
    if (day.length) {
      const by = DAY_COLS.map((c) => [c, day.filter((x) => x[0] === c).length]).filter((x) => x[1]);
      const sum = day.reduce(
        (t, [c, r]) => t + (c === "sales" ? this.saleSaldo(r.e) : c === "abonos" ? r.e.monto : 0),
        0,
      );
      groups.push({
        id: "day",
        on: empty,
        label: "Movimientos del día sin cerrar",
        note:
          by.map(([c, n]) => countOf(c, n)).join(", ") +
          (sum ? ` (${Utils.formatCurrency(sum)} entre ventas y abonos)` : "") +
          ". Si los marcas, cuentan en la caja de hoy.",
        recs: day,
      });
    }

    /* Fiados: de a uno y sin marcar. Los que ya aparecen pagados ni se ofrecen. */
    const paid = new Set(D.sales.map((r) => r.k));
    missing("pendingSales").forEach((r) => {
      if (paid.has(r.k) || inCloud("sales", r.k) || closed.has("sales/" + r.k)) return skipped.pagado++;
      picks.push({
        id: "pendingSales/" + r.k,
        title: "Por cobrar",
        label: `${this.saleName(r.e)} · ${Utils.formatCurrency(this.saleSaldo(r.e))}`,
        note: `Factura ${this.saleNumberText(r.e)} · ${Utils.formatDate(+r.e.timestamp || 0)}`,
        recs: [["pendingSales", r]],
      });
    });
    /* Mesas: no hay cómo saber si ya se cobraron, así que también se eligen de a una. Si la mesa sigue abierta en la
       nube, lo que le falta es porque alguien lo cobró o lo quitó. */
    const tables = new Map();
    D.orderItems.forEach((r) => {
      const t = tables.get(r.e.orderId) || { items: [], live: false };
      if (inCloud("orderItems", r.k)) t.live = true;
      else t.items.push(r);
      tables.set(r.e.orderId, t);
    });
    tables.forEach((t, oid) => {
      if (!t.items.length) return;
      const o = D.openOrders.find((r) => r.e.id === oid);
      if (t.live || (o && inCloud("openOrders", o.k))) return (skipped.mesa += t.items.length);
      picks.push({
        id: "orderItems/" + t.items[0].k,
        title: "Mesas abiertas",
        label: `${o ? this.orderLabel(o.e) : "Pedido recuperado"} · ${Utils.formatCurrency(t.items.reduce((s, r) => s + r.e.price * r.e.quantity, 0))}`,
        note: `${t.items.length} ${t.items.length === 1 ? "producto" : "productos"}${o && o.e.openedAt ? " · abierta " + Utils.formatDate(+o.e.openedAt || 0) : ""}`,
        recs: (o ? [["openOrders", o]] : []).concat(t.items.map((r) => ["orderItems", r])),
      });
    });

    const inv = Math.round(file.cnt.get("inv") || 0),
      now = +(N.cnt || {}).inv || 0;
    return { empty, groups, picks, skipped, inv: inv > now ? inv : 0, now };
  },

  /* ---------- ventana de restaurar ---------- */

  openRestore() {
    if (this.currentRole !== "admin") return;
    this._restore = null;
    document.getElementById("restoreFile").value = "";
    this.renderRestore("");
    this.hideModal("syncModal");
    this.showModal("restoreModal");
    document.getElementById("restoreFile").focus({ preventScroll: true });
  },

  async openRestoreFile() {
    const input = document.getElementById("restoreFile"),
      file = input.files[0];
    if (!file || this._restoring || this.currentRole !== "admin") return;
    this._restore = null;
    const turn = (this._restoreTurn = (this._restoreTurn || 0) + 1);
    this.renderRestore("Revisando el archivo…");
    let msg = "";
    try {
      if (!file.size || file.size > BACKUP_MAX)
        throw notice(file.size ? "El archivo es demasiado grande para ser una copia." : "El archivo está vacío.");
      const copy = this.readBackup(await file.text());
      const cloud = await Cloud.snapshot();
      if (cloud.error) msg = cloud.error;
      else if (turn === this._restoreTurn) this._restore = { copy, plan: this.restorePlan(copy, cloud) };
    } catch (e) {
      msg = e.notice ? e.message : "No se pudo leer el archivo. No se cambió nada.";
    }
    /* Mientras se leía se eligió otro archivo */
    if (turn === this._restoreTurn) this.renderRestore(msg, !!msg);
  },

  renderRestore(msg, bad) {
    const esc = Utils.sanitizeInput,
      R = this._restore,
      box = document.getElementById("restoreBody"),
      m = document.getElementById("restoreMsg"),
      btn = document.getElementById("restoreBtn");
    m.className = bad ? "warn-box" : "sync-note";
    m.textContent = msg;
    m.hidden = !msg;
    btn.hidden = !R;
    btn.disabled = false;
    if (!R) return (box.textContent = "");
    const { plan, copy } = R,
      s = plan.skipped;
    const row = (x, attr, on) =>
      `<label class="restore-row"><input type="checkbox" ${attr}="${esc(x.id)}"${on ? " checked" : ""} /><span><b>${esc(x.label)}</b>${x.note ? `<small>${esc(x.note)}</small>` : ""}</span></label>`;
    const head = (t) => `<label class="form-label" style="margin-top:14px">${t}</label>`;
    let h = `<p class="sync-note">Copia del ${esc(Utils.formatDateFull(copy.fecha))}</p>`;
    if (plan.empty)
      h +=
        '<div class="warn-box">La nube está recién creada. También vuelven las existencias, los pollos, el fondo de caja y la meta de la copia. Los productos de ejemplo que no estén en ella se quedan: bórralos después si no los usas.</div>';
    if (plan.groups.length)
      h += head("Falta en la nube") + plan.groups.map((g) => row(g, "data-group", g.on)).join("");
    ["Por cobrar", "Mesas abiertas"].forEach((t) => {
      const list = plan.picks.filter((p) => p.title === t);
      if (!list.length) return;
      h +=
        head(t) +
        `<p class="sync-note">${
          t === "Por cobrar"
            ? "Estas deudas están en la copia y ya no en la nube. Marca solo las que de verdad te deben todavía: pudieron pagarlas o las borraste."
            : "Marca solo las que sigan sin cobrar. La app no puede saber si ya las cobraste."
        }</p>` +
        (list.length > 1
          ? `<button type="button" class="btn btn-outline btn-sm" data-all="${t}" onclick="app.checkAllRestore(this.dataset.all)">Marcar todas</button>`
          : "") +
        list.map((p) => row(p, "data-pick", false)).join("");
    });
    if (plan.inv) h += `<p class="sync-note">El número de factura sube de ${esc(String(plan.now))} a ${esc(String(plan.inv))} para no repetir.</p>`;
    const no = [
      [s.cerrado, "ya están en un día cerrado"],
      [s.viejo, "son de días ya cerrados y no están en ningún cierre: sumarlos a hoy daría cuentas falsas"],
      [s.pagado, "deudas que ya aparecen pagadas"],
      [s.mesa, "productos de mesas que siguen abiertas: alguien los cobró o los quitó"],
      [s.repetido, "cierres con ventas que siguen abiertas en la nube"],
    ].filter((x) => x[0]);
    if (no.length)
      h += head("No se agregan") + no.map(([n, t]) => `<p class="sync-note">${Utils.formatNumber(n)}: ${t}.</p>`).join("");
    if (!plan.groups.length && !plan.picks.length && !plan.inv) {
      btn.hidden = true;
      h += '<div class="empty-state"><i class="ic ic-circle-check"></i><p>No falta nada: lo de esta copia ya está en la nube</p></div>';
    }
    box.innerHTML = h;
  },

  checkAllRestore(title) {
    const ids = this._restore.plan.picks.filter((p) => p.title === title).map((p) => p.id);
    document.querySelectorAll("#restoreBody [data-pick]").forEach((c) => {
      if (ids.includes(c.dataset.pick)) c.checked = true;
    });
  },

  confirmRestore() {
    const R = this._restore;
    if (!R || this._restoring || this.currentRole !== "admin") return;
    const on = (attr) =>
      new Set(Array.from(document.querySelectorAll(`#restoreBody [data-${attr}]:checked`)).map((c) => c.dataset[attr]));
    const sel = { groups: on("group"), picks: on("pick") };
    const list = R.plan.groups
      .filter((g) => sel.groups.has(g.id))
      .concat(R.plan.picks.filter((p) => sel.picks.has(p.id)));
    if (!list.length && !R.plan.inv && !R.plan.empty) return Toast.warning("Marca qué quieres restaurar");
    /* Solo lo que la persona vio en la lista, aunque al volver a comparar falte algo más */
    sel.seen = new Set(list.flatMap((x) => x.recs.map(([c, r]) => c + "/" + r.k)));
    const day = list.some((x) => x.id === "day") && !R.plan.empty;
    this.ask(
      {
        title: `¿Agregar ${Utils.formatNumber(sel.seen.size)} ${sel.seen.size === 1 ? "registro" : "registros"}?`,
        text:
          (day ? "Los movimientos del día van a cambiar la caja de hoy. " : "") +
          "Primero se descarga una copia de cómo está todo ahora. Nada de lo que tienes se borra.",
        ok: "Restaurar",
        cancel: "Volver",
        safe: true,
      },
      () => this.runRestore(R.copy, sel, R.plan.empty),
    );
  },

  async runRestore(copy, sel, wasEmpty) {
    if (this._restoring) return;
    this._restoring = true;
    const btn = document.getElementById("restoreBtn");
    const step = (t) => {
      const m = document.getElementById("restoreMsg");
      m.className = "sync-note";
      m.textContent = t;
      m.hidden = false;
      btn.disabled = true;
    };
    let n = 0,
      msg = "",
      done = false;
    try {
      step("Descargando antes una copia de cómo está todo…");
      if (!(await this.downloadBackup(true))) throw notice("No se pudo guardar antes una copia del estado actual. No se cambió nada.");
      step("Restaurando. No cierres la app…");
      const cloud = await Cloud.snapshot();
      if (cloud.error) throw notice(cloud.error + " No se cambió nada.");
      const plan = this.restorePlan(copy, cloud);
      if (plan.empty !== wasEmpty) {
        this._restore = { copy, plan };
        throw notice("La nube cambió mientras revisabas. Mira otra vez la lista y vuelve a restaurar. No se cambió nada.");
      }
      const chosen = plan.groups
        .filter((g) => sel.groups.has(g.id))
        .concat(plan.picks.filter((p) => sel.picks.has(p.id)))
        .map((x) => x.recs.filter(([c, r]) => sel.seen.has(c + "/" + r.k)));
      /* Lo que entra junto o no entra: los productos de una mesa; lo demás, registro por registro */
      let units = chosen.flatMap((list) => (/^o/.test(list[0]?.[0] || "") ? [list] : list.map((x) => [x])));
      if (plan.empty) {
        /* Contadores y todo lo que solo se puede restaurar con la base vacía van en UN envío (todo o nada): si se
           corta después, al repetir solo falta agregar lo demás. */
        const first = {},
          now = units.filter(
            ([[c, r]]) =>
              !["archives", "clients", "stockHistory"].includes(c) &&
              (c !== "products" || Cloud.has("products/" + r.k)),
          );
        Cloud.CNT_KEYS.forEach((k) => k !== "inv" && (first["cnt/" + k] = copy.cnt.get(k) || 0));
        copy.cfg.forEach((v, k) => (first["cfg/" + k] = v));
        copy.data.products.forEach((r) => {
          const p = "products/" + r.k;
          if (sel.seen.has(p) || Cloud.has(p)) first["stock/" + r.k] = copy.stock.get(r.k) || 0;
        });
        now.flat().forEach(([c, r]) => (first[c + "/" + r.k] = r.str));
        await Cloud.write(first);
        n = now.flat().length;
        units = units.filter((u) => !now.includes(u));
      }
      if (plan.inv) await Cloud.raiseInvoice(plan.inv);
      let part = {},
        size = 0,
        count = 0;
      const send = async () => {
        if (!count) return;
        await Cloud.write(part);
        n += count;
        part = {};
        size = count = 0;
      };
      for (const unit of units) {
        /* Última comparación: lo que ya exista no se toca */
        if (unit.some(([c, r]) => Cloud.has(c + "/" + r.k))) continue;
        const up = {};
        unit.forEach(([c, r]) => {
          up[c + "/" + r.k] = r.str;
          /* Un producto siempre tiene existencias en la nube: aquí vuelve con 0 (con la base vacía ya se enviaron) */
          if (c === "products" && !Cloud.has("stock/" + r.k)) up["stock/" + r.k] = 0;
        });
        const len = JSON.stringify(up).length;
        if (count && (size + len > 4e6 || count >= 500)) await send();
        Object.assign(part, up);
        size += len;
        count += unit.length;
      }
      await send();
      done = true;
      msg = `Listo: se agregaron ${Utils.formatNumber(n)} ${n === 1 ? "registro" : "registros"}. Lo que ya tenías no cambió.`;
      this.logActivity("Copia de seguridad restaurada");
      this.saveState();
    } catch (e) {
      const why = e.code === "PERMISSION_DENIED" ? "La nube no aceptó un registro." : "Revisa tu conexión.";
      msg = e.notice
        ? e.message
        : n
          ? `Se cortó a la mitad: alcanzaron a entrar ${Utils.formatNumber(n)} registros. ${why} Puedes restaurar otra vez el mismo archivo: solo se agrega lo que falte.`
          : `No se pudo escribir en la nube. ${why} Puedes restaurar otra vez el mismo archivo.`;
    }
    this._restoring = false;
    if (done) {
      this._restore = null;
      document.getElementById("restoreFile").value = "";
    }
    this.renderRestore(msg, !done);
  },
});
