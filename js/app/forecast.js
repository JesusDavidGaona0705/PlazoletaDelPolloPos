/* Sugerencia de pollos (sección Pronóstico, solo administrador) e historial de ventas que usa.
   Todo se calcula en este equipo, sin internet ni servicios de IA: promedio ponderado del mismo día de
   la semana × tendencia de las últimas semanas × aumento de la fecha especial + margen.

   El historial sale de los cierres guardados en este equipo (localStorage «archives», hasta 60) más
   las ventas vivas. Cada venta cuenta una sola vez (por id) y en el día en que se hizo. */

const FORECAST = {
  dayStart: 4 /* antes de las 4 a. m. todavía es el día anterior */,
  minDays: 7 /* días normales con ventas para atreverse a sugerir */,
  minSame: 2 /* días iguales (p. ej. jueves) para usar su propio promedio */,
  maxSame: 8,
  decay: 0.8 /* cada semana hacia atrás pesa 20 % menos */,
  baseDays: 120 /* lo más viejo que entra al promedio */,
  minTrend: 8 /* días con ventas en cada bloque de 4 semanas */,
  maxTrend: 0.25,
  margin: 10,
};
const DAY_MS = 864e5;

/* ---------- fechas (hora local) ---------- */
const dayDate = (d) => new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10), 12);
const dayAdd = (d, n) => {
  const x = dayDate(d);
  x.setDate(x.getDate() + n);
  return Utils.localDate(x);
};
const dayDiff = (a, b) => Math.round((dayDate(a) - dayDate(b)) / DAY_MS);

/* Domingo de Pascua (algoritmo gregoriano de Meeus) */
function easterDay(y) {
  const a = y % 19,
    b = Math.floor(y / 100),
    c = y % 100,
    d = Math.floor(b / 4),
    e = b % 4,
    g = Math.floor((8 * b + 13) / 25),
    h = (19 * a + b - d - g + 15) % 30,
    i = Math.floor(c / 4),
    k = c % 4,
    l = (32 + 2 * e + 2 * i - h - k) % 7,
    m = Math.floor((a + 11 * h + 22 * l) / 451),
    n = h + l - 7 * m + 114;
  return Utils.localDate(new Date(y, Math.floor(n / 31) - 1, (n % 31) + 1, 12));
}

/* Fechas especiales de un año: festivos de Colombia (Ley Emiliani: pasan al lunes siguiente) y días
   comerciales. cmp = grupo de fechas que se parecen entre sí: solo los festivos corrientes; Semana
   Santa, Navidad y Año Nuevo se comparan únicamente con la misma fecha de otro año. */
const SPECIAL_BY_YEAR = {};
function specialDates(y) {
  if (SPECIAL_BY_YEAR[y]) return SPECIAL_BY_YEAR[y];
  const out = [];
  const z = (n) => String(n).padStart(2, "0");
  const at = (m, d) => `${y}-${z(m)}-${z(d)}`;
  const monday = (d) => dayAdd(d, (8 - dayDate(d).getDay()) % 7);
  /* n-ésimo día de la semana wd (0 = domingo) del mes */
  const nth = (m, wd, n) => {
    const first = dayDate(at(m, 1)).getDay();
    return at(m, 1 + ((wd - first + 7) % 7) + (n - 1) * 7);
  };
  const add = (key, name, date, cmp) => out.push({ key, name, date, cmp: cmp || "" });
  const E = easterDay(y);
  add("ene1", "Año Nuevo", at(1, 1));
  add("reyes", "Reyes Magos", monday(at(1, 6)), "festivo");
  add("sanjose", "San José", monday(at(3, 19)), "festivo");
  add("jueves", "Jueves Santo", dayAdd(E, -3));
  add("viernes", "Viernes Santo", dayAdd(E, -2));
  add("may1", "Día del Trabajo", at(5, 1), "festivo");
  add("madre", "Día de la Madre", nth(5, 0, 2));
  add("ascension", "Ascensión del Señor", dayAdd(E, 43), "festivo");
  add("corpus", "Corpus Christi", dayAdd(E, 64), "festivo");
  add("corazon", "Sagrado Corazón", dayAdd(E, 71), "festivo");
  add("padre", "Día del Padre", nth(6, 0, 3));
  add("sanpedro", "San Pedro y San Pablo", monday(at(6, 29)), "festivo");
  add("jul20", "Independencia", at(7, 20), "festivo");
  add("ago7", "Batalla de Boyacá", at(8, 7), "festivo");
  add("asuncion", "Asunción de la Virgen", monday(at(8, 15)), "festivo");
  add("amor", "Amor y Amistad", nth(9, 6, 3));
  add("raza", "Día de la Raza", monday(at(10, 12)), "festivo");
  add("santos", "Todos los Santos", monday(at(11, 1)), "festivo");
  add("cartagena", "Independencia de Cartagena", monday(at(11, 11)), "festivo");
  add("dic7", "Día de las Velitas", at(12, 7));
  add("dic8", "Inmaculada Concepción", at(12, 8), "festivo");
  add("dic24", "Nochebuena", at(12, 24));
  add("dic25", "Navidad", at(12, 25));
  add("dic31", "Fin de Año", at(12, 31));
  return (SPECIAL_BY_YEAR[y] = out);
}

