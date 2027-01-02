/* Núcleo de la aplicación: estado, guardado, renderizado general y eventos.
   Las demás áreas se añaden a POSApp.prototype desde los archivos de js/app/. */

const LIST_PAGE = 50; /* registros que se dibujan de una vez en las listas largas */

class POSApp {
  /* Estado de un equipo sin datos: al empezar y al cerrar sesión */
  emptyState() {
    return {
      cart: [],
      chickens: { raw: 0, cooked: 0, fried: 0 },
      cashFund: 0,
      sales: [],
      expenses: [],
      products: [],
      pendingSales: [],
      abonos: [],
      usageHistory: [],
      mermas: [],
      stockHistory: [],
      arqueos: [],
      clients: [],
      activityLog: [],
      currentSection: "home",
      selectedPaymentMethod: "efectivo",
      selectedOrderStatus: "pagado",
      selectedExpenseCategory: null,
      selectedUsageType: null,
      selectedMermaType: null,
      selectedSellCategory: "all",
      selectedManageCategory: "all",
      tempVariants: [],
      tempImageData: null,
      editSaleTempItems: [],
      editSaleIsPending: false,
      totalChickensSold: 0,
      invoiceSeq: 0,
      dailyGoal: 30,
      categories: [],
      settings: [],
      openOrders: [],
      orderItems: [],
      turnos: [],
      migrations: {},
      selectedUsageSource: "cooked",
      discountType: "none",
      discountValue: 0,
      mixtoEfectivo: 0,
      mixtoTransferencia: 0,
    };
  }

  constructor() {
    this.state = this.emptyState();
    this.currentRole = null;
    this.ventasDesgloseOpen = false;
    this.currentSaleDetail = null;
    this.init();
  }

  async init() {
    this.loadState();
    if (!this.state.products || this.state.products.length === 0) {
      this.state.products = this.getDefaultProducts();
      this.saveState();
    }
    if (!this.state.clients) this.state.clients = [];
    if (!this.state.mermas) this.state.mermas = [];
    if (!this.state.stockHistory) this.state.stockHistory = [];
    if (!this.state.arqueos) this.state.arqueos = [];
    if (!this.state.activityLog) this.state.activityLog = [];
    if (!this.state.dailyGoal) this.state.dailyGoal = 30;
    if (!this.state.categories) this.state.categories = [];
    if (!this.state.settings) this.state.settings = [];
    if (!Array.isArray(this.state.openOrders)) this.state.openOrders = [];
    if (!Array.isArray(this.state.orderItems)) this.state.orderItems = [];
    if (!Array.isArray(this.state.abonos)) this.state.abonos = [];
    if (!Array.isArray(this.state.turnos)) this.state.turnos = [];
    if (!this.state.migrations) this.state.migrations = {};
    this.ensureData(false);
    this.loadTheme();
    this.watchSideColumn();
    document.getElementById("loginScreen").classList.remove("hidden");
    document.getElementById("loadingScreen").classList.add("hidden");
    this.logActivity("Sistema iniciado");
    setInterval(() => this.autoBackup(), 5 * 60 * 1000);
    setInterval(() => Cloud.tick(), 30000);
    this.setAccountsMode(Cloud.accountsFlag());
    PWA.register();
    Cloud.start(this);
  }

  loadState() {
    const s = Storage_get("pos_state");
    if (s) {
      this.state = { ...this.state, ...s };
      if (!this.state.products) this.state.products = [];
      Object.assign(this.state, {
        currentSection: "home",
        selectedPaymentMethod: "efectivo",
        selectedOrderStatus: "pagado",
        selectedExpenseCategory: null,
        selectedUsageType: null,
        selectedMermaType: null,
        selectedUsageSource: "cooked",
        selectedSellCategory: "all",
        selectedManageCategory: "all",
        tempVariants: [],
        tempImageData: null,
        editSaleTempItems: [],
        editSaleIsPending: false,
        discountType: "none",
        discountValue: 0,
        mixtoEfectivo: 0,
        mixtoTransferencia: 0,
      });
    }
  }

  persistLocal() {
    /* Durante el cobro de una mesa el carrito tiene los productos de la mesa: se guarda el
       carrito real para que, si la app se cierra ahí, no se vuelvan a cobrar ni a descontar. */
    const h = this.checkoutSource && this._held;
    Storage_set(
      "pos_state",
      h
        ? {
            ...this.state,
            cart: h.cart || [],
            discountType: h.discountType || "none",
            discountValue: h.discountValue || 0,
          }
        : this.state,
    );
  }

  saveState() {
    this.persistLocal();
    Cloud.schedulePush();
  }

