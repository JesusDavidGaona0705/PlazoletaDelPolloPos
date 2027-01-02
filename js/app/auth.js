/* Acceso, sesión, navegación y contraseñas. */

Object.assign(POSApp.prototype, {
  loginAs(role) {
    this.pendingRole = role;
    if (role === "employee") {
      this.currentRole = "employee";
      this.finishLogin();
    } else {
      document.getElementById("loginPasswordSection").style.display = "block";
      this.askAdminPassword("");
    }
  },

  /* Deja el campo listo para escribir. Sin contraseña en este equipo se crea una, escrita dos veces. */
  askAdminPassword(err) {
    const el = document.getElementById("loginPassword"),
      er = document.getElementById("loginPasswordError"),
      fresh = !hasAdminPassword();
    el.value = "";
    el.placeholder = !fresh
      ? "Contraseña de admin"
      : this._newPass
        ? "Escríbela otra vez"
        : "Crea una contraseña (mínimo 8)";
    document.getElementById("loginPasswordNote").style.display = fresh ? "block" : "none";
    er.textContent = err;
    er.style.display = err ? "block" : "none";
    if (err) Toast.error(err);
    el.focus();
  },

  confirmLogin() {
    const p = document.getElementById("loginPassword").value,
      first = this._newPass;
    if (hasAdminPassword()) {
      if (!checkAdminPassword(p)) return this.askAdminPassword("Contraseña incorrecta");
    } else {
      this._newPass = "";
      if (p.length < 8) return this.askAdminPassword("Usa 8 o más caracteres");
      if (!first) {
        this._newPass = p;
        return this.askAdminPassword("");
      }
      if (p !== first) return this.askAdminPassword("No coinciden. Escribe la contraseña de nuevo");
      if (!setAdminPassword(p)) return;
    }
    this.currentRole = "admin";
    this.finishLogin();
  },

  cancelLogin() {
    document.getElementById("loginPasswordSection").style.display = "none";
    this.pendingRole = null;
    this._newPass = "";
  },

  setAccountsMode(on) {
    this.accountsOn = !!on;
    /* Ya se sabe si este equipo usa cuentas: se quita el aviso «Comprobando…» */
    const lc = document.getElementById("loginCard");
    if (lc) delete lc.dataset.state;
    const rb = document.querySelectorAll(".login-role-btn"),
      ps = document.getElementById("loginPasswordSection"),
      al = document.getElementById("accountLogin"),
      tg = document.getElementById("accToggle");
    if (!al) return;
    this.renderKnownAccounts();
    if (on) {
      rb.forEach((b) => (b.style.display = "none"));
      ps.style.display = "none";
      al.style.display = "block";
      tg.style.display = "none";
    } else {
      const f = !!this.forceAccountForm;
      rb.forEach((b) => (b.style.display = f ? "none" : ""));
      if (f) ps.style.display = "none";
      al.style.display = f ? "block" : "none";
      tg.style.display = Cloud.available() ? "block" : "none";
      tg.textContent = f ? "← Volver al acceso local" : "Entrar con una cuenta";
    }
  },

  /* Sesión recordada por Firebase: se ofrece, no se usa sola. email = null la oculta. */
  showSessionOffer(email) {
    const box = document.getElementById("accSession"),
      form = document.getElementById("accForm");
    if (!box || !form) return;
    if (email) {
      document.getElementById("accSessionEmail").textContent = email;
      const av = document.getElementById("accSessionAvatar");
      if (av) av.textContent = String(email).charAt(0).toUpperCase() || "?";
      box.style.display = "block";
      form.style.display = "none";
    } else {
      box.style.display = "none";
      form.style.display = "block";
      this.renderKnownAccounts();
    }
  },

  /* Correos que ya entraron en este equipo: tocar uno lo escribe en el formulario. */
  renderKnownAccounts() {
    const box = document.getElementById("accKnown");
    if (!box) return;
    const list =
      typeof Cloud !== "undefined" && Cloud.knownEmails
        ? Cloud.knownEmails()
        : [];
    if (!list.length) {
      box.innerHTML = "";
      return;
    }
    box.innerHTML =
      '<div class="acc-known-label">Cuentas usadas en este equipo</div>' +
      list
        .map(
          (e) =>
            `<div class="acc-chip"><button type="button" class="acc-chip-pick" data-email="${Utils.sanitizeInput(e)}">${Utils.sanitizeInput(e)}</button><button type="button" class="acc-chip-x" data-forget="${Utils.sanitizeInput(e)}" aria-label="Quitar de la lista">×</button></div>`,
        )
        .join("");
    box.onclick = (ev) => {
      const pick = ev.target.closest("[data-email]"),
        x = ev.target.closest("[data-forget]");
      if (x) {
        Cloud.forgetEmail(x.dataset.forget);
        return;
      }
      if (pick) {
        document.getElementById("accEmail").value = pick.dataset.email;
        const p = document.getElementById("accPass");
        p.value = "";
        p.focus();
      }
    };
  },

  toggleAccountLogin() {
    this.forceAccountForm = !this.forceAccountForm;
    this.setAccountsMode(this.accountsOn);
  },

  accountError(m) {
    const e = document.getElementById("accError");
    if (e) {
      e.textContent = m;
      e.style.display = "block";
    }
    Toast.error(m);
  },

  /* Nombre de la persona (el que sale en las facturas); si no tiene, sale su rol */
  setAccountName(n) {
    this.accountName = String(n || "").trim();
    if (this.currentRole) this.renderWho();
  },

  loginFromCloud(role, email, name, uid) {
    const other = this.accountUid && this.accountUid !== uid;
    this.accountEmail = email;
    this.accountUid = uid; /* de quién son las ventas que se hagan desde ahora */
    this.setAccountName(name);
    const hidden = document
      .getElementById("loginScreen")
      .classList.contains("hidden");
    if (hidden && this.currentRole) {
      if (this.currentRole !== role || other) {
        this.currentRole = role;
        this.setupAppForRole();
      }
      return;
    }
    this.currentRole = role;
    this.finishLogin();
  },

  forceLogout() {
    this.currentRole = this.accountUid = null;
    delete document.body.dataset.section;
    document.body.classList.remove("modal-open");
    document.getElementById("loginScreen").classList.remove("hidden");
    document
      .querySelectorAll(".section")
      .forEach((s) => s.classList.remove("active"));
  },

  finishLogin() {
    document.getElementById("loginScreen").classList.add("hidden");
    this.setupAppForRole();
    Toast.success(
      `Bienvenido ${this.currentRole === "admin" ? "Admin" : "Empleado"}`,
    );
  },

  async logout() {
    if (!confirm("¿Cerrar sesión?")) return;
    const n = await Cloud.pendingToLeave();
    if (!n) return this.endSession();
    this.ask(
      {
        title: n === 1 ? "Hay 1 cambio sin subir" : `Hay ${n} cambios sin subir`,
        text: "Conéctate a internet antes de cerrar sesión. Si cierras ahora, quedan guardados en este equipo: vuelve a entrar con esta misma cuenta para que se suban.",
        ok: "Cerrar de todos modos",
        cancel: "Seguir aquí",
      },
      () => this.endSession(),
    );
  },

  endSession() {
    this.currentRole = this.accountUid = null;
    Cloud.onLogout();
    delete document.body.dataset.section;
    document.body.classList.remove("modal-open");
    this.ventasDesgloseOpen = false;
    document.getElementById("loginScreen").classList.remove("hidden");
    document.getElementById("loginPasswordSection").style.display = "none";
    document
      .querySelectorAll(".section")
      .forEach((s) => s.classList.remove("active"));
  },

  setupAppForRole() {
    const rb = document.getElementById("roleBadge");
    rb.textContent = this.currentRole === "admin" ? "Admin" : "Empleado";
    rb.className = `role-badge ${this.currentRole}`;
    document.getElementById("welcomeRole").textContent =
      this.currentRole === "admin" ? "Modo Administrador" : "Modo Empleado";
    const hr = new Date().getHours();
    document.getElementById("welcomeGreet").textContent =
      hr < 12 ? "¡Buen día!" : hr < 19 ? "¡Buenas tardes!" : "¡Buenas noches!";
    this.renderWho();
    /* Lo que dibujó un administrador en esta misma página no le queda a la empleada */
    if (this.currentRole !== "admin")
      [
        "cashExpected", "cashFund", "cashExpectedArqueo", "cashDifference", "ventasEfectivo",
        "ventasTransferencia", "ventasMetodoLista", "shiftsList",
        "transfersSummary", "transfersList", "transfersOldList", "resetTransfers", "expensesList", "abonosList",
        "pendingSalesList", "arqueosHistoryList", "repVentasHoy", "repGastos", "repUtilidad",
        "salesByHourChart", "activityLogList",
      ].forEach((id) => (document.getElementById(id).textContent = ""));
    document
      .querySelectorAll(".admin-only")
      .forEach(
        (el) => (el.style.display = this.currentRole === "admin" ? "" : "none"),
      );
    document
      .querySelector(".quick-actions")
      .classList.toggle("is-admin", this.currentRole === "admin");
    document.getElementById("adminChickenActions").style.display =
      this.currentRole === "admin" ? "grid" : "none";
    document.getElementById("goalCard").style.display =
      this.currentRole === "admin" ? "" : "none";
    if (this.currentRole === "admin" && this.ensureData(true)) this.saveState();
    this.buildNavigation();
    this.showSection("home");
    setTimeout(() => setupMoneyInputs(), 100);
  },

  buildNavigation() {
    const n = document.getElementById("navItems");
    const item = (section, icon, label, extra = "", cls = "") =>
      `<button class="nav-item${section === "home" ? " active" : ""}${cls}" data-section="${section}"><span class="pill"><i class="${icon}"></i></span><span>${label}</span>${extra}</button>`;
    const badge =
      '<span class="nav-badge" id="pendingBadge" style="display:none">0</span>';
    const items =
      this.currentRole === "employee"
        ? item("home", "ic ic-house", "Inicio") +
          item("sell", "ic ic-shopping-cart", "Vender")
        : item("home", "ic ic-house", "Inicio") +
          item("sell", "ic ic-shopping-cart", "Vender") +
          item("cash", "ic ic-wallet", "Caja", badge) +
          item("products", "ic ic-utensils", "Productos") +
          item("reports", "ic ic-chart-column", "Reportes") +
          item("clients", "ic ic-users", "Clientes", "", " nav-desktop-only") +
          item("forecast", "ic ic-trending-up", "Pronóstico", "", " nav-desktop-only");
    n.innerHTML = '<span class="nav-indicator" id="navIndicator"></span>' + items;
    n.querySelectorAll(".nav-item").forEach((i) =>
      i.addEventListener("click", () => this.showSection(i.dataset.section)),
    );
    if (!this._navResizeBound) {
      this._navResizeBound = true;
      window.addEventListener("resize", () => this.moveNavIndicator(false));
      if (document.fonts && document.fonts.ready)
        document.fonts.ready.then(() => this.moveNavIndicator(false));
    }
    this.moveNavIndicator(false);
  },

  /* El resaltado del menú se desliza hasta la sección activa. */
  moveNavIndicator(animate = true) {
    const ind = document.getElementById("navIndicator");
    const a = document.querySelector("#navItems .nav-item.active");
    if (!ind) return;
    /* Clientes y Pronóstico (en celular) y otras pantallas no están en la barra: sin botón activo no hay dónde
       poner el resaltado, así que se oculta en vez de quedar pegado al borde izquierdo */
    const off = !a || !a.offsetWidth;
    ind.classList.toggle("is-off", off);
    if (off) return;
    if (!animate) ind.style.transition = "none";
    if (window.innerWidth >= 1024)
      ind.style.transform = `translateY(${a.offsetTop}px)`;
    else
      ind.style.transform = `translateX(${a.offsetLeft + a.offsetWidth / 2 - ind.offsetWidth / 2}px)`;
    if (!animate) {
      void ind.offsetWidth;
      ind.style.transition = "";
    }
  },

  showSection(name) {
    if (
      this.currentRole !== "admin" &&
      (name === "cash" ||
        name === "products" ||
        name === "reports" ||
        name === "clients" ||
        name === "forecast")
    ) {
      Toast.error("Solo admin");
      return;
    }
    document
      .querySelectorAll(".nav-item")
      .forEach((i) => i.classList.toggle("active", i.dataset.section === name));
    document
      .querySelectorAll(".section")
      .forEach((s) => s.classList.remove("active"));
    const map = {
      home: "homeSection",
      sell: "sellSection",
      products: "productsSection",
      cash: "cashSection",
      reports: "reportsSection",
      clients: "clientsSection",
      forecast: "forecastSection",
    };
    const id = map[name];
    if (id) {
      document.getElementById(id).classList.add("active");
      this.state.currentSection = name;
      document.body.dataset.section = name;
      const titles = {
        home: "Inicio",
        sell: "Vender",
        cash: "Caja",
        products: "Productos",
        reports: "Reportes",
        clients: "Clientes",
        forecast: "Pronóstico",
      };
      const pt = document.getElementById("pageTitle");
      if (pt) pt.textContent = titles[name] || "";
    }
    if (this._pages) this._pages.inventory = this._pages.clients = null;
    this.moveNavIndicator(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
    this.render();
    setTimeout(() => setupMoneyInputs(), 50);
  },

  requestPasswordForCashFund() {
    if (this.currentRole !== "admin") {
      Toast.error("Solo admin");
      return;
    }
    /* Ya entraste como administrador: no hace falta volver a escribir la contraseña */
    this.showModal("cashFundModal");
    document.getElementById("cashFundInput").value = Utils.formatNumber(
      this.state.cashFund || 0,
    );
  },

  /* ---------- salir de la app: aviso al cerrar y botón «atrás» del celular ---------- */
  isStandalone() {
    try {
      return (
        (window.matchMedia && matchMedia("(display-mode: standalone)").matches) ||
        window.navigator.standalone === true
      );
    } catch (e) {
      return false;
    }
  },

  /* Hay algo que se perdería al cerrar: pedido sin cobrar, mesa en edición o una ventana abierta */
  hasWorkInProgress() {
    if (!this.currentRole) return false;
    return !!(
      (this.state.cart && this.state.cart.length) ||
      this.tableTarget ||
      this.checkoutSource ||
      document.querySelector(".modal-overlay.active")
    );
  },

  /* Las recargas que hace la propia app (cerrar sesión, reintentar) no deben mostrar el aviso */
  allowUnload() {
    this._allowUnload = true;
    setTimeout(() => (this._allowUnload = false), 5000);
  },

  reloadPage() {
    this.allowUnload();
    location.reload();
  },

  armBackGuard() {
    try {
      history.pushState({ pos: 1 }, "", location.href);
    } catch (e) {}
  },

  setupExitGuards() {
    if (this._exitGuards) return;
    this._exitGuards = true;
    /* Aviso estándar del navegador al cerrar o recargar con trabajo sin terminar */
    window.addEventListener("beforeunload", (e) => {
      if (this._allowUnload || !this.hasWorkInProgress()) return;
      e.preventDefault();
      e.returnValue = "";
      return "";
    });
    /* «Atrás» en celular o app instalada: una marca en el historial hace que el botón no cierre
       la app de golpe. La navegación entre secciones no usa el historial, así que no se toca. */
    const coarse = !!(window.matchMedia && matchMedia("(pointer: coarse)").matches);
    if (!(this.isStandalone() || coarse) || !window.history || !history.pushState) return;
    this.armBackGuard();
    window.addEventListener("popstate", () => {
      if (this._leaving) return;
      this.armBackGuard();
      this.onBackPressed();
    });
  },

  onBackPressed() {
    /* Primero se cierra la ventana de más arriba */
    const m = this.topModal();
    if (m) {
      this.dismissModal(m.id);
      return;
    }
    this.askExit();
  },

  askExit() {
    const note = document.getElementById("exitNote");
    if (note)
      note.textContent =
        this.state.cart && this.state.cart.length
          ? "Tienes un pedido sin cobrar. Si sales, queda guardado en este dispositivo."
          : "Tu sesión sigue abierta: podrás volver a entrar cuando quieras.";
    this.showModal("exitModal");
  },

  confirmExit() {
    this.hideModal("exitModal");
    this._leaving = true;
    this._allowUnload = true;
    /* Se quita la marca del historial: la siguiente pulsación de «atrás» sale de verdad */
    try {
      history.go(-1);
    } catch (e) {}
    try {
      window.close();
    } catch (e) {}
    Toast.info("Pulsa «atrás» otra vez para cerrar la app");
    const rearm = () => {
      document.removeEventListener("pointerdown", rearm, true);
      if (!this._leaving) return;
      this._leaving = false;
      this._allowUnload = false;
      this.armBackGuard();
    };
    document.addEventListener("pointerdown", rearm, true);
  },
});
