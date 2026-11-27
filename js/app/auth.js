/* Acceso, sesión, navegación y contraseñas. */

Object.assign(POSApp.prototype, {
  loginAs(role) {
    this.pendingRole = role;
    if (role === "employee") {
      this.currentRole = "employee";
      this.finishLogin();
    } else {
      document.getElementById("loginPasswordSection").style.display = "block";
      document.getElementById("loginPassword").value = "";
      document.getElementById("loginPasswordError").style.display = "none";
      document.getElementById("loginPassword").focus();
    }
  },

  confirmLogin() {
    const p = document.getElementById("loginPassword").value;
    if (checkAdminPassword(p)) {
      this.currentRole = "admin";
      this.finishLogin();
    } else {
      document.getElementById("loginPasswordError").style.display = "block";
      Toast.error("Contraseña incorrecta");
    }
  },

  cancelLogin() {
    document.getElementById("loginPasswordSection").style.display = "none";
    this.pendingRole = null;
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
  },

  loginFromCloud(role, email, name) {
    this.accountEmail = email;
    this.setAccountName(name);
    const hidden = document
      .getElementById("loginScreen")
      .classList.contains("hidden");
    if (hidden && this.currentRole) {
      if (this.currentRole !== role) {
        this.currentRole = role;
        this.setupAppForRole();
      }
      return;
    }
    this.currentRole = role;
    this.finishLogin();
  },

  forceLogout() {
    this.currentRole = null;
    delete document.body.dataset.section;
    document.body.classList.remove("modal-open");
    document.getElementById("loginScreen").classList.remove("hidden");
    document
      .querySelectorAll(".section")
      .forEach((s) => s.classList.remove("active"));
  },

  finishLogin() {
    document.getElementById("loginScreen").classList.add("hidden");
    document.getElementById("loadingScreen").classList.remove("hidden");
    setTimeout(() => {
      document.getElementById("loadingScreen").classList.add("hidden");
      this.setupAppForRole();
      Toast.success(
        `Bienvenido ${this.currentRole === "admin" ? "Admin" : "Empleado"}`,
      );
    }, 400);
  },

  logout() {
    if (!confirm("¿Cerrar sesión?")) return;
    this.currentRole = null;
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
    const who = this.currentRole === "admin" ? "Administrador" : "Empleado";
    document.getElementById("navWho").textContent = who;
    document.getElementById("navAvatar").textContent = who.charAt(0);
    document
      .querySelectorAll(".admin-only")
      .forEach(
        (el) => (el.style.display = this.currentRole === "admin" ? "" : "none"),
      );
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
        ? item("home", "fas fa-home", "Inicio") +
          item("sell", "fas fa-shopping-cart", "Vender")
        : item("home", "fas fa-home", "Inicio") +
          item("sell", "fas fa-shopping-cart", "Vender") +
          item("cash", "fas fa-cash-register", "Caja", badge) +
          item("products", "fas fa-utensils", "Productos") +
          item("reports", "fas fa-chart-bar", "Reportes") +
          item("clients", "fas fa-users", "Clientes", "", " nav-desktop-only");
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
    if (!ind || !a) return;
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
        name === "clients")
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
      };
      const pt = document.getElementById("pageTitle");
      if (pt) pt.textContent = titles[name] || "";
    }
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

  async verifyPassword() {
    const p = document.getElementById("adminPassword").value;
    if (await Cloud.checkPassword(p)) {
      this.hideModal("passwordModal");
      document.getElementById("passwordError").style.display = "none";
      if (this.state.passwordCallback) {
        this.state.passwordCallback();
        this.state.passwordCallback = null;
      }
    } else {
      document.getElementById("passwordError").style.display = "block";
      Toast.error("Incorrecta");
    }
  },
});