  logActivity(msg) {
    if (!this.state.activityLog) this.state.activityLog = [];
    this.state.activityLog.unshift({
      time: Utils.now(),
      user: this.currentRole || "sistema",
      msg,
    });
    if (this.state.activityLog.length > 200)
      this.state.activityLog = this.state.activityLog.slice(0, 200);
    Cloud.touch(); /* no siempre le sigue un saveState(): sube en la próxima revisión */
  }

  showModal(id) {
    const el = document.getElementById(id);
    /* La ventana que se abre queda por encima de las que ya estaban abiertas */
    this._zTop = Math.max(1000, this._zTop || 1000) + 1;
    el.style.zIndex = this._zTop;
    el.classList.add("active");
    document.body.classList.add("modal-open");
    setTimeout(() => setupMoneyInputs(), 50);
  }

  hideModal(id) {
    const el = document.getElementById(id);
    el.classList.remove("active");
    setTimeout(() => {
      if (!el.classList.contains("active")) el.style.zIndex = "";
    }, 450);
    /* Si se cierra el cobro de una mesa sin cobrar, vuelve el carrito que se estaba armando */
    if (id === "checkoutModal" && this.checkoutSource) this.restoreHeldCart();
    /* El domicilio es de una sola venta: al cobrar o cancelar se limpia */
    if (id === "checkoutModal") this.resetDelivery();
    if (!document.querySelector(".modal-overlay.active")) {
      document.body.classList.remove("modal-open");
      this._zTop = 1000;
    }
  }

  /* La ventana abierta que está encima de todas (o null) */
  topModal() {
    return (
      Array.from(document.querySelectorAll(".modal-overlay.active")).sort(
        (a, b) => (+b.style.zIndex || 0) - (+a.style.zIndex || 0),
      )[0] || null
    );
  }

  /* Cerrar porque la persona quiso (X, Cancelar, Escape, fondo o «atrás»). La edición de una factura
     con cambios sin guardar pregunta antes; hideModal() cierra siempre, sin preguntar. */
  dismissModal(id) {
    if (id === "switchModal" && this._switching) return; /* hasta que entre o falle */
    if (id === "restoreModal" && this._restoring) return;
    if (id === "editSaleModal" && this.editSaleDirty()) {
      this.ask(
        {
          title: "¿Descartar los cambios?",
          text: "Cambiaste esta factura y todavía no la has guardado.",
          ok: "Descartar",
          cancel: "Seguir editando",
        },
        () => this.hideModal("editSaleModal"),
      );
      return;
    }
    this.hideModal(id);
  }

  /* Pregunta corta por encima de lo que esté abierto. Sin `cancel` es solo un aviso. `safe`: no borra nada (sin rojo). */
  ask({ title, text, ok, cancel, safe }, onOk) {
    document.getElementById("askTitle").textContent = title;
    document.getElementById("askText").textContent = text;
    const no = document.getElementById("askCancel");
    no.hidden = !cancel;
    no.textContent = cancel || "";
    const yes = document.getElementById("askOk");
    yes.textContent = ok;
    yes.className = "btn " + (cancel && !safe ? "btn-danger" : "btn-primary");
    yes.onclick = () => {
      yes.onclick = null; /* doble toque: una sola vez */
      this.hideModal("askModal");
      if (onOk) onOk();
    };
    this.showModal("askModal");
    (cancel ? no : yes).focus({ preventScroll: true });
  }

  loadTheme() {
    const t = Storage_get("theme", "light");
    document.documentElement.setAttribute("data-theme", t);
    const i = document.querySelector("#themeToggle i");
    if (i) i.className = t === "light" ? "ic ic-moon" : "ic ic-sun";
  }

  toggleTheme() {
    const h = document.documentElement,
      t = h.getAttribute("data-theme"),
      n = t === "light" ? "dark" : "light";
    h.setAttribute("data-theme", n);
    const i = document.querySelector("#themeToggle i");
    if (i) i.className = n === "light" ? "ic ic-moon" : "ic ic-sun";
    Storage_set("theme", n);
  }

  autoBackup() {
    const backup = {
      state: {
        ...this.state,
        activityLog: [],
        tempImageData: null,
        products: this.state.products.map((p) => ({ ...p, image: null })),
      },
      timestamp: Utils.now(),
    };
    Storage_set("pos_backup_auto", backup);
    const bi = document.getElementById("backupIndicator");
    bi.classList.add("show");
    setTimeout(() => bi.classList.remove("show"), 2000);
  }

