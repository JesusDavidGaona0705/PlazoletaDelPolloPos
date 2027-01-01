/* Inventario de pollos: crudos, asados, piezas de broaster fritas, mermas y uso de sobrantes.
   Un pollo crudo se fríe y rinde 9 piezas (PIECES_PER_CHICKEN). */

const POLLO_SOURCES = ["raw", "cooked", "fried"];
/* Qué se puede freír: un pollo entero (9 piezas) o medio pollo, que sale de 4 o de 5 piezas
   (las dos mitades de un pollo suman 9). raw = crudos que gasta cada uno. */
const FRY_KINDS = {
  whole: { raw: 1, pieces: PIECES_PER_CHICKEN, one: "pollo entero", many: "pollos enteros" },
  half4: { raw: 0.5, pieces: 4, one: "medio pollo de 4 piezas", many: "medios pollos de 4 piezas" },
  half5: { raw: 0.5, pieces: PIECES_PER_CHICKEN - 4, one: "medio pollo de 5 piezas", many: "medios pollos de 5 piezas" },
};
/* Cantidad con su unidad: las piezas fritas se cuentan una a una; lo demás, en pollos */
const qtyText = (source, q) =>
  source === "fried"
    ? `${Utils.formatNumber(q)} ${Number(q) === 1 ? "pieza" : "piezas"}`
    : `${Utils.formatChickens(q)} pollos`;

