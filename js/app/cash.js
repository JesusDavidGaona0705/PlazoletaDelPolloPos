/* Caja: fondo, gastos, arqueo y cierre del día. */

Object.assign(POSApp.prototype, {
  saveCashFund() {
    const a = Utils.parseFormattedNumber(
      document.getElementById("cashFundInput").value,
    );
    if (a < 0) {
      Toast.error("Inválido");
      return;
    }
    this.state.cashFund = a;
    this.hideModal("cashFundModal");
    this.saveState();
    this.render();
    this.logActivity("Fondo de caja cambiado"); /* sin montos: la bitácora la pueden leer las empleadas */
    Toast.success("Guardado");
  },

  registerExpense() {
    const a = Utils.parseFormattedNumber(
      document.getElementById("expenseAmount").value,
    );
    const d = document.getElementById("expenseDetail").value.trim();
    const cat = this.state.selectedExpenseCategory;
    if (!a || a <= 0) {
      Toast.error("Monto");
      return;
    }
    if (!cat) {
      Toast.error("Categoría");
      return;
    }
    const e = {
      id: Utils.generateId(),
      timestamp: Utils.now(),
      amount: a,
      category: cat,
      detail: d,
      user: this.currentUserLabel(),
    };
    if (this.accountUid) e.userId = this.accountUid;
    this.state.expenses.push(e);
    document.getElementById("expenseAmount").value = "";
    document.getElementById("expenseDetail").value = "";
    document
      .querySelectorAll("#expenseCategories .category-btn")
      .forEach((b) => b.classList.remove("active"));
    this.state.selectedExpenseCategory = null;
    this.saveState();
    this.render();
    this.logActivity(`Gasto: ${Utils.formatCurrency(a)} - ${cat}`);
    Toast.success("Gasto registrado");
  },

  /* Efectivo que entró y salió de la caja después de «desde» y hasta «hasta», y cuánto debería haber */
  cashBetween(desde, hasta, base) {
    const S = this.state;
    const sum = (list, f) =>
      (list || []).reduce((t, x) => {
        const at = +x.timestamp || 0;
        return at > desde && at <= hasta ? t + f(x) : t;
      }, 0);
    const salesCash = sum(S.sales, (s) => this.saleCash(s));
    const abonosCash = sum(S.abonos, (a) => this.abonoCash(a));
    const gastos = sum(S.expenses, (e) => e.amount);
    return { salesCash, abonosCash, gastos, esperado: salesCash + abonosCash - gastos + base };
  },

  /* Efectivo y transferencias del día: ventas cobradas + abonos a deudas. Lo ya abonado no se
     vuelve a contar cuando después se cobra el saldo de la factura (ver saleCash). */
  dayTotals() {
    const S = this.state;
    const sum = (list, f) => (list || []).reduce((t, x) => t + f(x), 0);
    const { salesCash, abonosCash, gastos, esperado } = this.cashBetween(
      -Infinity,
      Infinity,
      S.cashFund || 0,
    );
    const salesTransfer = sum(S.sales, (s) => this.saleTransfer(s));
    const abonosTransfer = sum(S.abonos, (a) => this.abonoTransfer(a));
    const efectivo = salesCash + abonosCash;
    const transferencia = salesTransfer + abonosTransfer;
    return {
      salesCash,
      salesTransfer,
      abonosCash,
      abonosTransfer,
      efectivo,
      transferencia,
      ventas: efectivo + transferencia,
      gastos,
      esperado,
    };
  },

  /* Abonos del día en la lista de Caja */
  renderAbonos() {
    const c = document.getElementById("abonosList");
    if (!c) return;
    const list = (this.state.abonos || [])
      .slice()
      .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    if (!list.length) {
      c.innerHTML =
        '<div class="empty-state"><i class="ic ic-coins"></i><p>Sin abonos hoy</p></div>';
      return;
    }
    const metodo = { efectivo: "Efectivo", transferencia: "Transferencia", mixto: "Mixto" };
    c.innerHTML = list
      .map((a) => {
        const cl = (this.state.clients || []).find((x) => x.id === a.clientId);
        const name = (cl && cl.name) || a.clientName || "Cliente";
        return `<div class="sale-item"><div class="sale-info"><div class="sale-id">${Utils.sanitizeInput(name)}</div><div class="sale-details">${Utils.formatDate(a.timestamp)} · ${metodo[a.paymentMethod] || "Efectivo"}${a.user ? " · " + Utils.sanitizeInput(a.user) : ""}</div></div><div class="sale-amount">${Utils.formatCurrency(a.monto)}</div></div>`;
      })
      .join("");
  },

  updateArqueoPreview() {
    const input = document.getElementById("cashCountPhysical");
    const out = document.getElementById("cashDifference");
    const exp = document.getElementById("cashExpectedArqueo");
    if (!input || !out || !exp) return;
    const raw = input.value.trim();
    const expected = this.dayTotals().esperado;
    /* Sin conteo escrito no hay diferencia que mostrar (y menos en rojo) */
    const diff = raw ? Utils.parseFormattedNumber(raw) - expected : 0;
    exp.textContent = Utils.formatCurrency(expected);
    out.textContent = Utils.formatCurrency(diff);
    out.style.color = !raw
      ? ""
      : diff === 0
        ? "var(--success)"
        : diff > 0
          ? "var(--info)"
          : "var(--danger)";
  },

  registerArqueo() {
    const raw = document.getElementById("cashCountPhysical").value.trim();
    if (!raw) {
      Toast.error("Escribe cuánto efectivo contaste en la caja");
      document.getElementById("cashCountPhysical").focus();
      return;
    }
    const physical = Utils.parseFormattedNumber(raw);
    const expected = this.dayTotals().esperado;
    const diff = physical - expected;
    this.state.arqueos.push({
      id: Utils.generateId(),
      timestamp: Utils.now(),
      physical,
      expected,
      difference: diff,
      user: this.currentRole,
    });
    document.getElementById("cashCountPhysical").value = "";
    this.saveState();
    this.render();
    this.updateArqueoPreview();
    this.logActivity("Arqueo registrado"); /* sin montos: la bitácora la pueden leer las empleadas */
    Toast.success(
      diff === 0
        ? "Perfecto"
        : diff > 0
          ? `Sobrante: ${Utils.formatCurrency(diff)}`
          : `Faltante: ${Utils.formatCurrency(Math.abs(diff))}`,
    );
  },

  showResetDayModal() {
    if (this.currentRole !== "admin") {
      Toast.error("Solo admin");
      return;
    }
    document.getElementById("leftoverRawForTomorrow").value = Utils.formatQty(
      this.state.chickens.raw || 0,
    );
    document.getElementById("leftoverCookedForTomorrow").value =
      Utils.formatQty(this.state.chickens.cooked || 0);
    document.getElementById("leftoverFriedForTomorrow").value = Utils.formatQty(
      this.state.chickens.fried || 0,
    );
    document.getElementById("resetPassword").value = "";
    /* Ya eres administrador: el cierre no vuelve a pedir la contraseña */
    document.getElementById("resetPasswordGroup").style.display = "none";
    const open = this.openOrdersList ? this.openOrdersList() : [];
    const w = document.getElementById("resetOpenTables");
    if (w) {
      w.style.display = open.length ? "block" : "none";
      w.textContent = open.length
        ? `Hay ${open.length} mesa(s) abiertas sin cobrar (${open.map((o) => this.orderLabel(o)).join(", ")}). No se borran: siguen abiertas y cuentan como venta cuando se cobren. Sus pollos ya se descontaron hoy; si mañana se cancelan, vuelven al inventario.`
        : "";
    }
    const shifts = this.shiftRows().filter((r) => !r.end);
    const ws = document.getElementById("resetOpenShifts");
    ws.hidden = !shifts.length;
    ws.textContent = shifts.length
      ? `Sin entregar: turno de ${shifts.map((r) => r.name).join(", ")}. Pide que lo entregue antes de cerrar. Si cierras ahora, ese turno sigue abierto, pero ya no se podrá calcular si faltó o sobró dinero.`
      : "";
    const falta = this.transferRows().filter((r) => !r.st);
    const wt = document.getElementById("resetTransfers");
    wt.hidden = !falta.length;
    wt.textContent = falta.length
      ? `${falta.length === 1 ? "Falta 1 transferencia" : `Faltan ${falta.length} transferencias`} por verificar (${Utils.formatCurrency(this.transferSum(falta))}). Puedes cerrar: siguen en Caja, Transferencias, hasta que las marques.`
      : "";
    this.showModal("resetDayModal");
  },

  async resetDay() {
    const lr = Utils.parseQty(
      document.getElementById("leftoverRawForTomorrow").value,
    );
    const lc = Utils.parseQty(
      document.getElementById("leftoverCookedForTomorrow").value,
    );
    if (this.currentRole !== "admin") {
      Toast.error("Solo el administrador puede cerrar el día");
      return;
    }
    const lf = Math.round(
      Utils.parseQty(document.getElementById("leftoverFriedForTomorrow").value),
    );
    if (lr < 0 || lc < 0 || lf < 0) {
      Toast.error("Valores inválidos");
      return;
    }
    this.keepTransfers();
    this.freezeShifts();
    const cut = Utils.now() - 180 * 864e5;
    const oldStock = this.state.stockHistory.filter(
      (e) => (e.timestamp || 0) < cut,
    );
    /* Arqueos: en vivo solo los últimos 30 días; los demás quedan en el archivo del cierre */
    const cutArq = Utils.now() - 30 * 864e5;
    const oldArq = this.state.arqueos.filter((e) => (e.timestamp || 0) < cutArq);
    const archive = {
      date: Utils.localDate(),
      sales: this.state.sales,
      expenses: this.state.expenses,
      abonos: this.state.abonos || [],
      chickens: this.state.chickens,
      usageHistory: this.state.usageHistory,
      mermas: this.state.mermas,
      totalChickensSold: this.state.totalChickensSold,
      soldCooked: this.state.soldCooked || 0,
      soldFried: this.state.soldFried || 0,
      domicilios: this.deliveryTotal(),
      cashFund: this.state.cashFund || 0,
      arqueosDia: this.state.arqueos.filter(
        (e) => (e.timestamp || 0) >= Utils.now() - 864e5,
      ),
      pendingSales: JSON.parse(JSON.stringify(this.state.pendingSales)),
      trimmed: { stockHistory: oldStock, arqueos: oldArq },
      archivedAt: Utils.now(),
    };
    const archives = Storage_get("archives", []);
    archives.push(archive);
    /* En el dispositivo solo se guardan los últimos 60 cierres (en la nube quedan todos):
       sin este límite el almacenamiento del navegador se llena y la app deja de guardar. */
    Storage_set("archives", archives.slice(-60));
    Cloud.pushArchive(archive);
    if (this.forgetHistory) this.forgetHistory(); /* hay un cierre nuevo que leer */
    this.updateDrinkRank();
    this.state.sales = [];
    this.state.abonos = [];
    this.state.expenses = [];
    this.state.mermas = [];
    this.state.stockHistory = this.state.stockHistory.filter(
      (e) => (e.timestamp || 0) >= cut,
    );
    this.state.arqueos = this.state.arqueos.filter(
      (e) => (e.timestamp || 0) >= cutArq,
    );
    this.state.chickens = { raw: lr, cooked: lc, fried: lf };
    this.state.usageHistory = [];
    this.state.totalChickensSold = 0;
    this.state.soldCooked = 0;
    this.state.soldFried = 0;
    this.state.cashFund = 0;
    this.ventasDesgloseOpen = false;
    this.pollosDesgloseOpen = false;
    this.hideModal("resetDayModal");
    document.getElementById("resetPassword").value = "";
    this.saveState();
    this.render();
    this.logActivity("Día cerrado");
    Toast.success("Día cerrado · fondo de caja en $0");
  },

  /* Categorías de gasto: salen de los botones del formulario para no repetirlas */
  expenseCategoryList() {
    return Array.from(
      document.querySelectorAll("#expenseCategories .category-btn"),
    ).map((b) => ({ id: b.dataset.category, label: b.textContent.trim() }));
  },

  renderExpenses() {
    const c = document.getElementById("expensesList");
    if (this.state.expenses.length === 0) {
      c.innerHTML =
        '<div class="empty-state"><i class="ic ic-receipt"></i><p>Sin gastos</p></div>';
      return;
    }
    const admin = this.currentRole === "admin";
    c.innerHTML = this.state.expenses
      .slice()
      .reverse()
      .map(
        (e) =>
          `<div class="sale-item"><div class="sale-info"><div class="sale-id">${Utils.sanitizeInput(String(e.category || "").toUpperCase())}</div><div class="sale-details">${Utils.formatDate(e.timestamp)}${e.detail ? ` - ${Utils.sanitizeInput(e.detail)}` : ""}${e.editedAt ? " · editado" : ""}</div></div><div class="sale-amount">${Utils.formatCurrency(e.amount)}</div>${admin ? `<div class="row-actions"><button class="icon-btn" onclick="app.editExpense('${e.id}')" title="Editar gasto" aria-label="Editar gasto"><i class="ic ic-pencil"></i></button><button class="icon-btn danger" onclick="app.deleteExpense('${e.id}')" title="Eliminar gasto" aria-label="Eliminar gasto"><i class="ic ic-trash-2"></i></button></div>` : ""}</div>`,
      )
      .join("");
  },

  editExpense(id) {
    if (this.currentRole !== "admin") {
      Toast.error("Solo el administrador puede editar gastos");
      return;
    }
    const e = this.state.expenses.find((x) => x.id === id);
    if (!e) return;
    this._editExpenseId = id;
    document.getElementById("expenseEditAmount").value = Utils.formatNumber(e.amount);
    const cats = this.expenseCategoryList();
    if (!cats.some((c) => c.id === e.category))
      cats.push({ id: e.category, label: String(e.category) });
    document.getElementById("expenseEditCategory").innerHTML = cats
      .map(
        (c) =>
          `<option value="${Utils.sanitizeInput(c.id)}">${Utils.sanitizeInput(c.label)}</option>`,
      )
      .join("");
    document.getElementById("expenseEditCategory").value = e.category;
    document.getElementById("expenseEditDetail").value = e.detail || "";
    this.showModal("expenseEditModal");
  },

  saveExpenseEdit() {
    if (this.currentRole !== "admin") return;
    const e = this.state.expenses.find((x) => x.id === this._editExpenseId);
    if (!e) {
      this.hideModal("expenseEditModal");
      return;
    }
    const a = Utils.parseFormattedNumber(
      document.getElementById("expenseEditAmount").value,
    );
    if (!(a > 0)) {
      Toast.error("Escribe un monto mayor que 0");
      return;
    }
    const before = `${Utils.formatCurrency(e.amount)} (${e.category})`;
    e.amount = a;
    e.category = document.getElementById("expenseEditCategory").value;
    e.detail = document.getElementById("expenseEditDetail").value.trim();
    e.editedAt = Utils.now();
    this.hideModal("expenseEditModal");
    this.saveState();
    this.render();
    this.logActivity(
      `Gasto editado: ${before} → ${Utils.formatCurrency(a)} (${e.category})`,
    );
    Toast.success("Gasto actualizado");
  },

  deleteExpense(id) {
    if (this.currentRole !== "admin") {
      Toast.error("Solo el administrador puede eliminar gastos");
      return;
    }
    const e = this.state.expenses.find((x) => x.id === id);
    if (!e) return;
    if (
      !confirm(
        `¿Eliminar el gasto de ${Utils.formatCurrency(e.amount)} (${e.category})? Esto no se puede deshacer.`,
      )
    )
      return;
    this.state.expenses = this.state.expenses.filter((x) => x.id !== id);
    this.saveState();
    this.render();
    this.logActivity(`Gasto eliminado: ${Utils.formatCurrency(e.amount)} (${e.category})`);
    Toast.success("Gasto eliminado");
  },

  /* Arqueos: hoy a la vista y los anteriores plegados por día (la lista no crece sin fin). */
  renderArqueos() {
    const c = document.getElementById("arqueosHistoryList");
    if (!this.state.arqueos || this.state.arqueos.length === 0) {
      c.innerHTML =
        '<div class="empty-state"><i class="ic ic-scale"></i><p>Sin arqueos</p></div>';
      return;
    }
    const day = (ts) => new Date(ts || 0).toLocaleDateString("en-CA");
    const today = day(Utils.now());
    const shift = (a) =>
      `<div class="sale-item">
        <div class="sale-info">
          <div class="sale-id">Turno de ${Utils.sanitizeInput(a.name)}</div>
          <div class="sale-details">${a.start ? Utils.formatDate(a.start) + " – " : ""}${Utils.formatDate(a.timestamp)} · Contado: ${Utils.formatCurrency(a.physical)}${a.expected == null ? "" : ` · Esperado: ${Utils.formatCurrency(a.expected)}`}${a.note ? " · " + Utils.sanitizeInput(a.note) : ""}</div>
        </div>
        ${a.difference == null ? '<span class="pay-tag pending">Incompleto</span>' : this.shiftDiff(a.difference)}
      </div>`;
    const row = (a) =>
      a.name ? shift(a) : `<div class="sale-item">
        <div class="sale-info">
          <div class="sale-id">Arqueo</div>
          <div class="sale-details">${Utils.formatDate(a.timestamp)} · Contado: ${Utils.formatCurrency(a.physical)} · Esperado: ${Utils.formatCurrency(a.expected || 0)}</div>
        </div>
        <div class="sale-amount" style="color:${a.difference === 0 ? "var(--success)" : a.difference > 0 ? "var(--info)" : "var(--danger)"}">${a.difference === 0 ? '<i class="ic ic-circle-check"></i>' : a.difference > 0 ? `+${Utils.formatCurrency(a.difference)}` : Utils.formatCurrency(a.difference)}</div>
      </div>`;
    const list = this.state.arqueos.slice().reverse();
    const hoy = list.filter((a) => day(a.timestamp) === today);
    const antes = list.filter((a) => day(a.timestamp) !== today);
    let html = hoy.length
      ? hoy.map(row).join("")
      : '<div class="empty-state" style="padding:14px"><p>Hoy no hay arqueos</p></div>';
    if (antes.length) {
      const groups = {};
      antes.forEach((a) => (groups[day(a.timestamp)] = (groups[day(a.timestamp)] || []).concat(a)));
      const open = this._arqueosOpen ? " open" : "";
      html += `<details class="fold"${open} ontoggle="app._arqueosOpen = this.open"><summary>Anteriores (${antes.length})</summary>${Object.keys(groups)
        .map(
          (d) =>
            `<div class="fold-day">${Utils.sanitizeInput(new Date(d + "T12:00:00").toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "short" }))}</div>${groups[d].map(row).join("")}`,
        )
        .join("")}</details>`;
    }
    c.innerHTML = html;
  },
});