  /* Dibuja lo común (encabezado, contadores, carrito) y solo la sección que se ve; las demás se
     dibujan al entrar (showSection también pasa por aquí). */
  render() {
    if (this.ensureData(false)) this.saveState();
    const on = (s) => this.state.currentSection === s;
    const admin = this.currentRole === "admin";
    this.renderDashboard();
    if (this.renderForecast) this.renderForecast();
    clearTimeout(this._drinkT);
    if (!this._drinkTried) this._drinkT = setTimeout(() => this.ensureDrinkRank(), 1200);
    if (on("home")) this.renderRecentSales();
    if (on("sell")) {
      this.renderSellSections();
      this.renderTables();
      if (admin) this.renderOrderClients();
    }
    this.renderCart();
    if (
      document.getElementById("tableDetailModal")?.classList.contains("active")
    )
      this.renderTableDetail();
    if (admin && on("products")) {
      this.renderCategoryTabs();
      this.renderProductsManage();
      this.renderInventory();
      this.renderUsageHistory();
      this.renderMermas();
      this.renderStockHistory();
    }
    if (admin && on("cash")) {
      this.renderExpenses();
      this.renderPendingSales();
      this.renderAbonos();
      this.updateArqueoPreview();
      this.renderShifts();
      this.renderTransfers();
    }
    if (admin && on("reports")) {
      this.renderArqueos();
      this.renderActivityLog();
      this.renderReports();
    }
    if (admin && on("clients")) this.renderClients();
    this.remindBackup();
    this.showWaiting();
  }

  /* ---------- listas largas: de a 50 con «Ver más» ----------
     Solo limita lo que se dibuja; totales, búsqueda, CSV e impresión usan todos los registros.
     `q` es lo buscado: al cambiar se vuelve a empezar. Un cambio de otra caja no contrae la lista. */
  listPage(key, q, list) {
    const P = this._pages || (this._pages = {});
    if (!P[key] || P[key].q !== q) P[key] = { q, n: LIST_PAGE };
    return list.slice(0, P[key].n);
  }

  moreButton(key, total) {
    const n = this._pages[key].n;
    return n < total
      ? `<button type="button" class="btn btn-outline btn-block list-more" onclick="app.showMore('${key}')">Ver más (${Utils.formatNumber(n)} de ${Utils.formatNumber(total)})</button>`
      : "";
  }

  showMore(key) {
    const from = this._pages[key].n;
    this._pages[key].n += LIST_PAGE;
    const [render, box] = {
      sales: ["renderAllSales", "allSalesList"],
      inventory: ["renderInventory", "inventoryGrid"],
      clients: ["renderClients", "clientsList"],
      transfers: ["renderTransfers", "transfersList"],
      transfersOld: ["renderTransfers", "transfersOldList"],
    }[key];
    const el = document.getElementById(box);
    const y = el.scrollTop;
    this[render]();
    el.scrollTop = y;
    /* El botón tocado ya no existe: el foco sigue en el primer registro nuevo */
    const next = el.children[from] && el.children[from].querySelector("button");
    if (next) next.focus({ preventScroll: true });
  }

  /* Equipo sin datos que espera los primeros de la nube: bloques grises en vez de «vacío» o ceros.
     Cloud vuelve a llamar a render() cuando llegan, se confirma que no hay, falla o pasa el límite. */
  showWaiting() {
    const wait = Cloud.waitingFirst();
    document.body.classList.toggle("is-waiting", wait);
    document.querySelector("main").setAttribute("aria-busy", wait);
    if (!wait) return;
    const bones = (n, cls) => `<div class="bone ${cls || ""}"></div>`.repeat(n);
    const row = bones(6);
    const fill = {
      home: { recentSalesList: row },
      sell: { sellSections: `<div class="products-grid">${bones(12, "bone-card")}</div>` },
      products: { productsManageList: row, inventoryGrid: row },
      cash: { expensesList: row, pendingSalesList: row, abonosList: row },
      reports: { activityLogList: row },
      clients: { clientsList: row },
    }[this.state.currentSection];
    for (const id in fill) {
      const el = document.getElementById(id);
      el._sig = null; /* renderInventory() compara con lo último que dibujó */
      el.innerHTML = fill[id];
    }
    if (this.state.currentSection === "sell") document.getElementById("sellCatNav").innerHTML = "";
  }

