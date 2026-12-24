/* Facturas: historial, edición, pendientes, tickets y exportación. */

Object.assign(POSApp.prototype, {
  /* Abonos: cuánto de una factura pendiente ya se pagó y cuánto falta. El dinero de un abono entra
     a la caja el día del abono; al cobrar el saldo solo se cuenta lo que falta (no se duplica). */
  saleAbonado(s) {
    return Math.max(0, Math.min(+s.abonado || 0, +s.total || 0));
  },

  saleSaldo(s) {
    return Math.max(0, (+s.total || 0) - this.saleAbonado(s));
  },

  saleCash(s) {
    const due = this.saleSaldo(s);
    if (s.paymentMethod === "efectivo") return due;
    if (s.paymentMethod === "mixto")
      return Math.max(0, due - (s.mixtoTransferencia || 0));
    return 0;
  },

  saleTransfer(s) {
    return this.saleSaldo(s) - this.saleCash(s);
  },

  abonoCash(a) {
    const m = +a.monto || 0;
    if (a.paymentMethod === "efectivo") return m;
    if (a.paymentMethod === "mixto")
      return Math.max(0, Math.min(m, +a.mixtoEfectivo || 0));
    return 0;
  },

  abonoTransfer(a) {
    return (+a.monto || 0) - this.abonoCash(a);
  },

  /* Domicilio de una venta (0 si no lleva). Ya está incluido en s.total. */
  saleDelivery(s) {
    return Math.max(0, +(s && s.delivery && s.delivery.fee) || 0);
  },

  /* Domicilios de las ventas cobradas hoy (desde el último cierre) */
  deliveryTotal() {
    return (this.state.sales || []).reduce((t, s) => t + this.saleDelivery(s), 0);
  },

  /* Etiqueta de cómo se pagó: icono + palabra (el color solo refuerza) */
  payTag(s) {
    const [cls, icon, text] =
      s.status !== "pagado"
        ? ["pending", "clock", "Pendiente"]
        : {
            transferencia: ["transfer", "smartphone", "Transferencia"],
            mixto: ["mixed", "arrow-left-right", "Mixto"],
          }[s.paymentMethod] || ["cash", "banknote", "Efectivo"];
    return `<span class="pay-tag ${cls}"><i class="ic ic-${icon}" aria-hidden="true"></i>${text}</span>`;
  },

  deliveryTag(s) {
    return this.saleDelivery(s)
      ? '<span class="pay-tag"><i class="ic ic-map-pin" aria-hidden="true"></i>Domicilio</span>'
      : "";
  },

  saleNumberText(s) {
    return s.number ? String(s.number).padStart(6, "0") : "sin número";
  },

  /* Nombre que se muestra de una venta: el que se escribió para la factura o, si no, el cliente */
  saleName(s) {
    return (s && (s.invoiceName || s.customer)) || "Cliente";
  },

  /* Cobrar un pendiente (fiado): pregunta cómo pagó para que la caja cuadre. Si ya tiene abonos,
     se cobra solo el saldo. */
  markAsPaid(sid) {
    const s = this.state.pendingSales.find((x) => x.id === sid);
    if (!s) return;
    this._payPendingId = sid;
    const ab = this.saleAbonado(s);
    document.getElementById("payPendingInfo").innerHTML =
      `<div class="done-meta">${Utils.sanitizeInput(s.customer || "")} · Factura ${Utils.sanitizeInput(this.saleNumberText(s))}</div>
       <div class="done-total num">${Utils.formatCurrency(this.saleSaldo(s))}</div>${
         ab
           ? `<div class="done-ask">Total ${Utils.formatCurrency(s.total)} · ya abonó ${Utils.formatCurrency(ab)}</div>`
           : ""
       }`;
    const box = document.getElementById("payPendingMethods");
    const pick = (m) => {
      this._payPendingMethod = m;
      box
        .querySelectorAll(".payment-method")
        .forEach((x) => x.classList.toggle("active", x.dataset.method === m));
      document.getElementById("payPendingMixto").style.display =
        m === "mixto" ? "" : "none";
    };
    box.onclick = (e) => {
      const el = e.target.closest(".payment-method");
      if (el) pick(el.dataset.method);
    };
    pick("efectivo");
    document.getElementById("payPendingCash").value = "";
    this.showModal("payPendingModal");
  },

  confirmPendingPaid() {
    const idx = this.state.pendingSales.findIndex(
      (x) => x.id === this._payPendingId,
    );
    if (idx === -1) {
      this.hideModal("payPendingModal");
      return;
    }
    const s = this.state.pendingSales[idx];
    const pm = this._payPendingMethod || "efectivo";
    const saldo = this.saleSaldo(s);
    if (pm === "mixto") {
      const cash = Utils.parseFormattedNumber(
        document.getElementById("payPendingCash").value,
      );
      if (!(cash > 0) || cash >= saldo) {
        Toast.error("En pago mixto, el efectivo debe ser mayor que 0 y menor que lo que se cobra");
        return;
      }
      s.mixtoEfectivo = cash;
      s.mixtoTransferencia = saldo - cash;
    } else {
      s.mixtoEfectivo = 0;
      s.mixtoTransferencia = 0;
    }
    s.paymentMethod = pm;
    s.cashReceived = pm === "efectivo" ? saldo : 0;
    s.change = 0;
    s.status = "pagado";
    s.timestamp = Utils.now();
    this.state.sales.push(s);
    this.state.pendingSales.splice(idx, 1);
    this.hideModal("payPendingModal");
    this.saveState();
    if (this.playSaleSound) this.playSaleSound();
    this.render();
    this.logActivity(`Cobrada (${pm}): ${Utils.formatCurrency(saldo)}`);
    Toast.success("Cobrada");
  },

  requestEditSale(sid, isPending) {
    if (this.currentRole !== "admin") {
      Toast.error("Solo admin");
      return;
    }
    /* Ya entraste como administrador: se abre directo, sin pedir la contraseña */
    this.openEditSaleModal(sid, isPending);
  },

  openEditSaleModal(sid, isPending) {
    const s = isPending
      ? this.state.pendingSales.find((x) => x.id === sid)
      : this.state.sales.find((x) => x.id === sid);
    if (!s) return;
    document.getElementById("editSaleId").value = sid;
    const cs = document.getElementById("editSaleClient");
    cs.innerHTML =
      '<option value="">General</option>' +
      this.state.clients
        .map(
          (c) =>
            `<option value="${c.id}">${Utils.sanitizeInput(c.name)}</option>`,
        )
        .join("");
    cs.value = s.clientId || "";
    document.getElementById("editSalePaymentMethod").value = s.paymentMethod;
    document.getElementById("editSaleStatus").value = s.status;
    this.state.editSaleTempItems = JSON.parse(JSON.stringify(s.items));
    this.state.editSaleIsPending = isPending;
    /* El descuento se recalcula con el tipo que tenía (% o pesos) si cambian los productos */
    this.state.editSaleDiscountType =
      s.discountType && s.discountType !== "none"
        ? s.discountType
        : s.discount
          ? "fixed"
          : "none";
    this.state.editSaleDiscountValue =
      s.discountType && s.discountType !== "none"
        ? s.discountValue || 0
        : s.discount || 0;
    const fee = this.saleDelivery(s);
    document.getElementById("editDeliveryOn").checked = !!s.delivery;
    document.getElementById("editDeliveryFields").hidden = !s.delivery;
    document.getElementById("editDeliveryFee").value = fee ? Utils.formatNumber(fee) : "";
    document.getElementById("editDeliveryAddress").value = (s.delivery && s.delivery.address) || "";
    this.renderEditSaleProducts();
    this.renderEditSaleAddProductSelect();
    this.updateEditSaleTotal();
    this.showModal("editSaleModal");
  },

  renderEditSaleProducts() {
    const c = document.getElementById("editSaleProductsList");
    if (this.state.editSaleTempItems.length === 0) {
      c.innerHTML =
        '<p style="font-size:.8rem;color:var(--tx2)">Sin productos</p>';
      return;
    }
    c.innerHTML = this.state.editSaleTempItems
      .map(
        (i, idx) =>
          `<div
              style="display:flex;
              align-items:center;
              gap:.4rem;
              padding:.4rem;
              background:var(--bg3);
              border-radius:var(--rs);
              margin-bottom:.3rem">
            <span style="font-size:1.1rem;color:var(--tx2)">${Utils.iconHTML(i.emoji)}</span><div
                style="flex:1;min-width:0;font-size:.75rem">
            <strong
                style="display:block;
              white-space:nowrap;
              overflow:hidden;
              text-overflow:ellipsis">${Utils.sanitizeInput(i.name)}</strong><span style="color:var(--tx2)">${Utils.formatCurrency(i.price)}</span></div><input type="text" class="form-input money-input" value="${Utils.formatNumber(i.quantity)}" onchange="app.updateEditSaleItemQty(${idx},this.value)"
                style="width:60px;min-height:36px;padding:.3rem;font-size:.8rem"><button class="icon-btn danger"
                onclick="app.removeEditSaleItem(${idx})"><i class="ic ic-trash-2"></i></button></div>`,
      )
      .join("");
    setTimeout(() => setupMoneyInputs(), 50);
  },

  renderEditSaleAddProductSelect() {
    document.getElementById("editSaleAddProduct").innerHTML =
      '<option value="">Seleccionar...</option>' +
      this.state.products
        .filter((p) => p.active !== false)
        .map(
          (p) =>
            `<option value="${p.id}">${Utils.sanitizeInput(p.name)} - ${Utils.formatCurrency(p.price)}</option>`,
        )
        .join("");
  },

  addProductToEditSale() {
    const pid = document.getElementById("editSaleAddProduct").value;
    if (!pid) {
      Toast.warning("Selecciona");
      return;
    }
    const p = this.state.products.find((x) => x.id === pid);
    if (!p) return;
    if (p.hasVariants && p.variants.length > 0) this.showEditVariantModal(p);
    else {
      this.state.editSaleTempItems.push({
        cartKey: `${pid}-${Utils.now()}`,
        productId: p.id,
        variantId: null,
        name: p.name,
        price: p.price,
        quantity: 1,
        emoji: this.emojiOf(p),
        ...this.chickenFields(p),
      });
      this.renderEditSaleProducts();
      this.updateEditSaleTotal();
      Toast.success("Agregado");
      if (navigator.vibrate)
        try {
          navigator.vibrate(12);
        } catch (e) {}
    }
  },

  showEditVariantModal(p) {
    document.getElementById("editVariantModal")?.remove();
    const c = document.createElement("div");
    c.className = "modal-overlay";
    c.id = "editVariantModal";
    c.innerHTML = `<div class="modal"><div class="modal-header"><h3 class="modal-title">${Utils.sanitizeInput(p.name)}</h3>
      <button
        class="modal-close"
        aria-label="Cerrar"
        onclick="document.getElementById('editVariantModal').remove()">&times;</button></div>
      <div class="variant-options">${p.variants.map((v) => `<div class="variant-option" onclick="app.addVariantToEditSale('${p.id}','${v.id}')"><div class="variant-emoji">${Utils.iconHTML(v.emoji || "ic:utensils")}</div><div class="variant-option-info"><div class="variant-option-name">${Utils.sanitizeInput(v.name)}</div><div class="variant-option-price">${Utils.formatCurrency(p.price + v.price)}</div></div></div>`).join("")}</div></div>`;
    document.body.appendChild(c);
    setTimeout(() => c.classList.add("active"), 10);
    c.addEventListener("click", (e) => {
      if (e.target === c) c.remove();
    });
  },

  addVariantToEditSale(pid, vid) {
    const p = this.state.products.find((x) => x.id === pid),
      v = p && (p.variants || []).find((x) => x.id === vid);
    if (!p || !v) return;
    this.state.editSaleTempItems.push({
      cartKey: `${pid}-${vid}-${Utils.now()}`,
      productId: p.id,
      variantId: v.id,
      name: `${p.name} - ${v.name}`,
      price: p.price + v.price,
      quantity: 1,
      emoji: v.emoji || this.emojiOf(p),
      ...this.chickenFields(p),
    });
    const m = document.getElementById("editVariantModal");
    if (m) m.remove();
    this.renderEditSaleProducts();
    this.updateEditSaleTotal();
    Toast.success("Agregada");
  },

  updateEditSaleItemQty(idx, val) {
    const q = Utils.parseFormattedNumber(val);
    if (q > 0 && this.state.editSaleTempItems[idx]) {
      this.state.editSaleTempItems[idx].quantity = q;
      this.updateEditSaleTotal();
    }
  },

  removeEditSaleItem(idx) {
    this.state.editSaleTempItems.splice(idx, 1);
    this.renderEditSaleProducts();
    this.updateEditSaleTotal();
  },

  getEditSaleSubtotal() {
    return this.state.editSaleTempItems.reduce(
      (s, i) => s + i.price * i.quantity,
      0,
    );
  },

  getEditSaleDiscount() {
    const sub = this.getEditSaleSubtotal();
    const v = this.state.editSaleDiscountValue || 0;
    if (this.state.editSaleDiscountType === "percent")
      return Math.min(sub, sub * (v / 100));
    if (this.state.editSaleDiscountType === "fixed") return Math.min(sub, v);
    return 0;
  },

  /* null = sin domicilio */
  getEditSaleDelivery() {
    if (!document.getElementById("editDeliveryOn").checked) return null;
    return {
      fee: Math.max(
        0,
        Utils.parseFormattedNumber(document.getElementById("editDeliveryFee").value),
      ),
      address: document
        .getElementById("editDeliveryAddress")
        .value.trim()
        .replace(/\s+/g, " ")
        .slice(0, 120),
    };
  },

  toggleEditDelivery() {
    const on = document.getElementById("editDeliveryOn").checked;
    document.getElementById("editDeliveryFields").hidden = !on;
    if (on && !document.getElementById("editDeliveryFee").value)
      document.getElementById("editDeliveryFee").focus();
    this.updateEditSaleTotal();
  },

  /* El descuento no toca el domicilio: se suma al final, igual que al cobrar */
  getEditSaleTotal() {
    const d = this.getEditSaleDelivery();
    return (
      Math.max(0, this.getEditSaleSubtotal() - this.getEditSaleDiscount()) +
      (d ? d.fee : 0)
    );
  },

  updateEditSaleTotal() {
    document.getElementById("editSaleTotalDisplay").textContent =
      Utils.formatCurrency(this.getEditSaleTotal());
  },

  saveEditedSale() {
    const sid = document.getElementById("editSaleId").value;
    const cid = document.getElementById("editSaleClient").value;
    const pm = document.getElementById("editSalePaymentMethod").value;
    const st = document.getElementById("editSaleStatus").value;
    if (this.state.editSaleTempItems.length === 0) {
      Toast.error("Productos");
      return;
    }
    const delivery = this.getEditSaleDelivery();
    if (delivery && !(delivery.fee > 0)) {
      Toast.error("Escribe el valor del domicilio o desactívalo");
      document.getElementById("editDeliveryFee").focus();
      return;
    }
    const total = this.getEditSaleTotal();
    const prior = (this.state.editSaleIsPending ? this.state.pendingSales : this.state.sales).find((x) => x.id === sid);
    if (prior && (+prior.abonado || 0) > total + 0.5) {
      Toast.error(`Esta factura ya tiene ${Utils.formatCurrency(+prior.abonado)} abonados: el total no puede ser menor`);
      return;
    }
    const upd = (s) => {
      s.clientId = cid;
      s.customer =
        this.state.clients.find((c) => c.id === cid)?.name || "Cliente";
      this.applySaleInventory(s.items, 1);
      s.items = [...this.state.editSaleTempItems];
      this.applySaleInventory(s.items, -1);
      s.total = total;
      s.discount = this.getEditSaleDiscount();
      s.discountType = this.state.editSaleDiscountType || "none";
      s.discountValue = this.state.editSaleDiscountValue || 0;
      if (delivery) s.delivery = delivery;
      else delete s.delivery;
      s.paymentMethod = pm;
      s.status = st;
      /* Mantener el reparto del pago coherente con el nuevo total/método (cuadre de caja) */
      if (pm === "mixto") {
        s.mixtoEfectivo = Math.min(+s.mixtoEfectivo || 0, total);
        s.mixtoTransferencia = total - s.mixtoEfectivo;
      } else {
        s.mixtoEfectivo = 0;
        s.mixtoTransferencia = 0;
      }
      if (pm === "efectivo" && s.cashReceived)
        s.change = Math.max(0, s.cashReceived - total);
      else s.change = 0;
    };
    if (st === "pendiente" && !this.state.clients.some((c) => c.id === cid)) {
      Toast.error("Una venta pendiente necesita un cliente registrado");
      return;
    }
    if (this.state.editSaleIsPending) {
      const s = this.state.pendingSales.find((x) => x.id === sid);
      if (s) {
        upd(s);
        if (st === "pagado") {
          s.timestamp = Utils.now();
          this.state.sales.push(s);
          this.state.pendingSales = this.state.pendingSales.filter(
            (x) => x.id !== sid,
          );
        }
      }
    } else {
      const s = this.state.sales.find((x) => x.id === sid);
      if (s) {
        upd(s);
        if (st === "pendiente") {
          this.state.pendingSales.push(s);
          this.state.sales = this.state.sales.filter((x) => x.id !== sid);
        }
      }
    }
    this.hideModal("editSaleModal");
    this.saveState();
    this.render();
    this.logActivity("Editada");
    Toast.success("Actualizada");
  },

  showSaleDetail(sid, isPending) {
    const s = isPending
      ? this.state.pendingSales.find((x) => x.id === sid)
      : this.state.sales.find((x) => x.id === sid);
    if (!s) return;
    this.currentSaleDetail = s;
    this.currentSaleIsPending = !!isPending;
    const c = document.getElementById("saleDetailContent");
    c.innerHTML = `<div
        style="background:var(--bg3);
        padding:.75rem;
        border-radius:var(--rs);
        margin-bottom:.6rem">
      <div
        style="font-size:.7rem;color:var(--tx2)">Cliente</div>
      <div
        style="font-size:1rem;font-weight:700">${Utils.sanitizeInput(this.saleName(s))}</div>${s.invoiceName && s.invoiceName !== s.customer ? `<div style="font-size:.75rem;color:var(--tx2);margin-top:.15rem">Cliente registrado: ${Utils.sanitizeInput(s.customer || "Cliente")}</div>` : ""}<div style="font-size:.7rem;color:var(--tx2);margin-top:.15rem">Factura ${Utils.sanitizeInput(this.saleNumberText(s))}</div><div style="font-size:.7rem;color:var(--tx2);margin-top:.15rem">${Utils.formatDateFull(s.timestamp)}</div>
      </div>
      <div style="margin-bottom:.6rem">
      <div
          style="font-size:.7rem;color:var(--tx2);margin-bottom:.4rem">Productos:</div>${s.items
            .map(
              (i) => `<div
          style="display:flex;
        justify-content:space-between;
        padding:.3rem 0;
        border-bottom:1px solid var(--bd);
        font-size:.8rem">
      <span>${Utils.sanitizeInput(i.name)} × ${Utils.formatNumber(i.quantity)}</span><span style="font-weight:600">${Utils.formatCurrency(i.price * i.quantity)}</span></div>`,
            )
            .join("")}</div>${
            this.saleDelivery(s)
              ? `<div class="sale-line"><span>Subtotal</span><strong class="num">${Utils.formatCurrency(s.items.reduce((t, i) => t + i.price * i.quantity, 0))}</strong></div>`
              : ""
          }${
            s.discount
              ? `<div
          style="background:rgba(16,185,129,.1);
        padding:.4rem;
        border-radius:var(--rs);
        margin-bottom:.4rem;
        font-size:.8rem;
        color:var(--success)">Desc: -${Utils.formatCurrency(s.discount)}</div>`
              : ""
          }${
            this.saleDelivery(s)
              ? `<div class="sale-line"><span><i class="ic ic-map-pin" aria-hidden="true"></i> Domicilio</span><strong class="num">${Utils.formatCurrency(this.saleDelivery(s))}</strong></div>${s.delivery.address ? `<div class="sale-line"><span>Dirección</span><strong>${Utils.sanitizeInput(s.delivery.address)}</strong></div>` : ""}`
              : ""
          }<div
            style="background:var(--bg3);
        padding:.6rem;
        border-radius:var(--rs);
        margin-bottom:.6rem">
      <div
            style="display:flex;
        justify-content:space-between;
        margin-bottom:.2rem;
        font-size:.8rem">
      <span>Método:</span><strong>${s.paymentMethod === "efectivo" ? '<i class="ic ic-banknote"></i> Efectivo' : s.paymentMethod === "transferencia" ? '<i class="ic ic-smartphone"></i> Transferencia' : '<i class="ic ic-arrow-left-right"></i> Mixto'}</strong></div>${
        s.cashReceived
          ? `<div
          style="display:flex;
        justify-content:space-between;
        margin-bottom:.2rem;
        font-size:.8rem">
      <span>Recibido:</span><strong>${Utils.formatCurrency(s.cashReceived)}</strong></div>
      <div
          style="display:flex;justify-content:space-between;font-size:.8rem">
      <span>Cambio:</span><strong
          style="color:var(--success)">${Utils.formatCurrency(s.change || 0)}</strong></div>`
          : ""
      }${s.notes ? `<div style="margin-top:.4rem;font-size:.75rem;color:var(--tx2)"><strong>Notas:</strong> ${Utils.sanitizeInput(s.notes)}</div>` : ""}</div>
      <div
          style="background:var(--bg3);
        padding:.85rem 1rem;
        border-radius:var(--r);
        display:flex;align-items:baseline;justify-content:space-between">
      <div
          style="font-size:.9rem;color:var(--tx2)">Total</div>
      <div class="num"
          style="font-size:1.75rem;font-weight:600;letter-spacing:-.04em">${Utils.formatCurrency(s.total)}</div>
      </div>${
        this.saleAbonado(s)
          ? `<div style="margin-top:.4rem;font-size:.8rem;color:var(--tx2);text-align:center">Abonado antes: <strong>${Utils.formatCurrency(this.saleAbonado(s))}</strong>${s.status === "pagado" ? "" : ` · Saldo: <strong>${Utils.formatCurrency(this.saleSaldo(s))}</strong>`}</div>`
          : ""
      }
      <div
          style="text-align:center;margin-top:.4rem">
      <span class="status-badge status-${s.status === "pagado" ? "paid" : "pending"}">${s.status === "pagado" ? '<i class="ic ic-circle-check"></i> Pagado' : '<i class="ic ic-hourglass"></i> Pendiente'}</span></div>`;
    this.showModal("saleDetailModal");
  },

  showAllSales() {
    const q = document.getElementById("allSalesSearch");
    if (q) q.value = "";
    this.renderAllSales();
    this.showModal("allSalesModal");
  },

  /* ¿La venta coincide con lo buscado? Nombre en la factura, cliente o número (sin tildes) */
  saleMatches(s, nq) {
    if (!nq) return true;
    const num = s.number ? String(s.number) : "";
    return [s.invoiceName, s.customer, num, num ? this.saleNumberText(s) : ""].some((v) =>
      this.normText(v).includes(nq),
    );
  },

  renderAllSales() {
    const c = document.getElementById("allSalesList");
    const qi = document.getElementById("allSalesSearch");
    const nq = this.normText(qi ? qi.value : "").trim();
    const all = [...this.state.sales].reverse().filter((s) => this.saleMatches(s, nq));
    if (all.length === 0) {
      c.innerHTML = nq
        ? '<div class="empty-state"><i class="ic ic-search"></i><p>Ninguna venta coincide</p></div>'
        : '<div class="empty-state"><i class="ic ic-receipt"></i><p>Sin ventas</p></div>';
    } else {
      c.innerHTML = all
        .map(
          (s) =>
            `<div
                class="sale-item"
                style="flex-wrap:wrap">
              <div
                class="sale-info"
                style="flex:1;min-width:0">
              <div class="sale-id">${Utils.sanitizeInput(this.saleName(s))}</div><div class="sale-tags">${this.payTag(s)}${this.deliveryTag(s)}</div><div class="sale-details">${Utils.formatDate(s.timestamp)} • ${Utils.formatNumber(s.items.length)} items</div><div style="font-size:.65rem;color:var(--tx2);margin-top:.15rem">${s.items
                .slice(0, 2)
                .map((i) => `${Utils.sanitizeInput(i.name)}×${i.quantity}`)
                .join(", ")}</div>
                </div>
                <div
                  style="display:flex;flex-direction:column;align-items:flex-end;gap:.25rem">
                <div class="sale-amount">${Utils.formatCurrency(s.total)}</div>
                <div
                    style="display:flex;gap:.25rem">
                <button class="btn btn-outline btn-sm"
                  onclick="app.showSaleDetail('${Utils.sanitizeInput(s.id)}',false)" style="min-height:32px" aria-label="Ver venta"><i class="ic ic-eye"></i></button>${this.currentRole === "admin" ? `<button class="btn btn-primary btn-sm" onclick="app.requestEditSale('${Utils.sanitizeInput(s.id)}',false)" style="min-height:32px" aria-label="Editar venta"><i class="ic ic-pencil"></i></button><button class="btn btn-danger btn-sm" onclick="app.requestDeleteSale('${Utils.sanitizeInput(s.id)}',false)" style="min-height:32px" title="Eliminar factura" aria-label="Eliminar factura"><i class="ic ic-trash-2"></i></button>` : ""}</div></div></div>`,
        )
        .join("");
    }
  },

  printAllSales() {
    const all = [...this.state.sales].reverse();
    const m = (n) => Utils.formatCurrency(n);
    const metodo = (p) =>
      ({ efectivo: "Efectivo", transferencia: "Transferencia", mixto: "Mixto" })[p] || p;
    const body = `<table><thead><tr><th>Hora</th><th>Cliente</th><th class="r">Productos</th><th>Método</th><th class="r">Total</th></tr></thead>
<tbody>${all.map((s) => `<tr><td>${Utils.formatDate(s.timestamp)}</td><td>${Utils.sanitizeInput(this.saleName(s))}</td><td class="r">${s.items.length}</td><td>${metodo(s.paymentMethod)}</td><td class="r">${m(s.total)}</td></tr>`).join("") || '<tr><td colspan="5">Sin ventas</td></tr>'}</tbody></table>
<div class="tot"><span>Total</span><b>${m(all.reduce((t, s) => t + s.total, 0))}</b></div>`;
    this.openReportWindow(
      this.reportDoc(
        "Ventas",
        new Date().toLocaleString("es-CO"),
        body,
      ),
    );
  },

  exportSalesCSV() {
    const rows = [["Fecha", "Cliente", "Items", "Metodo", "Total", "Domicilio"]];
    [...this.state.sales]
      .reverse()
      .forEach((s) =>
        rows.push([
          new Date(s.timestamp).toLocaleString("es-CO"),
          this.saleName(s),
          s.items.length,
          s.paymentMethod,
          s.total,
          this.saleDelivery(s),
        ]),
      );
    Utils.downloadCSV(`ventas_${Utils.localDate()}.csv`, rows);
    Toast.success("CSV exportado");
  },

  renderRecentSales() {
    const c = document.getElementById("recentSalesList");
    const r = this.state.sales.slice(-5).reverse();
    if (r.length === 0) {
      c.innerHTML =
        '<div class="empty-state"><i class="ic ic-receipt"></i><p>Sin ventas</p></div>';
      return;
    }
    c.innerHTML = r
      .map(
        (s) =>
          `<div class="sale-item"><div class="sale-info"><div class="sale-id">${Utils.sanitizeInput(this.saleName(s))}</div><div class="sale-details">${Utils.formatDate(s.timestamp)} • ${Utils.formatNumber(s.items.length)} items <span class="status-badge status-${s.status === "pagado" ? "paid" : "pending"}">${s.status === "pagado" ? "Pagado" : "Pendiente"}</span></div></div><div class="sale-amount">${Utils.formatCurrency(s.total)}</div></div>`,
      )
      .join("");
  },

  /* ---------- pendientes agrupados por cliente ---------- */

  /* Una entrada por persona: facturas (de la más vieja a la más nueva) y lo que debe en total */
  debtGroups() {
    const map = new Map();
    (this.state.pendingSales || []).forEach((s) => {
      const key = s.clientId
        ? "c:" + s.clientId
        : "n:" + String(s.customer || "Cliente").trim().toLowerCase();
      let g = map.get(key);
      if (!g) {
        const cl = s.clientId
          ? (this.state.clients || []).find((c) => c.id === s.clientId)
          : null;
        g = {
          key,
          clientId: s.clientId || null,
          name: (cl && cl.name) || s.customer || "Cliente",
          phone: (cl && cl.phone) || "",
          sales: [],
          debt: 0,
        };
        map.set(key, g);
      }
      g.sales.push(s);
      g.debt += this.saleSaldo(s);
    });
    const byOldest = (a, b) =>
      (a.timestamp || 0) - (b.timestamp || 0) ||
      (parseInt(a.number, 10) || 0) - (parseInt(b.number, 10) || 0);
    const list = Array.from(map.values());
    list.forEach((g) => g.sales.sort(byOldest));
    return list.sort((a, b) => b.debt - a.debt);
  },

  renderPendingSales() {
    const c = document.getElementById("pendingSalesList");
    if (!c) return;
    const groups = this.debtGroups();
    if (groups.length === 0) {
      c.innerHTML =
        '<div class="empty-state"><i class="ic ic-clock"></i><p>Sin pendientes</p></div>';
      c.onclick = null;
      return;
    }
    const esc = Utils.sanitizeInput;
    const cur = (n) => Utils.formatCurrency(n);
    const admin = this.currentRole === "admin";
    const open = this._debtOpen || (this._debtOpen = new Set());
    const total = groups.reduce((t, g) => t + g.debt, 0);
    const word = (n, one, many) => `${Utils.formatNumber(n)} ${n === 1 ? one : many}`;
    c.innerHTML =
      `<div class="debt-summary">${word(groups.length, "cliente debe", "clientes deben")} <b class="num">${cur(total)}</b></div>` +
      groups
        .map((g) => {
          const isOpen = open.has(g.key);
          const rows = g.sales
            .map((s) => {
              const ab = this.saleAbonado(s);
              return `<div class="debt-row">
                <button type="button" class="debt-row-info" data-act="detail" data-id="${esc(s.id)}">
                  <b>Factura ${esc(this.saleNumberText(s))}</b>
                  <small>${Utils.formatDate(s.timestamp)} · ${word(s.items.length, "producto", "productos")}</small>
                </button>
                <div class="debt-row-amt num">${cur(this.saleSaldo(s))}${ab ? `<small>de ${cur(s.total)}</small>` : ""}</div>
                <div class="debt-row-actions">
                  <button type="button" class="btn btn-success btn-sm" data-act="pay" data-id="${esc(s.id)}" title="Cobrar esta factura"><i class="ic ic-check"></i> Cobrar</button>
                  ${admin ? `<button type="button" class="icon-btn" data-act="edit" data-id="${esc(s.id)}" title="Editar factura" aria-label="Editar factura"><i class="ic ic-pencil"></i></button><button type="button" class="icon-btn danger" data-act="del" data-id="${esc(s.id)}" title="Eliminar factura" aria-label="Eliminar factura"><i class="ic ic-trash-2"></i></button>` : ""}
                </div>
              </div>`;
            })
            .join("");
          return `<div class="debt-card${isOpen ? " open" : ""}" data-key="${esc(g.key)}">
            <button type="button" class="debt-head" data-act="toggle" aria-expanded="${isOpen}">
              <span class="debt-avatar" aria-hidden="true">${esc(String(g.name).trim().charAt(0).toUpperCase() || "?")}</span>
              <span class="debt-who"><b>${esc(g.name)}</b><small>${word(g.sales.length, "factura", "facturas")}${g.phone ? " · " + esc(g.phone) : ""}</small></span>
              <span class="debt-total num">${cur(g.debt)}</span>
              <i class="ic ic-chevron-down debt-chev" aria-hidden="true"></i>
            </button>
            <div class="debt-body"${isOpen ? "" : " hidden"}>
              ${
                admin && g.clientId
                  ? `<button type="button" class="btn btn-primary btn-block btn-sm debt-abonar" data-act="abonar"><i class="ic ic-coins"></i> Abonar</button>`
                  : ""
              }
              ${rows}
            </div>
          </div>`;
        })
        .join("");
    /* Un solo manejador para toda la lista: los ids viajan en data-* (nada se mete dentro de onclick) */
    c.onclick = (ev) => {
      const el = ev.target.closest("[data-act]");
      if (!el || !c.contains(el)) return;
      const card = el.closest(".debt-card");
      const id = el.dataset.id;
      switch (el.dataset.act) {
        case "toggle":
          if (card) {
            const k = card.dataset.key;
            if (open.has(k)) open.delete(k);
            else open.add(k);
            this.renderPendingSales();
          }
          break;
        case "abonar":
          if (card) this.openAbono(card.dataset.key);
          break;
        case "pay":
          this.markAsPaid(id);
          break;
        case "edit":
          this.requestEditSale(id, true);
          break;
        case "del":
          this.requestDeleteSale(id, true);
          break;
        case "detail":
          this.showSaleDetail(id, true);
          break;
      }
    };
  },

  /* ---------- abonos (pago parcial de una deuda) ---------- */

  /* Reparte un abono entre las facturas pendientes del cliente: primero la más vieja */
  abonoPlan(clientId, monto) {
    const sales = (this.state.pendingSales || [])
      .filter((s) => s.clientId === clientId)
      .sort(
        (a, b) =>
          (a.timestamp || 0) - (b.timestamp || 0) ||
          (parseInt(a.number, 10) || 0) - (parseInt(b.number, 10) || 0),
      );
    let rest = Math.max(0, +monto || 0);
    const plan = [];
    let debt = 0;
    sales.forEach((s) => {
      const saldo = this.saleSaldo(s);
      debt += saldo;
      if (rest <= 0 || saldo <= 0) return;
      const take = Math.min(rest, saldo);
      plan.push({ sale: s, take, closes: take >= saldo - 0.5 });
      rest -= take;
    });
    return { plan, rest, debt };
  },

  openAbono(key) {
    if (this.currentRole !== "admin") {
      Toast.error("Solo el administrador registra abonos");
      return;
    }
    const g = this.debtGroups().find((x) => x.key === key);
    if (!g || !g.clientId) {
      Toast.error("Esta deuda no tiene un cliente registrado: cobra cada factura por separado");
      return;
    }
    this._abonoGroup = { key: g.key, clientId: g.clientId, name: g.name };
    document.getElementById("abonoInfo").innerHTML =
      `<div class="done-meta">${Utils.sanitizeInput(g.name)}</div>
       <div class="done-total num">${Utils.formatCurrency(g.debt)}</div>
       <div class="done-ask">${g.sales.length === 1 ? "1 factura" : g.sales.length + " facturas"} pendientes</div>`;
    document.getElementById("abonoAmount").value = "";
    document.getElementById("abonoCash").value = "";
    const box = document.getElementById("abonoMethods");
    const pick = (m) => {
      this._abonoMethod = m;
      box
        .querySelectorAll(".payment-method")
        .forEach((x) => x.classList.toggle("active", x.dataset.method === m));
      document.getElementById("abonoMixto").style.display = m === "mixto" ? "" : "none";
      this.updateAbonoPreview();
    };
    box.onclick = (e) => {
      const el = e.target.closest(".payment-method");
      if (el) pick(el.dataset.method);
    };
    pick("efectivo");
    this.showModal("abonoModal");
    setTimeout(() => document.getElementById("abonoAmount").focus(), 120);
  },

  abonoPayAll() {
    const g = this._abonoGroup;
    if (!g) return;
    const { debt } = this.abonoPlan(g.clientId, 0);
    document.getElementById("abonoAmount").value = Utils.formatNumber(Math.round(debt));
    this.updateAbonoPreview();
  },

  /* Valida lo escrito y devuelve el plan; msg = lo que se muestra debajo del monto */
  abonoCheck() {
    const g = this._abonoGroup;
    if (!g) return { ok: false, msg: "" };
    const cur = (n) => Utils.formatCurrency(n);
    const monto = Utils.parseFormattedNumber(document.getElementById("abonoAmount").value);
    const { plan, debt } = this.abonoPlan(g.clientId, monto);
    const pm = this._abonoMethod || "efectivo";
    if (!(monto > 0))
      return { ok: false, monto, pm, plan, msg: "Escribe cuánto abona. Se aplica primero a la factura más vieja." };
    if (monto > debt + 0.5)
      return { ok: false, monto, pm, plan, msg: `<span class="bad">El abono supera la deuda (${cur(debt)}).</span>` };
    let cash = 0;
    if (pm === "mixto") {
      cash = Utils.parseFormattedNumber(document.getElementById("abonoCash").value);
      if (!(cash > 0) || cash >= monto)
        return { ok: false, monto, pm, plan, msg: '<span class="bad">En pago mixto, el efectivo debe ser mayor que 0 y menor que el abono.</span>' };
    }
    const lines = plan
      .map((p) => {
        const left = this.saleSaldo(p.sale) - p.take;
        return `<li>Factura ${Utils.sanitizeInput(this.saleNumberText(p.sale))}: ${p.closes ? "queda pagada" : "queda un saldo de " + cur(left)}</li>`;
      })
      .join("");
    return {
      ok: true,
      monto,
      pm,
      cash,
      plan,
      msg: `<span class="ok">Después del abono debe ${cur(Math.max(0, debt - monto))}</span><ul>${lines}</ul>`,
    };
  },

  updateAbonoPreview() {
    const box = document.getElementById("abonoPreview");
    const btn = document.getElementById("abonoConfirmBtn");
    if (!box || !btn) return;
    const r = this.abonoCheck();
    box.innerHTML = r.msg;
    btn.disabled = !r.ok;
  },

  confirmAbono() {
    if (this.currentRole !== "admin") return;
    const g = this._abonoGroup;
    if (!g) return;
    const r = this.abonoCheck();
    if (!r.ok) {
      Toast.error("Revisa el monto del abono");
      this.updateAbonoPreview();
      return;
    }
    const now = Utils.now();
    const abono = {
      id: Utils.generateId(),
      clientId: g.clientId,
      clientName: String(g.name || "").slice(0, 60),
      monto: r.monto,
      paymentMethod: r.pm,
      mixtoEfectivo: r.pm === "mixto" ? r.cash : 0,
      timestamp: now,
      user: this.currentUserLabel(),
      saleIds: r.plan.map((p) => p.sale.id),
      applied: r.plan.map((p) => ({ id: p.sale.id, m: p.take })),
    };
    let closed = 0;
    r.plan.forEach((p) => {
      const s = p.sale;
      if (p.closes) {
        /* Saldo en 0: pasa a pagada, igual que al cobrarla (confirmPendingPaid) */
        s.abonado = s.total;
        s.paymentMethod = r.pm;
        s.mixtoEfectivo = 0;
        s.mixtoTransferencia = 0;
        s.cashReceived = 0;
        s.change = 0;
        s.status = "pagado";
        s.timestamp = now;
        this.state.sales.push(s);
        this.state.pendingSales = this.state.pendingSales.filter((x) => x.id !== s.id);
        closed++;
      } else {
        s.abonado = this.saleAbonado(s) + p.take;
      }
    });
    if (!Array.isArray(this.state.abonos)) this.state.abonos = [];
    this.state.abonos.push(abono);
    (this._debtOpen || (this._debtOpen = new Set())).add(g.key);
    this.hideModal("abonoModal");
    this.saveState();
    this.render();
    this.logActivity(`Abono de ${Utils.formatCurrency(r.monto)} (${r.pm}) · ${g.name}`);
    Toast.success(
      closed
        ? `Abono registrado: ${closed === 1 ? "1 factura quedó pagada" : closed + " facturas quedaron pagadas"}`
        : "Abono registrado",
    );
  },

  /* ---------- eliminar facturas ---------- */

  requestDeleteSale(sid, isPending) {
    if (this.currentRole !== "admin") {
      Toast.error("Solo el administrador puede eliminar facturas");
      return;
    }
    this.openDeleteSaleModal(sid, !!isPending);
  },

  openDeleteSaleModal(sid, isPending) {
    const list = isPending ? this.state.pendingSales : this.state.sales;
    const s = list.find((x) => x.id === sid);
    if (!s) return;
    this._deleteTarget = { id: sid, isPending };
    const abonado = this.saleAbonado(s);
    const items = s.items
      .map(
        (i) =>
          `${Utils.sanitizeInput(i.name)} × ${Utils.formatNumber(i.quantity)}`,
      )
      .join("<br>");
    document.getElementById("deleteSaleSummary").innerHTML = `
      <div><strong>${Utils.sanitizeInput(s.customer)}</strong>
        ${isPending ? "(pendiente)" : ""}</div>
      <div style="font-size:.75rem;color:var(--tx2)">${Utils.formatDate(s.timestamp)}</div>
      <div style="font-size:.8rem;margin:.4rem 0">${items}</div>
      <div style="font-weight:700;font-size:1.1rem">${Utils.formatCurrency(s.total)}</div>${
        abonado
          ? `<div style="font-size:.75rem;color:var(--tx2);margin-top:.3rem">Ya tiene ${Utils.formatCurrency(abonado)} abonados: ese dinero queda registrado en la caja del día en que se abonó.</div>`
          : ""
      }`;
    document.getElementById("deleteSaleRestore").checked = true;
    this.hideModal("saleDetailModal");
    this.showModal("deleteSaleModal");
  },

  confirmDeleteSale() {
    const t = this._deleteTarget;
    this._deleteTarget = null;
    if (!t || this.currentRole !== "admin") return;
    const key = t.isPending ? "pendingSales" : "sales";
    const idx = this.state[key].findIndex((x) => x.id === t.id);
    if (idx === -1) {
      this.hideModal("deleteSaleModal");
      return;
    }
    const s = this.state[key][idx];
    const restore = document.getElementById("deleteSaleRestore").checked;
    if (restore) this.applySaleInventory(s.items, 1);
    this.state[key].splice(idx, 1);
    this.currentSaleDetail = null;
    this.hideModal("deleteSaleModal");
    const how = restore ? "inventario devuelto" : "inventario sin devolver";
    this.logActivity(
      `Factura eliminada: ${s.customer} ${Utils.formatCurrency(s.total)} (${how})`,
    );
    this.saveState();
    this.render();
    if (document.getElementById("allSalesModal").classList.contains("active"))
      this.renderAllSales();
    Toast.success("Factura eliminada");
  },
});
