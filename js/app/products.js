/* Productos, variantes e inventario. */

Object.assign(POSApp.prototype, {
  getDefaultProducts() {
    return [
      {
        id: "prod-1",
        name: "Pollo Entero",
        category: "pollo",
        price: 40000,
        stock: 0,
        emoji: "🍗",
        image: null,
        hasVariants: true,
        favorite: true,
        active: true,
        variants: [
          { id: "v1", name: "Con papas fritas", price: 5000, emoji: "🍟" },
          { id: "v2", name: "Con papa cocida", price: 0, emoji: "🥔" },
          { id: "v3", name: "Con chocheco", price: 0, emoji: "🌽" },
          { id: "v4", name: "Solo pollo", price: 0, emoji: "🍗" },
        ],
      },
      {
        id: "prod-2",
        name: "Medio Pollo",
        category: "pollo",
        price: 21000,
        stock: 0,
        emoji: "🍗",
        image: null,
        hasVariants: true,
        favorite: true,
        active: true,
        variants: [
          { id: "v1", name: "Con papas fritas", price: 3000, emoji: "🍟" },
          { id: "v2", name: "Con papa cocida", price: 0, emoji: "🥔" },
          { id: "v3", name: "Con chocheco", price: 0, emoji: "🌽" },
          { id: "v4", name: "Solo medio", price: 0, emoji: "🍗" },
        ],
      },
      {
        id: "prod-3",
        name: "Cuarto de Pollo",
        category: "pollo",
        price: 12000,
        stock: 0,
        emoji: "🍗",
        image: null,
        hasVariants: true,
        favorite: false,
        active: true,
        variants: [
          { id: "v1", name: "Con papas fritas", price: 3000, emoji: "🍟" },
          { id: "v2", name: "Con papa cocida", price: 0, emoji: "🥔" },
          { id: "v3", name: "Con chocheco", price: 0, emoji: "🌽" },
          { id: "v4", name: "Solo cuarto", price: 0, emoji: "🍗" },
        ],
      },
      {
        id: "prod-4",
        name: "Gaseosa 1.5L",
        category: "bebida",
        price: 4000,
        stock: 20,
        emoji: "🥤",
        image: null,
        hasVariants: false,
        active: true,
        variants: [],
      },
      {
        id: "prod-5",
        name: "Gaseosa 400ml",
        category: "bebida",
        price: 2000,
        stock: 30,
        emoji: "🥤",
        image: null,
        hasVariants: false,
        active: true,
        variants: [],
      },
      {
        id: "prod-6",
        name: "Jugo Natural",
        category: "bebida",
        price: 3000,
        stock: 15,
        emoji: "🧃",
        image: null,
        hasVariants: false,
        active: true,
        variants: [],
      },
      {
        id: "prod-7",
        name: "Agua",
        category: "bebida",
        price: 1500,
        stock: 25,
        emoji: "💧",
        image: null,
        hasVariants: false,
        active: true,
        variants: [],
      },
      {
        id: "prod-8",
        name: "Papas Fritas",
        category: "acompanante",
        price: 2000,
        stock: 50,
        emoji: "🍟",
        image: null,
        hasVariants: false,
        active: true,
        variants: [],
      },
      {
        id: "prod-9",
        name: "Papa Cocida",
        category: "acompanante",
        price: 1500,
        stock: 50,
        emoji: "🥔",
        image: null,
        hasVariants: false,
        active: true,
        variants: [],
      },
      {
        id: "prod-10",
        name: "Chocheco",
        category: "acompanante",
        price: 1500,
        stock: 50,
        emoji: "🌽",
        image: null,
        hasVariants: false,
        active: true,
        variants: [],
      },
    ];
  },

  async handleImageUpload(e) {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const c = await Utils.compressImage(f, 400, 0.7);
      this.state.tempImageData = c;
      const p = document.getElementById("imagePreview");
      p.src = c;
      p.style.display = "block";
    } catch (err) {
      Toast.error("Error imagen");
    }
  },

  toggleVariantsForm() {
    document.getElementById("variantsFormSection").style.display =
      document.getElementById("productHasVariants").checked ? "block" : "none";
  },

  addVariantToForm() {
    const n = document.getElementById("variantName").value.trim();
    const p = Utils.parseFormattedNumber(
      document.getElementById("variantPrice").value,
    );
    const e = document.getElementById("variantEmoji").value.trim() || "ic:utensils";
    if (!n) {
      Toast.error("Nombre");
      return;
    }
    this.state.tempVariants.push({
      id: Utils.generateId(),
      name: n,
      price: p,
      emoji: e,
    });
    document.getElementById("variantName").value = "";
    document.getElementById("variantPrice").value = "";
    Utils.renderIconPicker("variantIconPicker", "variantEmoji", "");
    this.renderVariantsPreview();
    Toast.success("Agregada");
  },

  removeVariantFromForm(id) {
    this.state.tempVariants = this.state.tempVariants.filter(
      (v) => v.id !== id,
    );
    this.renderVariantsPreview();
  },

  renderVariantsPreview() {
    const c = document.getElementById("variantsListPreview");
    if (this.state.tempVariants.length === 0) {
      c.innerHTML =
        '<p style="font-size:.75rem;color:var(--tx2);text-align:center">Sin variantes</p>';
      return;
    }
    c.innerHTML = this.state.tempVariants
      .map(
        (v) =>
          `<div class="variant-item"><span class="variant-ic">${Utils.iconHTML(v.emoji || "ic:utensils")}</span><div class="variant-item-info">${Utils.sanitizeInput(v.name)}</div><div class="variant-item-price">+${Utils.formatCurrency(v.price)}</div><button class="icon-btn danger" data-vid="${Utils.sanitizeInput(v.id)}" onclick="app.removeVariantFromForm(this.dataset.vid)"><i class="ic ic-x"></i></button></div>`,
      )
      .join("");
  },

  openAddProduct() {
    if (this.currentRole !== "admin") {
      Toast.error("Solo admin");
      return;
    }
    this.resetProductForm();
    this.showModal("addProductModal");
  },

  saveProduct() {
    const eid = document.getElementById("editProductId").value;
    const n = document.getElementById("productName").value.trim();
    const cat = document.getElementById("productCategory").value;
    const p = Utils.parseFormattedNumber(
      document.getElementById("productPrice").value,
    );
    const em =
      document.getElementById("productEmoji").value.trim() ||
      "ic:" + Utils.iconName(this.emojiOf({ category: cat }));
    const fav = document.getElementById("productFavorite").checked;
    let sub = document.getElementById("productSubgroup").value.trim().replace(/\s+/g, " ").slice(0, 30);
    /* Si ya existe con otras mayúsculas («personales» / «Personales») se usa la forma ya guardada */
    const known = this.subgroupsOf(cat).find((s) => this.normText(s) === this.normText(sub));
    if (known) sub = known;
    const act = document.getElementById("productActive").checked;
    const hv = document.getElementById("productHasVariants").checked;
    const isChicken = this.categoryKind(cat) !== "general";
    const s = isChicken
      ? 0
      : Utils.parseFormattedNumber(
          document.getElementById("productStock").value,
        );
    if (!n) {
      Toast.error("Nombre");
      return;
    }
    if (p <= 0) {
      Toast.error("Precio");
      return;
    }
    const pd = {
      id: eid || Utils.generateId(),
      name: n,
      category: cat,
      price: p,
      stock: s,
      emoji: em,
      image: this.state.tempImageData || null,
      hasVariants: hv,
      favorite: fav,
      active: act,
      variants: hv ? [...this.state.tempVariants] : [],
    };
    if (sub) pd.subgroup = sub;
    if (isChicken)
      pd.chickenUnits =
        Number(document.getElementById("productChickenUnits").value) || 1;
    if (eid) {
      const idx = this.state.products.findIndex((x) => x.id === eid);
      if (idx !== -1) {
        const old = this.state.products[idx];
        if (!this.state.tempImageData && old.image) pd.image = old.image;
        if (old._o != null) pd._o = old._o;
        /* Stock: se aplica solo la diferencia escrita, para no pisar ventas de otra caja */
        if (!isChicken && this._stockOpen && this._stockOpen.id === eid)
          pd.stock = (old.stock || 0) + (s - this._stockOpen.v);
        this._stockOpen = null;
        this.state.products[idx] = pd;
      }
      Toast.success("Actualizado");
      this.logActivity(`Editado: ${n}`);
    } else {
      this.state.products.push(pd);
      Toast.success("Agregado");
      if (navigator.vibrate)
        try {
          navigator.vibrate(12);
        } catch (e) {}
      this.logActivity(`Creado: ${n}`);
    }
    this.hideModal("addProductModal");
    this.resetProductForm();
    this.saveState();
    this.render();
  },

  editProduct(id) {
    const p = this.state.products.find((x) => x.id === id);
    if (!p) return;
    this.fillCategorySelect(p.category);
    document.getElementById("editProductId").value = p.id;
    document.getElementById("productName").value = p.name;
    document.getElementById("productSubgroup").value = p.subgroup || "";
    this.fillSubgroupList(p.category);
    document.getElementById("productPrice").value = Utils.formatNumber(p.price);
    document.getElementById("productStock").value = Utils.formatNumber(p.stock);
    this._stockOpen = { id: p.id, v: p.stock || 0 };
    Utils.renderIconPicker("productIconPicker", "productEmoji", this.emojiOf(p));
    document.getElementById("productFavorite").checked = p.favorite || false;
    document.getElementById("productActive").checked = p.active !== false;
    document.getElementById("productHasVariants").checked = p.hasVariants;
    const info = this.getChickenInfo(p);
    document.getElementById("productChickenUnits").value = String(
      info ? info.units : 1,
    );
    this.onProductCategoryChange();
    const pr = document.getElementById("imagePreview");
    if (p.image) {
      pr.src = p.image;
      pr.style.display = "block";
      this.state.tempImageData = p.image;
    } else {
      pr.style.display = "none";
      this.state.tempImageData = null;
    }
    this.state.tempVariants = p.hasVariants ? [...p.variants] : [];
    this.toggleVariantsForm();
    this.renderVariantsPreview();
    document.getElementById("addProductModalTitle").textContent = "Editar producto";
    this.showModal("addProductModal");
  },

  deleteProduct(id) {
    if (!confirm("¿Eliminar este producto?")) return;
    this.state.products = this.state.products.filter((p) => p.id !== id);
    this.saveState();
    this.render();
    this.logActivity("Eliminado");
    Toast.success("Eliminado");
  },

  toggleProductActive(id) {
    const p = this.state.products.find((x) => x.id === id);
    if (!p) return;
    p.active = !p.active;
    this.saveState();
    this.render();
    this.logActivity(`${p.active ? "Activado" : "Pausado"}: ${p.name}`);
    Toast.success(p.active ? "Producto activado" : "Producto pausado: ya no sale en Vender");
  },

  resetProductForm() {
    document.getElementById("editProductId").value = "";
    document.getElementById("productName").value = "";
    document.getElementById("productSubgroup").value = "";
    const cur = this.state.selectedManageCategory;
    this.fillCategorySelect(
      this.getCategories().some((c) => c.id === cur) ? cur : null,
    );
    document.getElementById("productPrice").value = "";
    document.getElementById("productStock").value = "";
    document.getElementById("productChickenUnits").value = "1";
    this.onProductCategoryChange();
    this.fillSubgroupList(document.getElementById("productCategory").value);
    Utils.renderIconPicker("productIconPicker", "productEmoji", "");
    Utils.renderIconPicker("variantIconPicker", "variantEmoji", "");
    document.getElementById("productFavorite").checked = false;
    document.getElementById("productActive").checked = true;
    document.getElementById("productHasVariants").checked = false;
    document.getElementById("productImageInput").value = "";
    document.getElementById("imagePreview").style.display = "none";
    document.getElementById("variantsFormSection").style.display = "none";
    document.getElementById("addProductModalTitle").textContent = "Nuevo producto";
    this.state.tempVariants = [];
    this.state.tempImageData = null;
    this.renderVariantsPreview();
  },

  /* ---------- Mercancía: entrada de varios productos a la vez ---------- */

  /* Productos con existencias propias (los de pollo se cuentan aparte) */
  inventoryProducts() {
    return this.state.products.filter(
      (p) => !this.isChickenProduct(p) && p.active !== false,
    );
  },

  /* Cantidades escritas y todavía sin registrar (id → unidades). Viven fuera del HTML: buscar o
     recibir cambios de otra caja no las borra. */
  entryQty() {
    return this._entryQty || (this._entryQty = new Map());
  },

  entryList() {
    const q = this.entryQty();
    return this.inventoryProducts()
      .map((p) => ({ p, q: q.get(p.id) || 0 }))
      .filter((x) => x.q > 0);
  },

  /* Pollos crudos que llegaron y todavía no se registran. No es un producto: suma al mismo contador
     de crudos de Inicio (state.chickens.raw, incremento atómico en la nube). */
  setRawEntry(n) {
    this._entryRaw = Math.min(99999, Math.max(0, Math.floor(+n || 0)));
    this.paintRawEntry();
    this.paintEntryBar();
  },

  stepRawEntry(d) {
    this.setRawEntry((this._entryRaw || 0) + d);
  },

  paintRawEntry() {
    const box = document.getElementById("rawEntry");
    if (!box) return;
    const q = this._entryRaw || 0;
    const have = +this.state.chickens.raw || 0;
    box.classList.toggle("has-entry", q > 0);
    document.getElementById("rawEntryStock").innerHTML =
      `Tienes <strong class="num">${Utils.formatChickens(have)}</strong>` +
      (q ? ` → <strong class="num inv-after">${Utils.formatChickens(have + q)}</strong>` : "");
    const inp = document.getElementById("rawEntryQty");
    const v = q ? String(q) : "";
    if (inp.value !== v) inp.value = v;
    document.getElementById("rawEntryLess").disabled = !q;
  },

  setEntryQty(pid, n) {
    const v = Math.min(99999, Math.max(0, Math.floor(+n || 0)));
    if (v) this.entryQty().set(pid, v);
    else this.entryQty().delete(pid);
    this.paintEntryRow(pid);
    this.paintEntryBar();
  },

  paintEntryRow(pid) {
    const c = document.getElementById("inventoryGrid");
    const row = Array.from(c.children).find((x) => x.dataset.pid === pid);
    const p = this.state.products.find((x) => x.id === pid);
    if (!row || !p) return;
    const q = this.entryQty().get(pid) || 0;
    const st = +p.stock || 0;
    row.classList.toggle("out-of-stock", st <= 0);
    row.classList.toggle("low-stock", st > 0 && st <= 3);
    row.classList.toggle("has-entry", q > 0);
    row.querySelector(".inv-stock").innerHTML =
      `Stock <strong class="num">${Utils.formatNumber(st)}</strong>` +
      (q
        ? ` → <strong class="num inv-after">${Utils.formatNumber(st + q)}</strong>`
        : st <= 0
          ? ' <span class="inv-alert"><i class="ic ic-circle-alert" aria-hidden="true"></i>Agotado</span>'
          : st <= 3
            ? ' <span class="inv-alert"><i class="ic ic-triangle-alert" aria-hidden="true"></i>Queda poco</span>'
            : "");
    const inp = row.querySelector(".inv-qty");
    const v = q ? String(q) : "";
    if (inp.value !== v) inp.value = v;
    row.querySelector('[data-act="less"]').disabled = !q;
  },

  paintEntryBar() {
    const b = document.getElementById("entryBtn");
    if (!b) return;
    const n = this.entryList().length;
    const raw = this._entryRaw || 0;
    b.disabled = !n && !raw;
    const prods = `${Utils.formatNumber(n)} ${n === 1 ? "producto" : "productos"}`;
    const birds = `${Utils.formatNumber(raw)} ${raw === 1 ? "pollo" : "pollos"}`;
    document.getElementById("entryBtnLabel").textContent =
      n && raw
        ? `Registrar (${birds} y ${prods})`
        : n || raw
          ? `Registrar entrada (${n ? prods : birds})`
          : "Registrar entrada";
  },

  /* Registra todo lo escrito. Suma al stock (la nube recibe el incremento, no el valor final). */
  addStockEntry() {
    if (this.currentRole !== "admin") {
      Toast.error("Solo el administrador puede registrar mercancía");
      return;
    }
    const list = this.entryList();
    const raw = this._entryRaw || 0;
    if (!list.length && !raw) {
      /* Segundo toque seguido: ya se registró, no hay nada que repetir ni que avisar */
      if (Date.now() - (this._entryAt || 0) > 1500)
        Toast.warning("Escribe la cantidad que llegó");
      return;
    }
    this._entryAt = Date.now();
    this.entryQty().clear();
    this._entryRaw = 0;
    const sup = document.getElementById("entrySupplier").value.trim();
    const now = Utils.now();
    list.forEach(({ p, q }, k) => {
      p.stock = (Number(p.stock) || 0) + q;
      this.state.stockHistory.push({
        id: Utils.generateId() + k,
        timestamp: now + k,
        productId: p.id,
        productName: p.name,
        quantity: q,
        type: "entrada",
        supplier: sup,
      });
    });
    if (raw) {
      this.state.chickens.raw = (Number(this.state.chickens.raw) || 0) + raw;
      this.state.stockHistory.push({
        id: Utils.generateId() + list.length,
        timestamp: now + list.length,
        productId: "pollo-crudo",
        productName: "Pollos crudos",
        quantity: raw,
        type: "entrada",
        supplier: sup,
      });
    }
    document.getElementById("entrySupplier").value = "";
    this.saveState();
    this.render();
    const lines = list.map(({ p, q }) => ({ q, name: p.name }));
    if (raw) lines.unshift({ q: raw, name: raw === 1 ? "pollo crudo" : "pollos crudos" });
    this.logActivity("Entrada: " + lines.map((l) => `+${l.q} ${l.name}`).join(", "));
    Toast.success(
      lines.length === 1
        ? `+${Utils.formatNumber(lines[0].q)} ${lines[0].name}`
        : raw
          ? `Entrada registrada: ${Utils.formatNumber(raw)} ${lines[0].name} y ${Utils.formatNumber(list.length)} ${list.length === 1 ? "producto" : "productos"}`
          : `Entrada registrada: ${Utils.formatNumber(list.length)} productos`,
    );
  },

  /* ---------- gaseosas: las más vendidas arriba ---------- */

  /* La categoría de gaseosas es la que viene por defecto (id «bebida») o cualquiera que se llame
     gaseosas, bebidas o refrescos, con o sin tildes y mayúsculas. Las de pollo nunca. */
  isDrinkCategory(id) {
    if (this.categoryKind(id) !== "general") return false;
    if (id === "bebida") return true;
    return /gaseosa|bebida|refresco/.test(this.normText(this.getCategory(id).name));
  },

  /* Unidades vendidas por producto en los últimos 30 días. Las guarda el admin en «settings» (registro
     drinkRank, por día), que todo el personal puede leer: los empleados no leen los cierres. */
  drinkUnits() {
    const rec = (this.state.settings || []).find((x) => x.id === "drinkRank") || null;
    if (this._drinkRec !== rec || !this._drinkSum) {
      const sum = {};
      Object.values((rec && rec.days) || {}).forEach((d) =>
        Object.keys(d || {}).forEach((pid) => (sum[pid] = (sum[pid] || 0) + (+d[pid] || 0))),
      );
      this._drinkRec = rec;
      this._drinkSum = sum;
    }
    return this._drinkSum;
  },

  /* Se recalcula al cerrar caja (no con cada venta: los botones no deben moverse mientras se vende).
     Cada equipo solo conoce sus propios cierres: por eso se conserva lo que ya estaba guardado y de
     cada día y producto vale la cuenta más completa. No guarda el estado: lo hace quien llama. */
  updateDrinkRank() {
    if (this.currentRole !== "admin" || !this.eachKnownSale) return false;
    const from = this.businessDay(Utils.now() - 30 * 864e5);
    const drink = new Set(
      this.state.products.filter((p) => this.isDrinkCategory(p.category)).map((p) => p.id),
    );
    const mine = {};
    this.eachKnownSale((d) => {
      const day = this.businessDay(d.ts);
      if (day <= from) return;
      Object.keys(d.p).forEach((pid) => {
        if (!drink.has(pid)) return;
        const x = mine[day] || (mine[day] = {});
        x[pid] = (x[pid] || 0) + d.p[pid];
      });
    });
    const old = (this.state.settings || []).find((x) => x.id === "drinkRank");
    const days = {};
    [(old && old.days) || {}, mine].forEach((src) =>
      Object.keys(src).forEach((day) => {
        if (day <= from) return;
        const x = days[day] || (days[day] = {});
        Object.keys(src[day] || {}).forEach((pid) => {
          if (drink.has(pid)) x[pid] = Math.max(x[pid] || 0, +src[day][pid] || 0);
        });
      }),
    );
    if (!old && !Object.keys(days).length) return false;
    this.state.settings = (this.state.settings || []).filter((x) => x.id !== "drinkRank");
    this.state.settings.push({ id: "drinkRank", at: Utils.now(), days });
    return true;
  },

  /* La primera vez no hay orden guardado: el equipo del admin lo saca de sus cierres, cuando ya se sabe
     lo que hay en la nube (para no reemplazar el de otro equipo). */
  ensureDrinkRank() {
    if (this._drinkTried || this.currentRole !== "admin") return;
    if ((this.state.settings || []).some((x) => x.id === "drinkRank")) return;
    if (!Cloud.info().ready) return;
    this._drinkTried = true;
    if (!this.updateDrinkRank()) return;
    this.saveState();
    this.renderSellSections();
  },

  getProductsByCategory(cat) {
    if (this.isDrinkCategory(cat)) {
      const u = this.drinkUnits();
      return this.state.products
        .filter((p) => p.category === cat && p.active !== false)
        .sort((a, b) => (u[b.id] || 0) - (u[a.id] || 0) || a.name.localeCompare(b.name, "es"));
    }
    return this.state.products
      .filter((p) => p.category === cat && p.active !== false)
      .sort((a, b) => {
        if ((a.favorite ? 1 : 0) !== (b.favorite ? 1 : 0))
          return (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0);
        return a.name.localeCompare(b.name);
      });
  },

  /* Subgrupos que ya existen en una categoría (se sugieren al escribir en el formulario) */
  subgroupsOf(cat) {
    const seen = new Map();
    (this.state.products || []).forEach((p) => {
      if (p.category !== cat || !p.subgroup) return;
      const k = this.normText(p.subgroup);
      if (!seen.has(k)) seen.set(k, String(p.subgroup));
    });
    return Array.from(seen.values()).sort((a, b) => a.localeCompare(b, "es"));
  },

  fillSubgroupList(cat) {
    const dl = document.getElementById("productSubgroupList");
    if (dl)
      dl.innerHTML = this.subgroupsOf(cat)
        .map((s) => `<option value="${Utils.sanitizeInput(s)}"></option>`)
        .join("");
  },

  emojiOf(p) {
    return (
      p.emoji ||
      { pollo: "🍗", bebida: "🥤", acompanante: "🍟" }[p.category] ||
      "📦"
    );
  },

  renderProductsManage() {
    const c = document.getElementById("productsManageList");
    const cat = this.state.selectedManageCategory;
    const prods =
      cat === "all"
        ? this.state.products
        : cat === "inactive"
          ? this.state.products.filter((p) => p.active === false)
          : this.state.products.filter((p) => p.category === cat);
    if (prods.length === 0) {
      c.innerHTML =
        '<div class="empty-state"><i class="ic ic-package-open"></i><p>Sin productos</p></div>';
      return;
    }
    c.innerHTML = prods
      .map((p) => {
        const src = Utils.imgSrc(p.image);
        const picture = src
          ? `<img src="${src}" alt="" loading="lazy" decoding="async">`
          : `<div class="product-manage-emoji">${Utils.iconHTML(this.emojiOf(p))}</div>`;
        const info = this.getChickenInfo(p);
        const portion = info
          ? ` • ${this.chickenInfoText(info)}`
          : "";
        const variants = p.hasVariants
          ? ` • ${Utils.formatNumber(p.variants.length)} var.`
          : "";
        const sub = p.subgroup ? ` • ${Utils.sanitizeInput(p.subgroup)}` : "";
        const inactive =
          p.active === false
            ? '<span style="color:var(--danger);font-size:.65rem">(Inactivo)</span>'
            : "";
        const on = p.active !== false;
        return `
        <div class="product-manage-item">
          ${picture}
          <div class="product-manage-info">
            <div class="product-manage-name">
              ${Utils.sanitizeInput(p.name)} ${p.favorite ? '<i class="ic ic-star" style="color:#eab308"></i>' : ""} ${inactive}
            </div>
            <div class="product-manage-meta">
              ${Utils.formatCurrency(p.price)}${portion}${variants}${sub}
            </div>
          </div>
          <div style="display:flex;gap:.2rem">
            <button class="btn btn-outline btn-sm" onclick="app.toggleProductActive('${p.id}')"
              title="${on ? "Pausar: deja de salir en Vender" : "Activar: vuelve a salir en Vender"}"
              aria-label="${on ? "Pausar producto (deja de salir en Vender)" : "Activar producto (vuelve a salir en Vender)"}">
              <i class="ic ic-${on ? "pause" : "play"}"></i> ${on ? "Pausar" : "Activar"}
            </button>
            <button class="icon-btn" onclick="app.editProduct('${p.id}')" title="Editar">
              <i class="ic ic-pencil"></i>
            </button>
            <button class="icon-btn danger" onclick="app.deleteProduct('${p.id}')" title="Eliminar">
              <i class="ic ic-trash-2"></i>
            </button>
          </div>
        </div>`;
      })
      .join("");
  },

  renderInventory() {
    const c = document.getElementById("inventoryGrid");
    const qi = document.getElementById("inventorySearch");
    const nq = this.normText(qi ? qi.value : "").trim();
    const all = this.inventoryProducts();
    const found = all.filter((p) => !nq || this.normText(p.name).includes(nq));
    const ip = this.listPage("inventory", nq, found);
    this.bindInventory(c);
    /* Si la lista es la misma (solo cambió el stock) se actualizan los números en su sitio: el campo
       donde se está escribiendo no se vuelve a crear y no pierde el foco ni el teclado */
    const sig = JSON.stringify(
      ip.length
        ? [found.length, ...ip.map((p) => [p.id, p.name, p.price, this.emojiOf(p), String(p.image || "").length, String(p.image || "").slice(-24)])]
        : [nq, all.length],
    );
    if (c._sig !== sig) {
      const a = document.activeElement;
      const keep =
        a && c.contains(a) && a.classList.contains("inv-qty")
          ? a.closest(".inventory-item").dataset.pid
          : null;
      c._sig = sig;
      c.innerHTML = ip.length
        ? ip
            .map((p) => {
              const name = Utils.sanitizeInput(p.name);
              return `<div class="inventory-item" data-pid="${Utils.sanitizeInput(p.id)}">
              <div class="inv-top">
                ${Utils.imgSrc(p.image) ? `<img class="inv-pic" src="${p.image}" alt="" loading="lazy" decoding="async">` : `<span class="inv-pic">${Utils.iconHTML(this.emojiOf(p))}</span>`}
                <div class="inv-info"><h4 title="${name}">${name}</h4><p class="num">${Utils.formatCurrency(p.price)}</p></div>
                <button type="button" class="icon-btn" data-act="edit" title="Editar" aria-label="Editar ${name}"><i class="ic ic-pencil"></i></button>
                <button type="button" class="icon-btn danger" data-act="del" title="Eliminar" aria-label="Eliminar ${name}"><i class="ic ic-trash-2"></i></button>
              </div>
              <div class="inv-entry">
                <span class="inv-stock"></span>
                <div class="inv-step">
                  <button type="button" class="qty-btn" data-act="less" aria-label="Agregar uno menos de ${name}"><i class="ic ic-minus"></i></button>
                  <input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="5" autocomplete="off" class="inv-qty" placeholder="0" aria-label="Cantidad a agregar de ${name}" />
                  <button type="button" class="qty-btn" data-act="more" aria-label="Agregar uno más de ${name}"><i class="ic ic-plus"></i></button>
                </div>
              </div>
            </div>`;
            })
            .join("") + this.moreButton("inventory", found.length)
        : `<div class="empty-state" style="grid-column:1/-1">${
            all.length
              ? '<i class="ic ic-search"></i><p>Ningún producto coincide</p>'
              : '<i class="ic ic-package-open"></i><p>Sin inventario</p>'
          }</div>`;
      if (keep) {
        const row = Array.from(c.children).find((x) => x.dataset.pid === keep);
        if (row) row.querySelector(".inv-qty").focus({ preventScroll: true });
      }
    }
    ip.forEach((p) => this.paintEntryRow(p.id));
    this.paintRawEntry();
    this.paintEntryBar();
  },

  /* Un solo manejador para toda la lista: los ids viajan en data-* */
  bindInventory(c) {
    if (c.dataset.bound) return;
    c.dataset.bound = "1";
    const pidOf = (el) => {
      const row = el.closest(".inventory-item");
      return row ? row.dataset.pid : null;
    };
    c.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-act]");
      const pid = b && pidOf(b);
      if (!pid) return;
      const cur = this.entryQty().get(pid) || 0;
      if (b.dataset.act === "more") this.setEntryQty(pid, cur + 1);
      else if (b.dataset.act === "less") this.setEntryQty(pid, cur - 1);
      else if (b.dataset.act === "edit") this.editProduct(pid);
      else if (b.dataset.act === "del") this.deleteProduct(pid);
    });
    /* Solo dígitos: no hay forma de escribir una cantidad negativa */
    c.addEventListener("input", (ev) => {
      if (!ev.target.classList.contains("inv-qty")) return;
      this.setEntryQty(pidOf(ev.target), ev.target.value.replace(/\D/g, ""));
    });
  },

  renderStockHistory() {
    const c = document.getElementById("stockHistoryList");
    if (!this.state.stockHistory || this.state.stockHistory.length === 0) {
      c.innerHTML =
        '<div class="empty-state"><i class="ic ic-history"></i><p>Sin movimientos</p></div>';
      return;
    }
    c.innerHTML = this.state.stockHistory
      .slice()
      .reverse()
      .map(
        (h) =>
          `<div class="sale-item"><div class="sale-info"><div class="sale-id">${h.type === "entrada" ? '<i class="ic ic-download"></i> Entrada' : '<i class="ic ic-upload"></i> Salida'}</div><div class="sale-details">${Utils.formatDate(h.timestamp)} - ${Utils.sanitizeInput(h.productName)}${h.supplier ? ` - ${Utils.sanitizeInput(h.supplier)}` : ""}</div></div><div class="sale-amount" style="color:${h.type === "entrada" ? "var(--success)" : "var(--danger)"}">${h.type === "entrada" ? "+" : "-"}${Utils.formatNumber(h.quantity)}</div></div>`,
      )
      .join("");
  },
});