  setupEventListeners() {
    document
      .getElementById("themeToggle")
      .addEventListener("click", () => this.toggleTheme());
    this.setupExitGuards();
    this.setupClientCombo();
    /* Atajo: "/" lleva al buscador de productos (solo en Vender, sin escribir en otro campo) */
    document.addEventListener("keydown", (e) => {
      const tag = (document.activeElement && document.activeElement.tagName) || "";
      if (e.key !== "/" || /INPUT|TEXTAREA|SELECT/.test(tag)) return;
      if (document.body.dataset.section !== "sell") return;
      if (document.querySelector(".modal-overlay.active")) return;
      const s = document.getElementById("sellSearch");
      if (s) {
        e.preventDefault();
        s.focus();
      }
    });
    document.querySelectorAll("#paymentMethods .payment-method").forEach((m) =>
      m.addEventListener("click", () => {
        document
          .querySelectorAll("#paymentMethods .payment-method")
          .forEach((x) => x.classList.remove("active"));
        m.classList.add("active");
        this.state.selectedPaymentMethod = m.dataset.method;
        document.getElementById("cashReceivedGroup").style.display =
          m.dataset.method === "efectivo" ? "block" : "none";
        document.getElementById("mixtoPaymentSection").style.display =
          m.dataset.method === "mixto" ? "block" : "none";
        this.updateChangeDisplay();
      }),
    );
    document.querySelectorAll("#statusMethods .payment-method").forEach((m) =>
      m.addEventListener("click", () => {
        document
          .querySelectorAll("#statusMethods .payment-method")
          .forEach((x) => x.classList.remove("active"));
        m.classList.add("active");
        this.state.selectedOrderStatus = m.dataset.status;
        this.updateCheckoutRules();
      }),
    );
    document.querySelectorAll("#expenseCategories .category-btn").forEach((b) =>
      b.addEventListener("click", () => {
        document
          .querySelectorAll("#expenseCategories .category-btn")
          .forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        this.state.selectedExpenseCategory = b.dataset.category;
      }),
    );
    document.querySelectorAll(".usage-type-btn").forEach((b) =>
      b.addEventListener("click", () => {
        document
          .querySelectorAll(".usage-type-btn")
          .forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        this.state.selectedUsageType = b.dataset.type;
        this.syncUsageDeduct(b.dataset.type);
      }),
    );
    document.querySelectorAll(".merma-type-btn").forEach((b) =>
      b.addEventListener("click", () => {
        document
          .querySelectorAll(".merma-type-btn")
          .forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        this.state.selectedMermaType = b.dataset.type;
      }),
    );
    /* Buscadores: se espera a que se deje de escribir; al buscar se lee el texto que haya en ese momento */
    const searches = {
      sellSearch: (v) => this.setSellQuery(v),
      inventorySearch: () => this.renderInventory(),
      clientSearch: () => this.renderClients(),
      allSalesSearch: () => this.renderAllSales(),
    };
    Object.keys(searches).forEach((id) => {
      const inp = document.getElementById(id);
      inp.addEventListener(
        "input",
        Utils.debounce(() => {
          searches[id](inp.value);
          this.showWaiting();
        }),
      );
    });
    document.querySelectorAll(".modal-overlay").forEach((o) =>
      o.addEventListener("click", (e) => {
        if (e.target === o) this.dismissModal(o.id);
      }),
    );
    document
      .getElementById("resetPassword")
      .addEventListener("keypress", (e) => {
        if (e.key === "Enter") this.resetDay();
      });
    document
      .getElementById("loginPassword")
      .addEventListener("keypress", (e) => {
        if (e.key === "Enter") this.confirmLogin();
      });
    document.querySelectorAll("#productsSubTabs .category-tab").forEach((t) =>
      t.addEventListener("click", () => {
        document
          .querySelectorAll("#productsSubTabs .category-tab")
          .forEach((x) => x.classList.remove("active"));
        t.classList.add("active");
        const s = t.dataset.sub;
        document.getElementById("productsManageView").style.display =
          s === "manage" ? "block" : "none";
        document.getElementById("productsInventoryView").style.display =
          s === "inventory" ? "block" : "none";
        document.getElementById("productsMermasView").style.display =
          s === "mermas" ? "block" : "none";
        document.getElementById("productsUsageView").style.display =
          s === "usage" ? "block" : "none";
      }),
    );
    ["chickensRaw", "chickensCooked", "chickensFried"].forEach((id) => {
      document
        .getElementById(id)
        .addEventListener("input", () => this.updateChickenTotalPreview());
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "F2" && this.state.currentSection === "sell") {
        e.preventDefault();
        /* Con una ventana abierta no se abre el cobro encima */
        if (!this.topModal()) this.showCheckout();
      }
      /* Escape cierra solo la ventana de encima (dejarlo oprimido no cierra las demás) */
      if (e.key === "Escape" && !e.repeat) {
        const m = this.topModal();
        if (m) this.dismissModal(m.id);
      }
    });
  }
}