/* Cierres ya leídos y resumidos. Leer 60 archivos en cada venta sería lento: se hace una vez y se
   olvida al cerrar el día o si otra pestaña los cambia. */
let HISTORY_CACHE = null;
window.addEventListener("storage", (e) => {
  if (e.key === "archives" || e.key === null) HISTORY_CACHE = null;
});

Object.assign(POSApp.prototype, {
  /* ---------- historial ---------- */

  forgetHistory() {
    HISTORY_CACHE = null;
  },

  /* Día del negocio de un momento dado («AAAA-MM-DD»): la madrugada es del día anterior */
  businessDay(ts) {
    const d = new Date(ts);
    d.setHours(d.getHours() - FORECAST.dayStart);
    return Utils.localDate(d);
  },

  /* Cuándo se vendió. Al cobrar un fiado su fecha pasa a ser la del pago; el momento de la venta
     sigue escrito al principio del id (Utils.generateId). */
  soldAt(s) {
    const ts = +s.timestamp || 0;
    const id = String(s.id || "");
    const made = /^[0-9a-z]{11,13}$/.test(id) ? parseInt(id.slice(0, 8), 36) : 0;
    return made > 16e11 && made < ts ? made : ts;
  },

  /* Pollos asados y broaster de unos renglones, con las mismas unidades que applySaleInventory.
     «raw» solo existe en facturas viejas, cuando el broaster se descontaba de los crudos. */
  chickenUnitsOf(items) {
    const u = { cooked: 0, fried: 0 };
    (items || []).forEach((i) => {
      const info = this.itemChickenInfo(i);
      if (info) u[info.source === "cooked" ? "cooked" : "fried"] += info.units * (+i.quantity || 0);
    });
    return u;
  },

  /* Lo que se necesita de una venta, sin cargar con todo lo demás */
  saleDigest(s) {
    const u = this.chickenUnitsOf(s.items);
    const p = {};
    (s.items || []).forEach((i) => {
      if (i.productId && !this.itemChickenInfo(i))
        p[i.productId] = (p[i.productId] || 0) + (+i.quantity || 0);
    });
    return { ts: this.soldAt(s), cooked: u.cooked, fried: u.fried, p };
  },

  archivedHistory() {
    if (HISTORY_CACHE) return HISTORY_CACHE;
    const sales = new Map();
    const closings = [];
    let list = Storage_get("archives", []);
    if (!Array.isArray(list)) list = [];
    list.forEach((a) => {
      if (!a) return;
      let last = 0;
      /* Los pendientes salen repetidos en cada cierre hasta que se pagan: el id evita contarlos dos
         veces. Vale el contenido más nuevo y la fecha más vieja. */
      [a.pendingSales, a.sales].forEach((group, k) =>
        (Array.isArray(group) ? group : []).forEach((s) => {
          if (!s || s.id == null || !+s.timestamp) return;
          const d = this.saleDigest(s);
          const old = sales.get(s.id);
          if (old) d.ts = Math.min(d.ts, old.ts);
          sales.set(s.id, d);
          if (k === 1) last = Math.max(last, +s.timestamp);
        }),
      );
      if (!last) return;
      /* ¿Se acabó el pollo? El archivo guarda lo que quedaba al cerrar. En negativo no se sabe:
         ese día no se contó bien el inventario. */
      const c = a.chickens;
      const n = c ? [+c.raw || 0, +c.cooked || 0, +c.fried || 0] : null;
      closings.push({
        day: this.businessDay(last),
        at: +a.archivedAt || 0,
        end: !n || n.some((x) => x < -1e-6) ? "unknown" : n.every((x) => x < 1e-6) ? "out" : "left",
      });
    });
    /* Con 60 cierres los más viejos ya se borraron: el primer día puede estar incompleto */
    let first = "";
    if (list.length >= 60)
      sales.forEach((d) => {
        const day = this.businessDay(d.ts);
        if (!first || day < first) first = day;
      });
    return (HISTORY_CACHE = { sales, closings, partial: first, v: Utils.generateId() });
  },

  /* Todas las ventas conocidas (cierres + vivas, cobradas y pendientes), una sola vez cada una */
  eachKnownSale(fn) {
    const H = this.archivedHistory();
    const live = new Map();
    [this.state.pendingSales, this.state.sales].forEach((g) =>
      (g || []).forEach((s) => {
        const d = this.saleDigest(s);
        const old = H.sales.get(s.id);
        if (old) d.ts = Math.min(d.ts, old.ts);
        if (d.ts) live.set(s.id, d);
      }),
    );
    H.sales.forEach((d, id) => live.has(id) || fn(d));
    live.forEach((d) => fn(d));
  },

  /* Pollos vendidos por día. Un día sin ventas no aparece: estuvo cerrado, no vendió cero. */
  salesByDay() {
    const H = this.archivedHistory();
    const sig =
      H.v +
      [this.state.pendingSales, this.state.sales]
        .map((g) =>
          (g || [])
            .map((s) => {
              const u = this.chickenUnitsOf(s.items);
              return `${s.id},${s.timestamp},${u.cooked},${u.fried}`;
            })
            .join(";"),
        )
        .join("|");
    if (this._byDay && this._byDay.sig === sig) return this._byDay;
    const days = {};
    this.eachKnownSale((d) => {
      const k = this.businessDay(d.ts);
      const x = days[k] || (days[k] = { cooked: 0, fried: 0 });
      x.cooked += d.cooked;
      x.fried += d.fried;
    });
    if (H.partial) delete days[H.partial];
    return (this._byDay = { sig, days });
  },

  /* ---------- ajustes (colección «settings», registro «forecast») ---------- */

  forecastCfg() {
    const s = (this.state.settings || []).find((x) => x.id === "forecast") || {};
    const pct = (v) =>
      v === "" || v == null || !Number.isFinite(+v) ? null : Math.max(-90, Math.min(300, +v));
    const up = {};
    Object.keys(s.up || {}).forEach((k) => {
      const v = pct(s.up[k]);
      if (v != null) up[k] = v;
    });
    const margin = s.margin == null || !Number.isFinite(+s.margin) ? FORECAST.margin : +s.margin;
    return {
      margin: Math.max(0, Math.min(100, margin)),
      up,
      dates: (Array.isArray(s.dates) ? s.dates : [])
        .filter((d) => d && /^\d{4}-\d{2}-\d{2}$/.test(d.date || "") && d.id)
        .map((d) => ({
          id: String(d.id),
          name: String(d.name || "Fecha especial").slice(0, 40),
          date: d.date,
          yearly: !!d.yearly,
          pct: pct(d.pct),
        })),
    };
  },

  storeForecastCfg(cfg) {
    this.state.settings = (this.state.settings || []).filter((x) => x.id !== "forecast");
    this.state.settings.push({ id: "forecast", ...cfg });
    this.saveState();
    this.renderForecast();
  },

  /* Fechas especiales que caen en ese día, con el aumento que puso el administrador (o null) */
  specialsOn(day, cfg) {
    const mine = cfg.dates
      .filter((d) => (d.yearly ? d.date.slice(5) === day.slice(5) : d.date === day))
      .map((d) => ({ key: "c:" + d.id, name: d.name, cmp: "", pct: d.pct }));
    return specialDates(+day.slice(0, 4))
      .filter((d) => d.date === day)
      .map((d) => ({ ...d, pct: cfg.up[d.key] == null ? null : cfg.up[d.key] }))
      .concat(mine);
  },

  /* ---------- cálculo ---------- */

  /* Promedio de un día normal parecido a `day`, con los días de la lista (del más nuevo al más viejo) */
  forecastBase(day, normal) {
    const wd = dayDate(day).getDay();
    const same = normal.filter((x) => x.wd === wd).slice(0, FORECAST.maxSame);
    const use = same.length >= FORECAST.minSame ? same : normal.slice(0, 28);
    const own = use === same;
    let w = 0,
      cooked = 0,
      fried = 0;
    use.forEach((x, i) => {
      const k = own ? Math.pow(FORECAST.decay, i) : 1;
      w += k;
      cooked += x.cooked * k;
      fried += x.fried * k;
    });
    return { own, use, cooked: w ? cooked / w : 0, fried: w ? fried / w : 0 };
  },

  /* 4 semanas recientes contra las 4 anteriores, comparando los mismos días de la semana para que un
     bloque con más sábados no parezca un alza. null = no hay datos suficientes en los dos. */
  forecastTrend(today, normal) {
    const A = {},
      B = {};
    normal.forEach((x) => {
      const age = dayDiff(today, x.day);
      const g = age <= 28 ? A : age <= 56 ? B : null;
      if (g) (g[x.wd] = g[x.wd] || []).push(x.cooked + x.fried);
    });
    let na = 0,
      nb = 0,
      a = 0,
      b = 0;
    const avg = (l) => l.reduce((t, v) => t + v, 0) / l.length;
    Object.keys(A).forEach((wd) => {
      if (!B[wd]) return;
      na += A[wd].length;
      nb += B[wd].length;
      a += avg(A[wd]);
      b += avg(B[wd]);
    });
    if (na < FORECAST.minTrend || nb < FORECAST.minTrend || !(b > 0)) return null;
    return Math.max(1 - FORECAST.maxTrend, Math.min(1 + FORECAST.maxTrend, a / b));
  },

  /* Cuánto se vendió de más (o de menos) en esa misma fecha otros años o en festivos parecidos */
  forecastPastUplift(specials, all) {
    const hit = all.filter((x) =>
      x.specials.some((p) => specials.some((s) => s.key === p.key || (s.cmp && s.cmp === p.cmp))),
    );
    const ratios = [];
    hit.forEach((x) => {
      const near = all.filter((n) => !n.specials.length && Math.abs(dayDiff(n.day, x.day)) <= 56);
      if (near.length < FORECAST.minDays) return;
      const b = this.forecastBase(x.day, near);
      if (b.cooked + b.fried > 0) ratios.push((x.cooked + x.fried) / (b.cooked + b.fried));
    });
    if (!ratios.length) return null;
    return { n: ratios.length, up: ratios.reduce((t, r) => t + r, 0) / ratios.length - 1 };
  },

  /* Sugerencia para hoy y mañana */
  forecast() {
    const cfg = this.forecastCfg();
    const today = this.businessDay(Utils.now());
    const H = this.salesByDay();
    const key = today + JSON.stringify(cfg);
    /* Lo pesado (historial) solo se repite si cambian las ventas, el día o los ajustes */
    let M = this._fcModel;
    if (!M || M.src !== H || M.key !== key) {
      const all = Object.keys(H.days)
        .filter((d) => d < today) /* hoy todavía no termina: no entra al promedio */
        .sort()
        .reverse()
        .map((day) => ({
          day,
          wd: dayDate(day).getDay(),
          specials: this.specialsOn(day, cfg),
          ...H.days[day],
        }));
      const normal = all.filter((x) => !x.specials.length && dayDiff(today, x.day) <= FORECAST.baseDays);
      const trend = this.forecastTrend(today, normal);
      const ends = {};
      this.archivedHistory().closings.forEach((c) => (ends[c.day] = c.end));
      const plan = (day) => {
        const base = this.forecastBase(day, normal);
        const specials = this.specialsOn(day, cfg);
        const past = specials.length ? this.forecastPastUplift(specials, all) : null;
        const pcts = specials.map((s) => s.pct).filter((v) => v != null);
        const up = past ? past.up : pcts.length ? Math.max(...pcts) / 100 : 0;
        const f = (trend || 1) * (1 + up) * (1 + cfg.margin / 100);
        const ceil = (v) => Math.ceil(v * f - 1e-6);
        const cooked = ceil(base.cooked),
          fried = ceil(base.fried);
        return {
          day,
          base,
          specials,
          up,
          upFrom: past ? "past" : pcts.length ? "admin" : specials.length ? "none" : "",
          past,
          trend,
          cooked,
          fried,
          total: cooked + fried,
          out: base.use.filter((x) => ends[x.day] === "out").length,
          blind: base.use.filter((x) => (ends[x.day] || "unknown") === "unknown").length,
        };
      };
      const ok = normal.length >= FORECAST.minDays;
      M = this._fcModel = {
        src: H,
        key,
        ok,
        have: normal.length,
        plans: ok ? [plan(today), plan(dayAdd(today, 1))] : null,
      };
    }
    if (!M.ok) return { ok: false, have: M.have, today, cfg };

    /* Lo que falta: se descuenta lo ya vendido hoy, lo ya asado o frito y, por último, los crudos */
    const [t, m] = M.plans;
    const ch = this.state.chickens;
    const have = (k) => Math.max(0, +ch[k] || 0);
    const sold = { ...(H.days[today] || { cooked: 0, fried: 0 }) };
    /* Lo servido en mesas abiertas ya salió del inventario, aunque no se haya cobrado */
    const open = this.chickenUnitsOf(
      (this.state.orderItems || []).filter((i) => this.businessDay(i.timestamp || 0) === today),
    );
    sold.cooked += open.cooked;
    sold.fried += open.fried;
    /* Caja de hoy ya cerrada y nada vendido después: hoy no hay que preparar más */
    const liveToday = [this.state.sales, this.state.pendingSales].some((g) =>
      (g || []).some((s) => !this.archivedHistory().sales.has(s.id) && this.businessDay(this.soldAt(s)) === today),
    );
    const closed =
      !liveToday &&
      !(open.cooked + open.fried) &&
      this.archivedHistory().closings.some((c) => c.day === today);
    /* Crudos para cubrir `cooked` asados y `fried` broaster teniendo ya `c` asados y `p` piezas */
    const rawFor = (cooked, fried, c, p) =>
      Math.ceil(Math.max(0, cooked - c) - 1e-6) +
      Math.ceil(Math.max(0, fried * PIECES_PER_UNIT - p) / PIECES_PER_CHICKEN - 1e-6);
    const remC = closed ? 0 : Math.max(0, t.cooked - sold.cooked);
    const remF = closed ? 0 : Math.max(0, t.fried - sold.fried);
    const raw = have("raw");
    const needToday = rawFor(remC, remF, have("cooked"), have("fried"));
    /* Mañana cuenta con lo que sobre de hoy */
    const rawLeft = Math.max(0, raw - needToday);
    const needTomorrow = rawFor(
      m.cooked,
      m.fried,
      Math.max(0, have("cooked") - remC),
      Math.max(0, have("fried") - remF * PIECES_PER_UNIT),
    );
    return {
      ok: true,
      today,
      cfg,
      raw,
      closed,
      days: [
        { ...t, sold: sold.cooked + sold.fried, soldCooked: sold.cooked, soldFried: sold.fried, rawAvail: raw, rawNeed: needToday, short: Math.ceil(Math.max(0, needToday - raw) - 1e-6) },
        { ...m, rawAvail: rawLeft, rawNeed: needTomorrow, short: Math.ceil(Math.max(0, needTomorrow - rawLeft) - 1e-6) },
      ],
    };
  },

  /* ---------- sección Pronóstico ---------- */

  /* Estado del día: cuánto falta, si alcanza o si ya se vendió más de lo sugerido.
     `today` = la tarjeta de hoy; asados y broaster se miran por separado. */
  forecastStatus(p, today, closed) {
    const line = (cls, icon, text) =>
      `<span class="${cls}"><i class="ic ${icon}" aria-hidden="true"></i><span>${text}</span></span>`;
    const lack = (kind) =>
      line("fc-short", "ic-triangle-alert", (p.short === 1 ? "Falta 1 crudo" : `Faltan ${Utils.formatNumber(p.short)} crudos`) + kind);
    const over = (sold, plan) => (sold - plan > 1e-6 ? sold - plan : 0);
    const all = today ? over(p.sold, p.total) : 0;
    const cooked = today ? over(p.soldCooked, p.cooked) : 0;
    const fried = today ? over(p.soldFried, p.fried) : 0;
    const passed = all || cooked || fried;
    if (closed)
      return passed
        ? line("fc-note", "ic-lock", "La caja de hoy ya se cerró")
        : line("fc-ok", "ic-circle-check", "La caja de hoy ya se cerró");
    if (!passed) {
      if (p.short) return lack("");
      if (today && p.total && p.total - p.sold < 1e-6)
        return line("fc-ok", "ic-circle-check", "Ya vendiste lo sugerido para hoy");
      return line("fc-ok", "ic-circle-check", "Alcanza con lo que hay");
    }
    /* «10 1/8 asados», «1 asado», «½ de pollo asado» */
    const amount = (v, one, many) =>
      `${Utils.formatChickens(v)} ${v < 1 - 1e-6 ? "de pollo " + one : v < 1 + 1e-6 ? one : many}`;
    const kind = cooked ? amount(cooked, "asado", "asados") : amount(fried, "broaster", "broaster");
    const out = [];
    if (all) {
      const q = Utils.formatChickens(all) + (all < 1 - 1e-6 ? " de pollo" : "");
      out.push(
        line(
          "fc-over",
          "ic-trending-up",
          `Ya vendiste ${q} más de lo sugerido. <small>Hoy se está vendiendo más de lo normal: guíate por lo que ves en el local.</small>`,
        ),
      );
      /* Si solo se pasó un tipo, el total no deja ver cuál */
      if (!cooked !== !fried) out.push(line("fc-note", cooked ? "ic-flame" : "ic-drumstick", `Por tipo: ${kind} más de lo sugerido`));
    } else out.push(line("fc-over", "ic-trending-up", `Ya vendiste ${kind} más de lo sugerido`));
    /* El tipo que se pasó ya no pide crudos: lo que falte es del otro */
    if (p.short) out.push(lack(cooked ? " para broaster" : " para asar"));
    return out.join("");
  },

  renderForecast() {
    const box = document.getElementById("forecastBody");
    if (!box || this.currentRole !== "admin" || this.state.currentSection !== "forecast") return;
    const F = this.forecast();
    const n = (v) => Utils.formatNumber(v);
    const esc = Utils.sanitizeInput;
    const es = (day, o) => dayDate(day).toLocaleDateString("es-CO", o);
    const word = (v, one, many) => `${n(v)} ${v === 1 ? one : many}`;
    const joinY = (l) => (l.length > 1 ? l.slice(0, -1).join(", ") + " y " + l[l.length - 1] : l[0]);
    const pct = (v) => `${n(Math.abs(Math.round(v * 100)))} %`;
    let html;
    if (!F.ok) {
      html = `<p class="card fc-empty">Todavía no hay datos para sugerir. Este equipo tiene ${word(F.have, "día normal", "días normales")} con ventas y se necesitan al menos ${FORECAST.minDays}. Se completa solo al cerrar caja cada día en este equipo.</p>`;
    } else {
      const card = (p, i) => {
        const status = this.forecastStatus(p, i === 0, i === 0 && F.closed);
        const sp = p.specials.length
          ? `<span class="fc-special"><i class="ic ic-calendar" aria-hidden="true"></i>${esc(joinY(p.specials.map((s) => s.name)))}</span>`
          : "";
        return `<div class="card fc-day">
          <h3 class="fc-when"><b>${i ? "Mañana" : "Hoy"}</b> ${esc(es(p.day, { weekday: "long", day: "numeric", month: "short" }))}</h3>
          ${sp}
          <div class="fc-total"><span class="num">${n(p.total)}</span> ${p.total === 1 ? "pollo" : "pollos"}</div>
          <div class="fc-split"><span><i class="ic ic-flame" aria-hidden="true"></i><b class="num">${n(p.cooked)}</b> ${p.cooked === 1 ? "asado" : "asados"}</span><span><i class="ic ic-drumstick" aria-hidden="true"></i><b class="num">${n(p.fried)}</b> broaster</span></div>
          ${i ? "" : `<div class="fc-sold">Ya van <b class="num">${Utils.formatChickens(p.sold)}</b> vendidos</div>`}
          <div class="fc-status">${status}</div>
        </div>`;
      };
      const why = (p, i) => {
        const wd = es(p.day, { weekday: "long" });
        const plural = /s$/.test(wd) ? wd : wd + "s";
        const l = [
          p.base.own
            ? `Se promedian los últimos ${p.base.use.length} ${plural} normales; pesan más los recientes.`
            : `No hay suficientes ${plural} registrados: se usa el promedio general de ${p.base.use.length} días.`,
        ];
        if (p.upFrom === "past")
          l.push(`Es ${joinY(p.specials.map((s) => s.name))}: en ${p.past.n === 1 ? "una fecha parecida" : `${p.past.n} fechas parecidas`} se vendió ${pct(p.up)} ${p.up < 0 ? "menos" : "más"} de lo normal, y así se calculó.`);
        if (p.upFrom === "admin")
          l.push(`Es ${joinY(p.specials.map((s) => s.name))}: se aplicó ${pct(p.up)} ${p.up < 0 ? "menos" : "más"}, como lo pusiste en los ajustes.`);
        if (p.out)
          l.push(`En ${p.out === 1 ? "1 de esos días" : `${p.out} de esos días`} se acabó el pollo: pudo venderse más de lo que quedó registrado.`);
        else if (p.blind)
          l.push("No se sabe si alguno de esos días se acabó el pollo; si pasó, la sugerencia puede quedar corta.");
        return `<p><b>${i ? "Mañana" : "Hoy"}.</b> ${esc(l.join(" "))}</p>`;
      };
      const tr = F.days[0].trend;
      const move = tr == null ? 0 : Math.round((tr - 1) * 100);
      const trend =
        tr == null
          ? "Aún no hay 8 semanas de datos para medir si la venta sube o baja."
          : move
            ? `Las últimas 4 semanas se vendió ${n(Math.abs(move))} % ${move > 0 ? "más" : "menos"} que las 4 anteriores, y ya está incluido.`
            : "La venta viene estable en las últimas 8 semanas.";
      /* Fecha especial sin datos ni aumento: se dice a la vista, no escondido en el detalle */
      const noUp = F.days.filter((p) => p.upFrom === "none");
      const warn = noUp.length
        ? `<button type="button" class="fc-warn" onclick="app.openForecastModal()"><i class="ic ic-circle-alert" aria-hidden="true"></i><span>${esc(joinY(noUp.map((p) => joinY(p.specials.map((s) => s.name)))))}: no hay ventas anteriores para comparar, así que <b>no se incluyó ningún aumento</b>. Toca para poner cuánto esperas.</span></button>`
        : "";
      html = `<div class="fc-main">
        <div class="fc-days">${F.days.map(card).join("")}</div>
        ${warn}
        <div class="card fc-raw">Crudos disponibles <b class="num">${Utils.formatChickens(F.raw)}</b></div>
        </div>
        <details class="card fc-why"${this._fcOpen === false ? "" : " open"} ontoggle="app._fcOpen = this.open"><summary>¿Cómo se calculó?</summary>
          ${F.days.map(why).join("")}
          <p>${esc(trend)} Al final se suma un margen de ${n(F.cfg.margin)} %.</p>
          <p>Lo que falta ya descuenta lo vendido hoy, los asados, las piezas fritas y los crudos que hay. Mañana cuenta con lo que sobre de hoy. Solo usa los cierres hechos en este equipo.</p>
        </details>`;
    }
    if (box._html === html) return;
    box._html = html;
    box.innerHTML = html;
  },

  /* ---------- ventana de ajustes ---------- */

  openForecastModal() {
    if (this.currentRole !== "admin") {
      Toast.error("Solo admin");
      return;
    }
    ["fcNewName", "fcNewDate", "fcNewPct"].forEach((id) => (document.getElementById(id).value = ""));
    document.getElementById("fcNewYearly").checked = true;
    this.renderForecastModal();
    this.showModal("forecastModal");
  },

  renderForecastModal() {
    const cfg = this.forecastCfg();
    const esc = Utils.sanitizeInput;
    const today = this.businessDay(Utils.now());
    const y = +today.slice(0, 4);
    document.getElementById("fcMargin").value = String(cfg.margin).replace(".", ",");
    const when = (d) =>
      dayDate(d).toLocaleDateString("es-CO", { weekday: "short", day: "numeric", month: "short" });
    const field = (attr, name, v) =>
      `<span class="fc-pct"><input type="text" inputmode="text" maxlength="4" autocomplete="off" class="form-input num" ${attr} value="${v == null ? "" : v}" placeholder="–" aria-label="Aumento esperado en ${esc(name)}, en porcentaje" /><span aria-hidden="true">%</span></span>`;
    /* Las del próximo año, de la más cercana a la más lejana */
    const next = specialDates(y)
      .concat(specialDates(y + 1))
      .filter((d) => d.date >= today && dayDiff(d.date, today) < 365)
      .sort((a, b) => (a.date < b.date ? -1 : 1));
    const row = (d) =>
      `<div class="fc-row"><div class="fc-row-info"><b>${esc(d.name)}</b><small>${esc(when(d.date))}</small></div>${field(`data-key="${d.key}"`, d.name, cfg.up[d.key])}</div>`;
    document.getElementById("fcMine").innerHTML = cfg.dates.length
      ? cfg.dates
          .map((d) => {
            const past = !d.yearly && d.date < today;
            const date = dayDate(d.date).toLocaleDateString("es-CO", d.yearly ? { day: "numeric", month: "long" } : { day: "numeric", month: "long", year: "numeric" });
            return `<div class="fc-row"><div class="fc-row-info"><b>${esc(d.name)}</b><small>${esc(date)} · ${d.yearly ? "cada año" : past ? "ya pasó" : "una sola vez"}</small></div>${field(`data-date="${esc(d.id)}"`, d.name, d.pct)}<button type="button" class="icon-btn danger edit-del-btn" data-del="${esc(d.id)}" aria-label="Eliminar ${esc(d.name)}"><i class="ic ic-trash-2"></i></button></div>`;
          })
          .join("")
      : '<p class="fc-none">No has agregado fechas.</p>';
    document.getElementById("fcSoon").innerHTML = next.slice(0, 5).map(row).join("");
    document.getElementById("fcLater").innerHTML = next.slice(5).map(row).join("");
    document.getElementById("fcMine").onclick = (e) => {
      const b = e.target.closest("[data-del]");
      if (b) this.deleteForecastDate(b.dataset.del);
    };
  },

  /* Porcentaje escrito: vacío = null; NaN si no es un número entre −90 y 300 */
  readPct(v) {
    const t = String(v || "").trim().replace("−", "-").replace(",", ".").replace("%", "").trim();
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) && n >= -90 && n <= 300 ? n : NaN;
  },

  /* Lee toda la ventana. Devuelve null (y avisa) si algo está mal escrito. */
  readForecastForm() {
    const cfg = this.forecastCfg();
    const bad = (el, msg) => {
      Toast.error(msg);
      el.focus();
      return null;
    };
    const m = document.getElementById("fcMargin");
    const margin = this.readPct(m.value);
    if (margin == null || !(margin >= 0 && margin <= 100)) return bad(m, "El margen va de 0 a 100 %");
    cfg.margin = margin;
    for (const el of document.querySelectorAll("#forecastModal [data-key], #forecastModal [data-date]")) {
      const v = this.readPct(el.value);
      if (Number.isNaN(v)) return bad(el, "El aumento va de −90 a 300 %");
      if (el.dataset.key) {
        if (v == null) delete cfg.up[el.dataset.key];
        else cfg.up[el.dataset.key] = v;
      } else {
        const d = cfg.dates.find((x) => x.id === el.dataset.date);
        if (d) d.pct = v;
      }
    }
    return cfg;
  },

  /* Agrega la fecha escrita abajo. false = falta algo (ya se avisó); null = no hay nada escrito. */
  takeNewDate(cfg) {
    const g = (id) => document.getElementById(id);
    const name = g("fcNewName").value.trim().replace(/\s+/g, " ").slice(0, 40);
    const date = g("fcNewDate").value;
    if (!name && !date && !g("fcNewPct").value.trim()) return null;
    const bad = (id, msg) => {
      Toast.error(msg);
      g(id).focus();
      return false;
    };
    if (!name) return bad("fcNewName", "Escribe el nombre de la fecha");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return bad("fcNewDate", "Elige el día");
    const pct = this.readPct(g("fcNewPct").value);
    if (Number.isNaN(pct)) return bad("fcNewPct", "El aumento va de −90 a 300 %");
    cfg.dates.push({ id: Utils.generateId(), name, date, yearly: g("fcNewYearly").checked, pct });
    ["fcNewName", "fcNewDate", "fcNewPct"].forEach((id) => (g(id).value = ""));
    return true;
  },

  addForecastDate() {
    if (this.currentRole !== "admin") return;
    const cfg = this.readForecastForm();
    if (!cfg) return;
    const r = this.takeNewDate(cfg);
    if (r === null) {
      Toast.error("Escribe el nombre y el día de la fecha");
      document.getElementById("fcNewName").focus();
    }
    if (!r) return;
    this.storeForecastCfg(cfg);
    this.renderForecastModal();
    Toast.success("Fecha agregada");
  },

  deleteForecastDate(id) {
    if (this.currentRole !== "admin") return;
    const d = this.forecastCfg().dates.find((x) => x.id === id);
    if (!d) return;
    this.ask(
      { title: "¿Eliminar esta fecha?", text: `«${d.name}» deja de contar en la sugerencia de pollos.`, ok: "Eliminar", cancel: "Cancelar" },
      () => {
        const cfg = this.readForecastForm();
        if (!cfg) return;
        cfg.dates = cfg.dates.filter((x) => x.id !== id);
        this.storeForecastCfg(cfg);
        this.renderForecastModal();
        Toast.success("Fecha eliminada");
      },
    );
  },

  saveForecastSettings() {
    if (this.currentRole !== "admin") return;
    const cfg = this.readForecastForm();
    if (!cfg || this.takeNewDate(cfg) === false) return;
    this.storeForecastCfg(cfg);
    this.hideModal("forecastModal");
    this.logActivity("Ajustes de la sugerencia de pollos");
    Toast.success("Ajustes guardados");
  },
});
