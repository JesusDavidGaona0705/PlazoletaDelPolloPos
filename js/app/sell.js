/* Pantalla de venta: catálogo, carrito y cobro. */

Object.assign(POSApp.prototype, {
  renderProductCard(p) {
    const info = this.getChickenInfo(p);
    let stockText = `${Utils.formatNumber(p.stock)} und`;
    let lowStock = false;
    let noStock = false;
    let stockAlert = "";
    if (info) {
      const avail = this.sourceAvail(info.source);
      const need = this.sourceNeed(info.source, info.units);
      if (info.source === "fried") {
        const n = Math.floor((avail + 1e-9) / need);
        stockText = `${n} ${n === 1 ? "disponible" : "disponibles"}`;
      } else {
        stockText = `${Utils.formatChickens(avail)} ${SOURCE_LABEL[info.source]}`;
      }
      noStock = avail + 1e-9 < need;
    } else if (p.stock <= 3) {
      lowStock = true;
      if (p.stock > 0) stockText = `Quedan ${Utils.formatNumber(p.stock)}`;
      else stockText = "Agotado";
    }
    const classes = [
      "product-card",
      lowStock ? "low-stock" : "",
      noStock ? "out-of-stock" : "",
      p.favorite ? "favorite" : "",
    ].join(" ");
    const src = Utils.imgSrc(p.image);
    const picture = src
      ? `<img src="${src}" class="product-image" alt="" loading="lazy" decoding="async">`
      : `<div class="product-image-placeholder">${Utils.iconHTML(this.emojiOf(p))}</div>`;
    const nv = p.hasVariants && p.variants ? p.variants.length : 0;
    return `
      <div class="${classes}" data-pid="${Utils.sanitizeInput(p.id)}" role="button" tabindex="0"
        aria-label="${Utils.sanitizeInput(p.name)}, ${Utils.formatCurrency(p.price)}"
        onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click()}"
        onclick="app.handleProductClick(this.dataset.pid)">
        ${stockAlert}
        <span class="in-cart-qty"></span>
        ${nv ? `<div class="product-variants-badge" title="${nv} opciones"><i class="ic ic-list"></i>${nv}</div>` : ""}
        ${picture}
        <div class="product-name">${Utils.sanitizeInput(p.name)}</div>
        <div class="product-price">${Utils.formatCurrency(p.price)}</div>
        <div class="product-stock">${stockText}</div>
      </div>`;
  },

  /* Una sección por cada categoría que tenga productos activos. */
  renderSellSections() {
    const box = document.getElementById("sellSections");
    if (!box) return;
    const q = (this._sellQuery || "").trim().toLowerCase();
    const sections = this.getCategories()
      .map((c) => ({
        c,
        items: this.getProductsByCategory(c.id).filter(
          (p) => !q || String(p.name).toLowerCase().includes(q),
        ),
      }))
      .filter((s) => s.items.length > 0);
    const nav = document.getElementById("sellCatNav");
    if (sections.length === 0) {
      if (nav) nav.style.display = "none";
      box.innerHTML = q
        ? `<div class="no-results" style="display:block"><i class="ic ic-search"></i>Ningún producto coincide con «${Utils.sanitizeInput(q)}»</div>`
        : '<div class="empty-state"><i class="ic ic-package-open"></i><p>Sin productos</p></div>';
      return;
    }
    if (nav) {
      nav.style.display = sections.length > 1 ? "" : "none";
      nav.innerHTML = sections
        .map(
          ({ c, items }) =>
            `<button type="button" class="sell-cat-chip" data-cat="${Utils.sanitizeInput(c.id)}"
              onclick="app.jumpToCategory(this.dataset.cat)">${Utils.sanitizeInput(c.name)} <b class="num">${items.length}</b></button>`,
        )
        .join("");
    }
    box.innerHTML = sections
      .map(({ c, items }) => {
        const kind = this.categoryKind(c.id);
        let count = `${items.length} productos`;
        if (kind === "asado")
          count = `<span class="num">${Utils.formatChickens(this.state.chickens.cooked)}</span> asados disponibles`;
        if (kind === "broaster")
          count = `<span class="num">${Utils.formatChickens(this.state.chickens.raw)}</span> crudos · <span class="num">${Utils.formatNumber(this.state.chickens.fried || 0)}</span> piezas fritas`;
        return `
        <div class="product-section" data-category="${Utils.sanitizeInput(c.id)}" style="--cat:${this.categoryColor(c)}">
          <div class="product-section-header${kind === "broaster" ? " has-action" : ""}">
            <span class="section-emoji">${Utils.iconHTML(c.emoji)}</span>
            <span class="section-title">${Utils.sanitizeInput(c.name)}</span>
            <span class="section-count">${count}</span>
            ${kind === "broaster" ? '<button type="button" class="btn btn-outline btn-sm fry-btn" onclick="app.openFryModal()"><i class="ic ic-flame"></i> Freír</button>' : ""}
          </div>
          ${this.renderProductGroups(items)}
        </div>`;
      })
      .join("");
  },

  /* Texto sin tildes ni mayúsculas, para comparar y buscar */
  normText(s) {
    return String(s == null ? "" : s)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  },

  /* Productos de una categoría: primero los que no tienen subgrupo (sin título) y después cada
     subgrupo con su título. Dentro de cada uno se mantiene el orden: favoritos y luego A-Z. */
  renderProductGroups(items) {
    const plain = [];
    const groups = new Map();
    items.forEach((p) => {
      const sub = String(p.subgroup || "").trim();
      if (!sub) {
        plain.push(p);
        return;
      }
      const k = this.normText(sub);
      if (!groups.has(k)) groups.set(k, { name: sub, items: [], spell: {} });
      const g = groups.get(k);
      g.items.push(p);
      g.spell[sub] = (g.spell[sub] || 0) + 1;
    });
    /* Si el mismo subgrupo está escrito de dos maneras («Personales» / «personales») se usa la más
       repetida y, si empatan, la que empieza en mayúscula */
    groups.forEach((g) => {
      g.name = Object.keys(g.spell).sort(
        (a, b) =>
          g.spell[b] - g.spell[a] ||
          (/^[A-ZÁÉÍÓÚÑ]/.test(b) ? 1 : 0) - (/^[A-ZÁÉÍÓÚÑ]/.test(a) ? 1 : 0),
      )[0];
    });
    const grid = (list) =>
      `<div class="products-grid">${list.map((p) => this.renderProductCard(p)).join("")}</div>`;
    if (!groups.size) return grid(plain);
    const named = Array.from(groups.values()).sort((a, b) => a.name.localeCompare(b.name, "es"));
    return (
      (plain.length ? grid(plain) : "") +
      named
        .map(
          (g) =>
            `<div class="subgroup"><div class="subgroup-title">${Utils.sanitizeInput(g.name)} <span class="num">${g.items.length}</span></div>${grid(g.items)}</div>`,
        )
        .join("")
    );
  },

  /* Botones superiores: saltar a una categoría sin desplazarse a mano. */
  jumpToCategory(id) {
    const sec = Array.from(
      document.querySelectorAll("#sellSections .product-section"),
    ).find((el) => el.dataset.category === id);
    if (!sec) return;
    const hdr = document.querySelector(".header");
    const nav = document.getElementById("sellCatNav");
    const off = (hdr ? hdr.offsetHeight : 0) + (nav ? nav.offsetHeight : 0) + 8;
    const y = sec.getBoundingClientRect().top + window.scrollY - off;
    window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
    document.querySelectorAll("#sellCatNav .sell-cat-chip").forEach((b) => {
      b.classList.toggle("active", b.dataset.cat === id);
      if (b.dataset.cat === id && b.scrollIntoView)
        b.scrollIntoView({ inline: "nearest", block: "nearest" });
    });
  },

  handleProductClick(pid) {
    const p = this.state.products.find((x) => x.id === pid);
    if (!p) return;
    const info = this.getChickenInfo(p);
    if (info) {
      const msg = this.stockProblem(
        info.source,
        info.units,
        this.cartSourceUnits(info.source),
      );
      if (msg) {
        this.blockSale({ source: info.source, msg });
        return;
      }
    }
    if (p.hasVariants && p.variants.length > 0) this.showVariantModal(p);
    else this.addToCart(pid, null);
  },

  showVariantModal(p) {
    document.getElementById("variantModalTitle").textContent = p.name;
    document.getElementById("variantModalContent").innerHTML = `<p
          style="font-size:.8rem;color:var(--tx2);margin-bottom:.6rem">Elige opción:</p>
        <div class="variant-options">${p.variants
          .map((v) => {
            const tp = p.price + v.price;
            return `<div class="variant-option" data-pid="${Utils.sanitizeInput(p.id)}" data-vid="${Utils.sanitizeInput(v.id)}" onclick="app.selectVariant(this.dataset.pid,this.dataset.vid)"><div class="variant-emoji">${Utils.iconHTML(v.emoji || "ic:utensils")}</div><div class="variant-option-info"><div class="variant-option-name">${Utils.sanitizeInput(v.name)}</div><div class="variant-option-price">${Utils.formatCurrency(tp)}</div></div></div>`;
          })
          .join("")}</div>`;
    this.showModal("variantModal");
  },

  selectVariant(pid, vid) {
    this.addToCart(pid, vid);
    this.hideModal("variantModal");
  },

  addToCart(pid, vid) {
    const p = this.state.products.find((x) => x.id === pid);
    if (!p) return;
    let v = null,
      fp = p.price,
      dn = p.name;
    if (vid) {
      v = p.variants.find((x) => x.id === vid);
      if (v) {
        fp = p.price + v.price;
        dn = `${p.name} - ${v.name}`;
      }
    }
    const ck = vid ? `${pid}-${vid}` : pid;
    const ex = this.state.cart.find((x) => x.cartKey === ck);
    if (ex) ex.quantity++;
    else
      this.state.cart.push({
        cartKey: ck,
        productId: pid,
        variantId: vid,
        name: dn,
        price: fp,
        quantity: 1,
        emoji: (v && v.emoji) || this.emojiOf(p),
        ...this.chickenFields(p),
      });
    this._bumpPid = pid;
    this.renderCart();
    if (navigator.vibrate)
      try {
        navigator.vibrate(12);
      } catch (e) {}
  },

  removeFromCart(ck) {
    this.state.cart = this.state.cart.filter((x) => x.cartKey !== ck);
    this.renderCart();
  },

  updateCartQuantity(ck, d) {
    const i = this.state.cart.find((x) => x.cartKey === ck);
    if (i) {
      const info = d > 0 ? this.itemChickenInfo(i) : null;
      if (info) {
        const msg = this.stockProblem(
          info.source,
          info.units * d,
          this.cartSourceUnits(info.source),
        );
        if (msg) {
          this.blockSale({ source: info.source, msg });
          return;
        }
      }
      i.quantity += d;
      if (i.quantity <= 0) this.removeFromCart(ck);
      else this.renderCart();
    }
  },

  clearCart() {
    if (this.state.cart.length === 0) return;
    this.state.cart = [];
    this.state.discountType = "none";
    this.state.discountValue = 0;
    document.getElementById("discountType").value = "none";
    document.getElementById("discountValue").value = "";
    this.renderCart();
    Toast.info("Vaciado");
  },

  scrollToCart() {
    const el = document.getElementById("cartPanel");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  },

  /* Alto de la columna Pedido + Mesas, para que el CSS sepa cuándo no cabe en pantalla. */
  watchSideColumn() {
    const col = document.querySelector(".sell-side-col");
    if (!col || !window.ResizeObserver) return;
    const fit = () =>
      col.style.setProperty("--side-h", col.offsetHeight + "px");
    new ResizeObserver(fit).observe(col);
    fit();
  },

  getCartSubtotal() {
    return this.state.cart.reduce((t, i) => t + i.price * i.quantity, 0);
  },

  getCartDiscount() {
    const sub = this.getCartSubtotal();
    if (this.state.discountType === "percent")
      return sub * (this.state.discountValue / 100);
    if (this.state.discountType === "fixed")
      return Math.min(this.state.discountValue, sub);
    return 0;
  },

  getCartTotal() {
    return Math.max(0, this.getCartSubtotal() - this.getCartDiscount());
  },

  /* ---------- domicilio (solo de la venta que se está cobrando) ---------- */
  deliveryOn() {
    const c = document.getElementById("deliveryOn");
    return !!(c && c.checked);
  },

  deliveryFee() {
    if (!this.deliveryOn()) return 0;
    return Math.max(
      0,
      Utils.parseFormattedNumber(document.getElementById("deliveryFee").value),
    );
  },

  /* Lo que se cobra en la ventana de cobro: pedido (con su descuento) + domicilio. Es la única
     cuenta que usan el total, los botones rápidos, el vuelto, el mixto y la venta guardada. */
  getCheckoutTotal() {
    return this.getCartTotal() + this.deliveryFee();
  },

  resetDelivery() {
    const on = document.getElementById("deliveryOn");
    if (!on) return;
    on.checked = false;
    document.getElementById("deliveryFee").value = "";
    document.getElementById("deliveryAddress").value = "";
    document.getElementById("deliveryFields").hidden = true;
  },

  toggleDelivery() {
    const on = this.deliveryOn();
    const fee = document.getElementById("deliveryFee");
    document.getElementById("deliveryFields").hidden = !on;
    if (on && !fee.value) {
      let last = 0;
      try {
        last = Math.round(+localStorage.getItem("pos_delivery_fee")) || 0;
      } catch (e) {}
      if (last > 0) fee.value = Utils.formatNumber(last);
      else fee.focus();
    }
    this.updateCheckoutTotals();
  },

  updateCheckoutTotals() {
    const total = Utils.formatCurrency(this.getCheckoutTotal());
    document.getElementById("checkoutTotalDisplay").textContent = total;
    const amt = document.getElementById("checkoutBtnAmount");
    if (amt) amt.textContent = total;
    const fee = this.deliveryFee();
    document.getElementById("checkoutDeliveryInfo").textContent = fee
      ? `Pedido ${Utils.formatCurrency(this.getCartTotal())} + domicilio ${Utils.formatCurrency(fee)}`
      : "";
    document.getElementById("mixtoTotalDe").textContent = total;
    this.renderQuickCashButtons();
    this.updateChangeDisplay();
  },

  applyDiscount() {
    this.state.discountType = document.getElementById("discountType").value;
    this.state.discountValue = Utils.parseFormattedNumber(
      document.getElementById("discountValue").value,
    );
    this.renderCart();
  },

  showCheckout() {
    if (this.state.cart.length === 0) {
      Toast.warning("Vacío");
      return;
    }
    this.resetDelivery();
    const src = this.checkoutSource;
    document.getElementById("checkoutDiscountInfo").textContent = src
      ? `${src.label} · ${src.partial ? "pago parcial (cuenta dividida)" : "cuenta completa"}`
      : this.getCartDiscount() > 0
        ? `Desc: -${Utils.formatCurrency(this.getCartDiscount())}`
        : "";
    document.getElementById("cashReceived").value = "";
    document.getElementById("cashDisplay").textContent = "$0";
    document.getElementById("changeDisplayContainer").innerHTML = "";
    this.state.mixtoEfectivo = 0;
    this.state.mixtoTransferencia = 0;
    document.getElementById("mixtoEfectivo").value = "";
    document.getElementById("mixtoTransferencia").value = "";
    document.getElementById("mixtoTotalCubierto").textContent = "$0";
    this.preloadReceiptLibs();
    this.setupClientCombo();
    this.pickClient("");
    const inv = document.getElementById("checkoutInvoiceName");
    if (inv) inv.value = "";
    /* Cada cobro arranca en efectivo: antes se quedaba el método de la venta anterior */
    this.state.selectedPaymentMethod = "efectivo";
    document
      .querySelectorAll("#paymentMethods .payment-method")
      .forEach((x) =>
        x.classList.toggle("active", x.dataset.method === "efectivo"),
      );
    document.getElementById("cashReceivedGroup").style.display = "block";
    document.getElementById("mixtoPaymentSection").style.display = "none";
    this.state.selectedOrderStatus = "pagado";
    document
      .querySelectorAll("#statusMethods .payment-method")
      .forEach((x) =>
        x.classList.toggle("active", x.dataset.status === "pagado"),
      );
    this.updateCheckoutRules();
    this.updateCheckoutTotals();
    this.showModal("checkoutModal");
  },

  /* ---------- buscador de clientes del cobro (combobox) ----------
     El campo de texto filtra por nombre o teléfono mientras se escribe; el id elegido vive en el
     campo oculto #checkoutClient (el resto del cobro lo sigue leyendo de ahí). */

  clientMatches(q) {
    const nq = this.normText(q).trim();
    const dq = String(q || "").replace(/\D/g, "");
    let list = (this.state.clients || []).slice();
    if (nq)
      list = list.filter(
        (c) =>
          this.normText(c.name).includes(nq) ||
          (dq.length >= 2 && String(c.phone || "").replace(/\D/g, "").includes(dq)),
      );
    const rank = (c) => (this.normText(c.name).startsWith(nq) ? 0 : 1);
    return list
      .sort((a, b) => rank(a) - rank(b) || String(a.name).localeCompare(String(b.name), "es"))
      .slice(0, 60);
  },

  setupClientCombo() {
    const inp = document.getElementById("checkoutClientInput");
    if (!inp || inp.dataset.bound) return;
    inp.dataset.bound = "1";
    const list = document.getElementById("checkoutClientList");
    const clear = document.getElementById("checkoutClientClear");
    this._clientSearch = Utils.debounce(() => this.openClientList());
    inp.addEventListener("input", () => {
      const hid = document.getElementById("checkoutClient");
      if (hid.value) hid.value = ""; /* al escribir se suelta el cliente elegido, sin esperar */
      this.updateCheckoutRules();
      this._clientSearch();
    });
    inp.addEventListener("focus", () => {
      this.openClientList();
      setTimeout(() => {
        try {
          inp.select();
        } catch (e) {}
      }, 0);
    });
    inp.addEventListener("click", () => {
      if (list.hidden) this.openClientList();
    });
    inp.addEventListener("blur", () => {
      this.closeClientList();
      this.syncClientInput();
    });
    inp.addEventListener("keydown", (e) => this.onClientKey(e));
    /* Tocar una opción no debe quitarle el foco al campo (si no, la lista se cierra antes del toque) */
    list.addEventListener("mousedown", (e) => e.preventDefault());
    list.addEventListener("click", (e) => {
      const li = e.target.closest("[data-cid]");
      if (!li) return;
      /* Tocó una opción de la lista anterior al último texto: solo vale si sigue coincidiendo */
      const cid = li.dataset.cid;
      if (this._clientSearch.flush() && !this._combo.items.some((i) => i.id === cid)) return;
      this.pickClient(cid);
    });
    clear.addEventListener("mousedown", (e) => e.preventDefault());
    clear.addEventListener("click", () => {
      this.pickClient("");
      inp.focus();
    });
  },

  openClientList() {
    const inp = document.getElementById("checkoutClientInput");
    const list = document.getElementById("checkoutClientList");
    if (!inp || !list) return;
    this._clientSearch.cancel();
    const hid = document.getElementById("checkoutClient").value;
    const sel = hid ? (this.state.clients || []).find((c) => c.id === hid) : null;
    /* Con un cliente ya elegido y el campo sin tocar, se muestra la lista completa */
    const q = sel && inp.value === sel.name ? "" : inp.value;
    const pending = this.state.selectedOrderStatus === "pendiente";
    const items = [];
    if (!pending && !q.trim()) items.push({ id: "", name: "Cliente general", phone: "" });
    this.clientMatches(q).forEach((c) =>
      items.push({ id: c.id, name: c.name, phone: c.phone || "" }),
    );
    let active = items.length ? 0 : -1;
    const si = hid ? items.findIndex((i) => i.id === hid) : -1;
    if (si >= 0) active = si;
    this._combo = { items, active };
    const esc = Utils.sanitizeInput;
    list.innerHTML = items.length
      ? items
          .map(
            (it, i) =>
              `<li role="option" id="ccopt-${i}" class="combo-opt${i === active ? " active" : ""}" data-cid="${esc(it.id)}" aria-selected="${it.id === hid}"><span class="cn">${esc(it.name)}</span>${it.phone ? `<small>${esc(it.phone)}</small>` : ""}</li>`,
          )
          .join("")
      : '<li class="combo-empty" role="presentation">Nadie coincide. Toca «Nuevo» para registrar al cliente.</li>';
    list.hidden = false;
    inp.setAttribute("aria-expanded", "true");
    if (active >= 0) inp.setAttribute("aria-activedescendant", "ccopt-" + active);
    else inp.removeAttribute("aria-activedescendant");
    const cur = list.querySelector(".combo-opt.active");
    if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: "nearest" });
  },

  closeClientList() {
    const inp = document.getElementById("checkoutClientInput");
    const list = document.getElementById("checkoutClientList");
    if (this._clientSearch) this._clientSearch.cancel();
    if (list) list.hidden = true;
    if (inp) {
      inp.setAttribute("aria-expanded", "false");
      inp.removeAttribute("aria-activedescendant");
    }
  },

  /* El texto del campo siempre refleja al cliente elegido (o queda vacío = general) */
  syncClientInput() {
    const inp = document.getElementById("checkoutClientInput");
    const hid = document.getElementById("checkoutClient");
    if (!inp || !hid) return;
    const sel = hid.value ? (this.state.clients || []).find((c) => c.id === hid.value) : null;
    inp.value = sel ? sel.name : "";
    const clear = document.getElementById("checkoutClientClear");
    if (clear) clear.hidden = !sel;
  },

  moveClientActive(d) {
    const c = this._combo;
    const list = document.getElementById("checkoutClientList");
    const inp = document.getElementById("checkoutClientInput");
    if (!c || !c.items.length || !list) return;
    c.active = (c.active + d + c.items.length) % c.items.length;
    list.querySelectorAll(".combo-opt").forEach((el, i) => el.classList.toggle("active", i === c.active));
    inp.setAttribute("aria-activedescendant", "ccopt-" + c.active);
    const cur = list.querySelector(".combo-opt.active");
    if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: "nearest" });
  },

  onClientKey(e) {
    /* Flechas y Enter usan el texto de ahora, aunque la búsqueda aún esté en espera */
    if (["ArrowDown", "ArrowUp", "Enter"].includes(e.key)) this._clientSearch.flush();
    const list = document.getElementById("checkoutClientList");
    const isOpen = list && !list.hidden;
    const c = this._combo || { items: [], active: -1 };
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!isOpen) this.openClientList();
      else this.moveClientActive(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter") {
      if (!isOpen) return;
      e.preventDefault();
      const it = c.items[c.active >= 0 ? c.active : c.items.length === 1 ? 0 : -1];
      if (it) this.pickClient(it.id);
    } else if (e.key === "Escape" && isOpen) {
      /* Cierra solo la lista: la ventana de cobro sigue abierta */
      e.preventDefault();
      e.stopPropagation();
      this.closeClientList();
      this.syncClientInput();
    } else if (e.key === "Tab") {
      this.closeClientList();
    }
  },

  pickClient(id) {
    const hid = document.getElementById("checkoutClient");
    if (!hid) return;
    const cl = id ? (this.state.clients || []).find((c) => c.id === id) : null;
    hid.value = cl ? cl.id : "";
    this.closeClientList();
    this.syncClientInput();
    this.updateCheckoutRules();
  },

  /* Después de crear un cliente desde el cobro: queda elegido */
  fillCheckoutClients(selectId) {
    const keep = selectId || document.getElementById("checkoutClient").value;
    this.pickClient(keep && this.state.clients.some((c) => c.id === keep) ? keep : "");
  },

  /* Cliente obligatorio cuando la venta queda debiendo. */
  updateCheckoutRules() {
    const pending = this.state.selectedOrderStatus === "pendiente";
    const hid = document.getElementById("checkoutClient");
    const inp = document.getElementById("checkoutClientInput");
    const missing = pending && !hid.value;
    if (inp)
      inp.placeholder = pending
        ? "Elige el cliente (obligatorio)"
        : "Cliente general · escribe para buscar";
    const clear = document.getElementById("checkoutClientClear");
    if (clear) clear.hidden = !hid.value;
    document.getElementById("clientRequiredMark").textContent = pending ? "*" : "";
    document.getElementById("clientRequiredHint").style.display = missing ? "block" : "none";
    const row = document.getElementById("clientRow");
    if (row) row.classList.toggle("invalid", missing);
    const cashGroup = document.getElementById("cashReceivedGroup");
    if (cashGroup && pending) cashGroup.style.opacity = ".55";
    else if (cashGroup) cashGroup.style.opacity = "";
    /* Si cambió el estado (pagado/pendiente) con la lista abierta, se vuelve a armar */
    const list = document.getElementById("checkoutClientList");
    if (list && !list.hidden && document.activeElement === inp) this._clientSearch();
  },

  openClientFromCheckout() {
    this.openClientModal();
    this._clientFromCheckout = true;
  },

  renderQuickCashButtons() {
    const t = this.getCheckoutTotal(),
      s = [t];
    [1000, 2000, 5000, 10000, 20000, 50000, 100000].forEach((r) => {
      const rd = Math.ceil(t / r) * r;
      if (rd > t && !s.includes(rd)) s.push(rd);
    });
    const u = [...new Set(s)].sort((a, b) => a - b).slice(0, 8);
    document.getElementById("quickCashBtns").innerHTML = u
      .map(
        (v) =>
          `<button class="quick-cash-btn" onclick="app.setQuickCash(${v})">${Utils.formatCurrency(v)}</button>`,
      )
      .join("");
  },

  setQuickCash(a) {
    document.getElementById("cashReceived").value = Utils.formatNumber(a);
    this.updateChangeDisplay();
  },

  updateChangeDisplay() {
    const t = this.getCheckoutTotal();
    const cash = Utils.parseFormattedNumber(
      document.getElementById("cashReceived").value,
    );
    const d = document.getElementById("cashDisplay"),
      c = document.getElementById("changeDisplayContainer");
    if (cash > 0) {
      d.textContent = Utils.formatCurrency(cash);
      const ch = cash - t;
      if (ch >= 0)
        c.innerHTML = `<div class="change-display">
          <div class="change-label">Cambio</div>
          <div class="change-amount">${Utils.formatCurrency(ch)}</div></div>`;
      else
        c.innerHTML = `<div
            class="change-display insufficient">
          <div class="change-label">Faltan</div>
          <div class="change-amount">${Utils.formatCurrency(Math.abs(ch))}</div></div>`;
    } else {
      d.textContent = "$0";
      c.innerHTML = "";
    }
  },

  updateMixto() {
    const e = Utils.parseFormattedNumber(
      document.getElementById("mixtoEfectivo").value,
    );
    const t = Utils.parseFormattedNumber(
      document.getElementById("mixtoTransferencia").value,
    );
    this.state.mixtoEfectivo = e;
    this.state.mixtoTransferencia = t;
    document.getElementById("mixtoTotalCubierto").textContent =
      Utils.formatCurrency(e + t);
  },

  async completeSale() {
    if (this._selling) return; /* doble toque: una sola venta */
    this._selling = true;
    try {
      await this.completeSaleInner();
    } finally {
      this._selling = false;
    }
  },

  async completeSaleInner() {
    if (this.state.cart.length === 0) {
      this.hideModal("checkoutModal");
      Toast.warning("Carrito vacío");
      return;
    }
    if (!this.checkoutSource) {
      const problem = this.cartStockProblem(this.state.cart);
      if (problem) {
        this.hideModal("checkoutModal");
        this.blockSale(problem);
        return;
      }
    }
    const cid = document.getElementById("checkoutClient").value;
    const client = this.state.clients.find((c) => c.id === cid);
    if (this.state.selectedOrderStatus === "pendiente" && !client) {
      Toast.error("Elige o registra al cliente: la venta queda debiendo");
      this.updateCheckoutRules();
      document.getElementById("checkoutClientInput").focus();
      return;
    }
    const src = this.checkoutSource || null;
    if (src && !this.tableChargeValid(src)) {
      Toast.error(
        `${src.label} cambió mientras cobrabas (otra caja cobró o quitó productos). Revisa y vuelve a cobrar.`,
      );
      const oid = src.orderId;
      this.hideModal("checkoutModal");
      if (this.findOrder(oid)) this.openTableDetail(oid);
      return;
    }
    const customerName = client ? client.name : src ? src.label : "Cliente";
    const invoiceName = (document.getElementById("checkoutInvoiceName")?.value || "")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 40);
    /* Domicilio: se toma ahora, antes de esperar el número de factura */
    let delivery = null;
    if (this.deliveryOn()) {
      const fee = this.deliveryFee();
      if (!(fee > 0)) {
        Toast.error("Escribe el valor del domicilio o desactívalo");
        document.getElementById("deliveryFee").focus();
        return;
      }
      delivery = {
        fee,
        address: document
          .getElementById("deliveryAddress")
          .value.trim()
          .replace(/\s+/g, " ")
          .slice(0, 120),
      };
    }
    const total = this.getCheckoutTotal();
    const discount = this.getCartDiscount();
    let pm = this.state.selectedPaymentMethod;
    let cashReceived = Utils.parseFormattedNumber(
      document.getElementById("cashReceived").value,
    );
    let mixtoE = this.state.mixtoEfectivo,
      mixtoT = this.state.mixtoTransferencia;
    const pagado = this.state.selectedOrderStatus === "pagado";
    if (pm === "mixto") {
      if (pagado && mixtoE + mixtoT < total) {
        Toast.error("Insuficiente");
        return;
      }
      cashReceived = mixtoE + mixtoT;
    } else if (pm === "efectivo" && pagado && cashReceived < total) {
      Toast.error("Insuficiente");
      return;
    }
    /* Quién cobra se anota antes de esperar: en ese rato otra pestaña podría cambiar de persona */
    const by = this.currentUserLabel(),
      byId = this.accountUid;
    const number = await this.nextInvoiceNumber();
    /* Mientras se pedía el número no cambió nada importante, pero se revisa lo de la mesa otra vez */
    if (src && !this.tableChargeValid(src)) {
      Toast.error(`${src.label} cambió mientras cobrabas. Revisa y vuelve a cobrar.`);
      this.hideModal("checkoutModal");
      return;
    }
    const sale = {
      id: Utils.generateId(),
      number,
      by,
      timestamp: Utils.now(),
      customer: customerName,
      clientId: cid || null,
      items: [...this.state.cart],
      total,
      discount,
      discountType: this.state.discountType || "none",
      discountValue: this.state.discountValue || 0,
      paymentMethod: pm,
      cashReceived,
      mixtoEfectivo: pm === "mixto" ? mixtoE : 0,
      mixtoTransferencia: pm === "mixto" ? mixtoT : 0,
      status: this.state.selectedOrderStatus,
      change:
        pm === "efectivo" && cashReceived
          ? Math.max(0, cashReceived - total)
          : 0,
      notes: src ? "" : document.getElementById("orderNotes")?.value || "",
    };
    if (byId) sale.byId = byId;
    if (src) sale.table = src.label;
    if (invoiceName) sale.invoiceName = invoiceName;
    if (delivery) {
      sale.delivery = delivery;
      try {
        localStorage.setItem("pos_delivery_fee", String(delivery.fee));
      } catch (e) {}
    }
    if (sale.status === "pagado") {
      this.state.sales.push(sale);
      Toast.success("Venta registrada");
    } else {
      this.state.pendingSales.push(sale);
      Toast.info("Pendiente");
    }
    /* Lo de una mesa ya se descontó del inventario cuando se pidió */
    if (!src) this.applySaleInventory(this.state.cart, -1);
    this.state.cart = [];
    this.state.discountType = "none";
    this.state.discountValue = 0;
    if (src) this.finishTableCharge(src);
    this.renderCart();
    this.hideModal("checkoutModal");
    if (!src && document.getElementById("orderNotes"))
      document.getElementById("orderNotes").value = "";
    this.saveState();
    /* «Con mucho gusto»: solo ventas pagadas (caja y mesas), nunca pendientes */
    if (sale.status === "pagado" && this.playSaleSound) this.playSaleSound();
    this.render();
    this.logActivity(`Venta ${sale.status}: ${Utils.formatCurrency(total)}`);
    this.afterSale(sale);
  },

  renderCart() {
    const c = document.getElementById("cartItems");
    const units = this.state.cart.reduce((q, i) => q + i.quantity, 0);
    document.getElementById("cartCount").textContent = Utils.formatNumber(units);
    if (this.state.cart.length === 0) {
      c.innerHTML =
        '<div class="empty-state"><i class="ic ic-shopping-basket"></i><p><b>Pedido vacío</b><br>Toca un producto para empezar</p></div>';
    } else {
      /* Solo las filas nuevas se animan; las que ya estaban solo cambian sus números */
      const before = new Set(
        Array.from(c.querySelectorAll(".cart-item")).map((e) => e.dataset.key),
      );
      c.innerHTML = this.state.cart
        .map(
          (i) =>
            `<div class="cart-item${before.has(i.cartKey) ? "" : " is-new"}" data-key="${Utils.sanitizeInput(i.cartKey)}"><div class="cart-item-info"><div class="cart-item-name">${Utils.sanitizeInput(i.name)}</div><div class="cart-item-price">${Utils.formatCurrency(i.price)} c/u</div>
              </div>
              <div class="cart-item-controls">
              <button class="qty-btn" aria-label="Quitar uno"
              onclick="app.updateCartQuantity('${i.cartKey}',-1)"><i class="ic ic-minus"></i></button><span class="qty-value">${Utils.formatNumber(i.quantity)}</span><button class="qty-btn" aria-label="Agregar uno" onclick="app.updateCartQuantity('${i.cartKey}',1)"><i class="ic ic-plus"></i></button></div><div class="cart-line-total">${Utils.formatCurrency(i.price * i.quantity)}</div></div>`,
        )
        .join("");
    }
    document.getElementById("cartSubtotal").textContent = Utils.formatCurrency(
      this.getCartSubtotal(),
    );
    const disc = this.getCartDiscount();
    document.getElementById("discountTotalRow").style.display =
      disc > 0 ? "flex" : "none";
    document.getElementById("cartDiscount").textContent =
      "-" + Utils.formatCurrency(disc);
    const total = this.getCartTotal();
    const dir = total - (this._lastCartTotal || 0);
    this._lastCartTotal = total;
    Utils.roll(document.getElementById("cartTotal"), Utils.formatCurrency(total), dir);
    const bar = document.getElementById("cartBar");
    if (bar) {
      bar.classList.toggle("has-items", units > 0);
      document.getElementById("cartBarCount").textContent =
        Utils.formatNumber(units);
      Utils.roll(document.getElementById("cartBarTotal"), Utils.formatCurrency(total), dir);
    }
    this.updateCartBadges(this._bumpPid);
    this._bumpPid = null;
  },

  /* Cantidad de cada producto dentro del pedido, sobre su tarjeta. */
  updateCartBadges(bumpPid) {
    const qty = {};
    this.state.cart.forEach((i) => {
      qty[i.productId] = (qty[i.productId] || 0) + i.quantity;
    });
    document.querySelectorAll("#sellSections .product-card[data-pid]").forEach((el) => {
      const q = qty[el.dataset.pid] || 0;
      el.classList.toggle("in-cart", q > 0);
      const b = el.querySelector(".in-cart-qty");
      if (!b) return;
      if (q) b.textContent = Utils.formatNumber(q);
      if (bumpPid && el.dataset.pid === bumpPid && b.animate && !Utils.reducedMotion())
        b.animate(
          [{ transform: "scale(1)" }, { transform: "scale(1.28)" }, { transform: "scale(1)" }],
          { duration: 280, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
        );
    });
  },

  setSellQuery(v) {
    this._sellQuery = v || "";
    this.renderSellSections();
    this.updateCartBadges();
  },
});