Object.assign(POSApp.prototype, {
  saveGoal() {
    const g = Utils.parseFormattedNumber(
      document.getElementById("dailyGoal").value,
    );
    if (g <= 0) {
      Toast.error("Meta inválida");
      return;
    }
    this.state.dailyGoal = g;
    this.hideModal("goalModal");
    this.saveState();
    this.render();
    Toast.success("Meta actualizada");
  },

  /* Botones «+⅛ +¼ +½ +1 Borrar» de los campos de cantidad de pollos. */
  addQtyChip(id, amount) {
    const input = document.getElementById(id);
    if (!input) return;
    const value = amount === 0 ? 0 : Utils.parseQty(input.value) + amount;
    input.value = Utils.formatQty(value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  },

  openChickenModal() {
    const ch = this.state.chickens;
    /* Lo que se veía al abrir: al guardar solo se aplica lo que la persona cambió */
    this._chOpen = { raw: ch.raw || 0, cooked: ch.cooked || 0, fried: ch.fried || 0 };
    document.getElementById("chickensRaw").value = Utils.formatQty(ch.raw || 0);
    document.getElementById("chickensCooked").value = Utils.formatQty(
      ch.cooked || 0,
    );
    document.getElementById("chickensFried").value = Utils.formatQty(
      ch.fried || 0,
    );
    this.updateChickenTotalPreview();
    this.showModal("chickenModal");
  },

  updateChickenTotalPreview() {
    const r = Utils.parseQty(document.getElementById("chickensRaw").value);
    const c = Utils.parseQty(document.getElementById("chickensCooked").value);
    const f = Utils.parseQty(document.getElementById("chickensFried").value);
    document.getElementById("chickenTotalPreview").textContent =
      Utils.formatChickens(r + c) +
      (f ? ` · ${Utils.formatNumber(f)} piezas fritas` : "");
  },

  saveChickenCount() {
    const r = Utils.parseQty(document.getElementById("chickensRaw").value);
    const c = Utils.parseQty(document.getElementById("chickensCooked").value);
    const f = Utils.parseQty(document.getElementById("chickensFried").value);
    if (r < 0 || c < 0 || f < 0) {
      Toast.error("Valores inválidos");
      return;
    }
    if (Math.abs(f - Math.round(f)) > 1e-9) {
      Toast.error("Las piezas fritas se cuentan una a una (números enteros)");
      return;
    }
    /* Si otra caja vendió o coció mientras tenías la ventana abierta, no se le pisa:
       cada valor cambia solo por la diferencia que tú escribiste. */
    const open = this._chOpen || { raw: r, cooked: c, fried: Math.round(f) };
    const ch = this.state.chickens;
    const apply = (k, typed) => {
      const d = typed - open[k];
      if (Math.abs(d) < 1e-9) return false;
      ch[k] = Math.round(((ch[k] || 0) + d) * 1000) / 1000;
      return true;
    };
    const moved = Math.abs((ch.raw || 0) - open.raw) > 1e-9 || Math.abs((ch.cooked || 0) - open.cooked) > 1e-9 || Math.abs((ch.fried || 0) - open.fried) > 1e-9;
    apply("raw", r);
    apply("cooked", c);
    apply("fried", Math.round(f));
    ch.fried = Math.round(ch.fried || 0);
    if (moved) Toast.info("Otra caja cambió el inventario mientras editabas: se sumó tu ajuste a lo actual");
    this._chOpen = null;
    this.hideModal("chickenModal");
    this.saveState();
    this.render();
    this.logActivity(
      `Inventario: ${Utils.formatChickens(ch.raw)} crudos, ${Utils.formatChickens(ch.cooked)} asados, ${Math.round(ch.fried)} piezas fritas`,
    );
    Toast.success("Actualizado");
  },

  cookChickens() {
    if (this.state.chickens.raw <= 0) {
      Toast.warning("Sin crudos");
      return;
    }
    document.getElementById("cookAvailableRaw").textContent =
      Utils.formatChickens(this.state.chickens.raw);
    document.getElementById("cookCurrentCooked").textContent =
      Utils.formatChickens(this.state.chickens.cooked);
    document.getElementById("cookQuantity").value = "";
    this.showModal("cookModal");
  },

  confirmCookChickens() {
    const q = Utils.parseQty(document.getElementById("cookQuantity").value);
    if (q <= 0) {
      Toast.error("Inválido");
      return;
    }
    if (q > this.state.chickens.raw + 1e-9) {
      Toast.error(
        `Solo ${Utils.formatChickens(this.state.chickens.raw)} crudos`,
      );
      return;
    }
    this.state.chickens.raw = Math.max(0, this.state.chickens.raw - q);
    this.state.chickens.cooked += q;
    this.hideModal("cookModal");
    this.saveState();
    this.render();
    this.logActivity(`Cocinados ${Utils.formatChickens(q)}`);
    Toast.success(`${Utils.formatChickens(q)} cocinados`);
  },

  /* ---------- freír broaster: crudo → piezas fritas (entero 9, medio 4 o 5) ---------- */

  openFryModal() {
    const ch = this.state.chickens;
    document.getElementById("fryAvailableRaw").textContent =
      Utils.formatChickens(ch.raw || 0);
    document.getElementById("fryCurrentFried").textContent = Utils.formatNumber(
      ch.fried || 0,
    );
    document.getElementById("fryQuantity").value = "1";
    this.setFryKind("whole");
    this.showModal("fryModal");
    setTimeout(() => document.getElementById("fryQuantity")?.select(), 80);
  },

  setFryKind(kind) {
    this._fryKind = FRY_KINDS[kind] ? kind : "whole";
    document
      .querySelectorAll("#fryKinds .fry-kind-btn")
      .forEach((b) => b.classList.toggle("active", b.dataset.kind === this._fryKind));
    const lab = document.getElementById("fryQuantityLabel");
    if (lab)
      lab.textContent =
        this._fryKind === "whole" ? "¿Cuántos pollos enteros?" : "¿Cuántos medios pollos?";
    this.updateFryPreview();
  },

  /* Cantidad escrita (entera, 1 o más) o 0 si no es válida */
  fryCount() {
    const q = Utils.parseQty(document.getElementById("fryQuantity").value);
    return q >= 1 && Math.abs(q - Math.round(q)) < 1e-9 ? Math.round(q) : 0;
  },

  updateFryPreview() {
    const k = FRY_KINDS[this._fryKind] || FRY_KINDS.whole;
    const n = this.fryCount();
    document.getElementById("fryPreview").textContent = n
      ? `+${Utils.formatNumber(n * k.pieces)} piezas fritas · −${Utils.formatChickens(n * k.raw)} ${n * k.raw <= 1 ? "crudo" : "crudos"}`
      : "";
  },

  confirmFry() {
    const kind = FRY_KINDS[this._fryKind] ? this._fryKind : "whole";
    const k = FRY_KINDS[kind];
    const n = this.fryCount();
    if (!n) {
      Toast.error(
        kind === "whole"
          ? "Escribe cuántos pollos enteros se frieron (1, 2, 3…)"
          : "Escribe cuántos medios pollos se frieron (1, 2, 3…)",
      );
      return;
    }
    const rawUsed = n * k.raw;
    const pieces = n * k.pieces;
    const ch = this.state.chickens;
    if (
      rawUsed > (ch.raw || 0) + 1e-9 &&
      !confirm(
        `Solo hay ${Utils.formatChickens(ch.raw || 0)} crudos y esto gasta ${Utils.formatChickens(rawUsed)}. ¿Freír de todos modos?`,
      )
    )
      return;
    /* Redondeo a milésimas para que ½ + ½ dé exactamente 1 (sin restos de coma flotante) */
    ch.raw = Math.round(((ch.raw || 0) - rawUsed) * 1000) / 1000;
    ch.fried = (ch.fried || 0) + pieces;
    this.hideModal("fryModal");
    this.saveState();
    this.render();
    const what = `${n} ${n === 1 ? k.one : k.many}`;
    this.logActivity(
      `Fritos ${what} broaster (+${pieces} piezas, −${Utils.formatChickens(rawUsed)} ${rawUsed <= 1 ? "crudo" : "crudos"})`,
    );
    Toast.success(`Fritos ${what}: +${pieces} piezas`);
  },

  /* ---------- mermas ---------- */

  /* Elige de dónde sale la merma: asados, crudos o piezas fritas. */
  setMermaSource(source) {
    this.state.selectedMermaSource = POLLO_SOURCES.includes(source)
      ? source
      : "cooked";
    document
      .querySelectorAll(".merma-source-btn")
      .forEach((b) =>
        b.classList.toggle(
          "active",
          b.dataset.source === this.state.selectedMermaSource,
        ),
      );
    const hint = document.getElementById("mermaQtyHint");
    if (hint)
      hint.textContent =
        this.state.selectedMermaSource === "fried"
          ? "Cantidad en piezas"
          : "Cantidad en pollos (puedes usar ½, ¼, ⅛)";
  },

  registerMerma() {
    const t = this.state.selectedMermaType;
    const source = POLLO_SOURCES.includes(this.state.selectedMermaSource)
      ? this.state.selectedMermaSource
      : "cooked";
    let q = Utils.parseQty(document.getElementById("mermaQuantity").value);
    const d = document.getElementById("mermaDetail").value.trim();
    if (!t) {
      Toast.error("Elige el tipo de merma");
      return;
    }
    if (q <= 0) {
      Toast.error("Escribe la cantidad");
      return;
    }
    if (source === "fried") {
      if (Math.abs(q - Math.round(q)) > 1e-9) {
        Toast.error("Las piezas se cuentan una a una (números enteros)");
        return;
      }
      q = Math.round(q);
    }
    const have = this.state.chickens[source] || 0;
    if (
      q > have + 1e-9 &&
      !confirm(
        `Solo hay ${qtyText(source, have)} (${SOURCE_LABEL[source]}). ¿Registrar la merma de todos modos?`,
      )
    )
      return;
    this.state.mermas.push({
      id: Utils.generateId(),
      timestamp: Utils.now(),
      type: t,
      quantity: q,
      source,
      detail: d,
    });
    /* Sin recortar a 0: si había menos de lo contado, el inventario muestra la diferencia real */
    this.state.chickens[source] = have - q;
    document.getElementById("mermaQuantity").value = "";
    document.getElementById("mermaDetail").value = "";
    document
      .querySelectorAll(".merma-type-btn")
      .forEach((b) => b.classList.remove("active"));
    this.state.selectedMermaType = null;
    this.saveState();
    this.render();
    this.logActivity(`Merma: ${qtyText(source, q)} ${t} (de ${SOURCE_LABEL[source]})`);
    Toast.success("Merma registrada");
  },

  /* Elige de dónde se descuenta el pollo usado: asados, crudos o piezas fritas. */
  setUsageSource(source) {
    this.state.selectedUsageSource = POLLO_SOURCES.includes(source)
      ? source
      : "cooked";
    document
      .querySelectorAll(".usage-source-btn")
      .forEach((b) =>
        b.classList.toggle(
          "active",
          b.dataset.source === this.state.selectedUsageSource,
        ),
      );
  },

  /* Pasteles y «otro» gastan pollo; calentar y refrigerar solo se anotan. */
  syncUsageDeduct(type) {
    const box = document.getElementById("usageDeduct");
    if (box) box.checked = type === "pasteles" || type === "otro";
  },

  registerUsage() {
    const t = this.state.selectedUsageType;
    let q = Utils.parseQty(document.getElementById("usageQuantity").value);
    const d = document.getElementById("usageDetail").value.trim();
    const deduct = document.getElementById("usageDeduct").checked;
    const source = POLLO_SOURCES.includes(this.state.selectedUsageSource)
      ? this.state.selectedUsageSource
      : "cooked";
    const what = SOURCE_LABEL[source];
    if (!t) {
      Toast.error("Elige el tipo");
      return;
    }
    if (q <= 0) {
      Toast.error("Escribe la cantidad");
      return;
    }
    if (deduct && source === "fried") {
      if (Math.abs(q - Math.round(q)) > 1e-9) {
        Toast.error("Las piezas se cuentan una a una (números enteros)");
        return;
      }
      q = Math.round(q);
    }
    if (deduct) {
      const avail = this.state.chickens[source] || 0;
      if (q > avail + 1e-9) {
        const msg = `Solo hay ${qtyText(source, avail)} (${what}). ¿Descontar de todos modos?`;
        if (!confirm(msg)) return;
      }
      /* Sin recortar a 0: el inventario muestra la diferencia real */
      this.state.chickens[source] = avail - q;
    }
    this.state.usageHistory.push({
      id: Utils.generateId(),
      timestamp: Utils.now(),
      type: t,
      quantity: q,
      detail: d,
      deduct,
      source,
    });
    document.getElementById("usageQuantity").value = "";
    document.getElementById("usageDetail").value = "";
    document
      .querySelectorAll(".usage-type-btn")
      .forEach((b) => b.classList.remove("active"));
    this.state.selectedUsageType = null;
    this.saveState();
    this.render();
    this.logActivity(
      `Uso: ${qtyText(source, q)} ${t}${deduct ? ` (de ${what})` : ""}`,
    );
    Toast.success(
      deduct
        ? `Registrado: se descontaron ${qtyText(source, q)} (${what})`
        : "Registrado",
    );
  },

  renderMermas() {
    const c = document.getElementById("mermasHistoryList");
    if (!this.state.mermas || this.state.mermas.length === 0) {
      c.innerHTML = `<div class="empty-state">
          <i class="ic ic-triangle-alert"></i><p>Sin mermas</p>
        </div>`;
      return;
    }
    c.innerHTML = this.state.mermas
      .slice()
      .reverse()
      .map(
        (m) => `
        <div class="sale-item">
          <div class="sale-info">
            <div class="sale-id">${Utils.sanitizeInput(String(m.type || "").toUpperCase())}</div>
            <div class="sale-details">
              ${Utils.formatDate(m.timestamp)} · de ${SOURCE_LABEL[m.source] || "asados"}${m.detail ? ` - ${Utils.sanitizeInput(m.detail)}` : ""}
            </div>
          </div>
          <div class="sale-amount" style="color:var(--danger)">${m.source === "fried" ? Utils.formatNumber(m.quantity) + " pzs" : Utils.formatChickens(m.quantity)}</div>
        </div>`,
      )
      .join("");
  },

  renderUsageHistory() {
    const c = document.getElementById("usageHistoryList");
    if (!this.state.usageHistory || this.state.usageHistory.length === 0) {
      c.innerHTML =
        '<div class="empty-state"><i class="ic ic-history"></i><p>Sin registros</p></div>';
      return;
    }
    c.innerHTML = this.state.usageHistory
      .slice()
      .reverse()
      .map((u) => {
        let note = "";
        if (u.deduct)
          note = ` (descontó de ${SOURCE_LABEL[u.source] || "asados"})`;
        else if (u.deduct === false) note = " (sin descontar)";
        const detail = u.detail ? ` - ${Utils.sanitizeInput(u.detail)}` : "";
        return `
        <div class="sale-item">
          <div class="sale-info">
            <div class="sale-id">${Utils.sanitizeInput(String(u.type || "").toUpperCase())}</div>
            <div class="sale-details">
              ${Utils.formatDate(u.timestamp)} • ${qtyText(u.source || "cooked", u.quantity)}${note}${detail}
            </div>
          </div>
        </div>`;
      })
      .join("");
  },
});
