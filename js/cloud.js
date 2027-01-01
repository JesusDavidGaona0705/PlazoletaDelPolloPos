const Cloud = (() => {
  const COLS = [
    "products",
    "sales",
    "pendingSales",
    "abonos",
    "expenses",
    "clients",
    "usageHistory",
    "mermas",
    "stockHistory",
    "arqueos",
    "activityLog",
    "categories",
    "settings",
    "openOrders",
    "orderItems",
  ];
  const CFG_KEYS = ["dailyGoal", "cashFund"];
  const CNT = {
    raw: ["chickens", "raw"],
    cooked: ["chickens", "cooked"],
    fried: ["chickens", "fried"],
    sold: ["totalChickensSold"],
    /* Pollos vendidos por tipo (2.9.0): asados y broaster, con el mismo signo que «sold» */
    soldCooked: ["soldCooked"],
    soldFried: ["soldFried"],
    inv: ["invoiceSeq"],
  };
  const NODES = COLS.concat(["stock", "cfg", "cnt", "meta"]);
  /* Qué puede escribir cada rol (se usa para generar las reglas de Firebase) */
  const EMP_NODES = [
    "sales",
    "pendingSales",
    "abonos",
    "clients",
    "stock",
    "cnt",
    "activityLog",
    "presence",
    "openOrders",
    "orderItems",
  ];
  const ADM_NODES = [
    "products",
    "expenses",
    "usageHistory",
    "mermas",
    "stockHistory",
    "arqueos",
    "cfg",
    "meta",
    "archives",
    "categories",
    "settings",
  ];
  /* Qué puede hacer un empleado en cada nodo. Es la misma fuente para las reglas de Firebase
     (rulesText) y para decidir qué sube este equipo (buildPush):
       create       → solo crear registros nuevos (no modificar ni borrar)
       createDelete → crear y borrar, no modificar
       rw           → leer y escribir
       none         → solo el administrador escribe */
  const EMP_MODE = {
    sales: "create",
    clients: "create",
    abonos: "create",
    pendingSales: "createDelete",
    activityLog: "createDelete",
  };
  const empMode = (n) =>
    EMP_NODES.indexOf(n) >= 0 ? EMP_MODE[n] || "rw" : "none";
  /* Una creación rechazada se vuelve a intentar pasado este tiempo (o al reconectar / «Reintentar») */
  const RETRY_MS = 60000;
  const LABEL = {
    local: "Modo local",
    connecting: "Conectando…",
    online: "Conectado en tiempo real",
    offline: "Sin conexión",
    error: "Error de sincronización",
    paused: "En pausa",
  };
  const LS = (k) => {
    try {
      return localStorage.getItem(k);
    } catch (e) {
      return null;
    }
  };
  const LSset = (k, v) => {
    try {
      localStorage.setItem(k, v);
      return true;
    } catch (e) {
      return false;
    }
  };
  const LSdel = (k) => {
    try {
      localStorage.removeItem(k);
    } catch (e) {}
  };

  let app = null,
    db = null,
    ref = null,
    auth = null,
    user = null,
    staff = null,
    me = null,
    accountsCloud = false,
    staffKnown = false,
    dbStarted = false,
    booted = false,
    offset = 0;
  let connected = false,
    ready = false,
    paused = false,
    first = false,
    deniedNotified = false,
    dbUid = null,
    listenFailed = false;
  const denied = new Set();
  let R = {},
    got = {},
    shadow = {},
    status = "local",
    statusMsg = "",
    authNote = "",
    lastSync = null,
    devices = [],
    pendingWrites = 0;
  let pushT = null,
    pullT = null,
    shT = null,
    notifiedOffline = false,
    errShown = false;
  let dirty = true, /* hubo cambios aquí desde la última revisión que no encontró nada por subir */
    lastCheck = 0;
  const inflight = new Set();
  /* Registros que la nube rechazó (sin permiso): ruta → { h: huella de lo enviado, t: cuándo }.
     Se conservan en este equipo y se reintentan; no bloquean el resto del nodo. */
  const rejected = new Map();
  /* Huella de la forma normalizada (tras clean) de cada registro remoto: ruta → [huella cruda, huella normalizada] */
  const normCache = new Map();
  let invDeniedAt = 0;
  const t0 = Date.now();
  const storeId = (() => {
    const c = LS("pos_store_code");
    return /^[A-Za-z0-9_-]{3,40}$/.test(c || "") ? c : "principal";
  })();
  const shKey = "pos_shadow_" + storeId;
  const deviceId = (() => {
    let d = LS("pos_device_id");
    if (!d) {
      d =
        "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      LSset("pos_device_id", d);
    }
    return d;
  })();

  /* ---------- utilidades ---------- */
  function hash(s) {
    let h1 = 0xdeadbeef,
      h2 = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 =
      Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
      Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 =
      Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
      Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (
      (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36) + "." + s.length
    );
  }
  const key = (id) => String(id).replace(/[.#$\[\]\/\s]/g, "_");
  const getPath = (o, p) => p.reduce((a, k) => (a == null ? a : a[k]), o);
  const setPath = (o, p, v) => {
    let a = o;
    for (let i = 0; i < p.length - 1; i++) {
      if (a[p[i]] == null) a[p[i]] = {};
      a = a[p[i]];
    }
    a[p[p.length - 1]] = v;
  };
  function ser(e, c) {
    if (c === "products") {
      const { stock, ...r } = e;
      return JSON.stringify(r);
    }
    return JSON.stringify(e);
  }
  function orderOf(e) {
    return e._o != null
      ? e._o
      : e.timestamp != null
        ? e.timestamp
        : e.createdAt != null
          ? e.createdAt
          : e.time != null
            ? e.time
            : 0;
  }
  function sortCol(c, list) {
    return c === "activityLog"
      ? list.sort((a, b) => (b.time || 0) - (a.time || 0))
      : list.sort((a, b) => orderOf(a) - orderOf(b));
  }
  function loadShadow() {
    try {
      return JSON.parse(LS(shKey) || "{}") || {};
    } catch (e) {
      return {};
    }
  }
  function modalOpen() {
    const m = document.getElementById("syncModal");
    return !!(m && m.classList.contains("active"));
  }

  /* ---------- estado visual ---------- */
  function setStatus(s, msg) {
    status = s;
    statusMsg = msg || "";
    refreshIndicator();
    if (modalOpen()) renderModal();
    endWait();
  }
  /* ¿Equipo sin datos que espera los primeros de la nube? (la app muestra esqueletos). Deja de ser
     cierto al llegar datos, al confirmarse que no hay, sin conexión, con error o a los 20 s. */
  const WAIT_MS = 20000;
  let waitFrom = 0,
    waitOn = false;
  function waitingFirst() {
    if (ready || paused || status !== "connecting" || !app || Object.keys(shadow).length) return false;
    const S = app.state;
    if (["sales", "pendingSales", "clients", "expenses"].some((c) => (S[c] || []).length)) return false;
    if (!waitFrom) {
      waitFrom = Date.now();
      setTimeout(endWait, WAIT_MS + 50);
    }
    const wait = Date.now() - waitFrom < WAIT_MS;
    if (wait) waitOn = true;
    return wait;
  }
  function endWait() {
    if (!waitOn || waitingFirst()) return;
    waitOn = false;
    if (app.currentRole) app.render();
  }
  /* Cambios de este equipo que aún no están en la nube: lo que falta por enviar, lo que se está
     enviando (sin confirmar) y lo que la nube rechazó. */
  function pendingInfo(known) {
    let pending = known || 0;
    try {
      if (known === undefined && app && app.state && ready && !paused) {
        pending = Object.keys(buildPush(true).up).length;
      }
    } catch (e) {}
    const busy = new Set();
    inflight.forEach((u) => u.forEach(([p]) => busy.add(p)));
    return { pending: pending + busy.size, rejected: rejected.size };
  }
  const plural = (n, one, many) => n + " " + (n === 1 ? one : many);
  function pendingText(pi) {
    const parts = [];
    if (pi.pending)
      parts.push(plural(pi.pending, "cambio pendiente", "cambios pendientes") + " de subir");
    if (pi.rejected)
      parts.push(
        plural(pi.rejected, "cambio rechazado", "cambios rechazados") +
          " por permisos (se guardan en este equipo)",
      );
    return parts.join(" · ");
  }
  /* Punto del botón ☁️: conectado pero con cambios sin subir no se muestra en verde.
     `known`: cuántos cambios faltan, si quien llama lo acaba de calcular. */
  function refreshIndicator(known) {
    let cls = status,
      title = "Sincronización: " + LABEL[status];
    if (status === "online" || status === "offline") {
      const pi = pendingInfo(known);
      if (pi.rejected) cls = "error";
      else if (pi.pending && status === "online") cls = "connecting";
      const t = pendingText(pi);
      if (t) title += " · " + t;
    }
    const d = document.getElementById("cloudDot");
    if (d) d.className = "cloud-dot " + cls;
    const b = document.getElementById("cloudBtn");
    if (b) b.title = title;
  }
  function fail(e) {
    const code = (e && (e.code || e.message)) || String(e);
    setStatus(
      "error",
      "Firebase rechazó la operación (" +
        code +
        "). Revisa las reglas de la base de datos y la autenticación.",
    );
    if (!errShown && typeof Toast !== "undefined") {
      errShown = true;
      Toast.error("No se pudo sincronizar: " + code);
    }
  }

  /* ---------- preparar / aplanar estado local ---------- */
  function prep() {
    const S = app.state;
    let n = 0;
    COLS.forEach((c) => {
      if (!Array.isArray(S[c])) S[c] = [];
    });
    S.activityLog.forEach((e) => {
      if (!e.id)
        e.id =
          "L" + (e.time || Date.now()) + Math.random().toString(36).slice(2, 6);
    });
    S.products.forEach((p) => {
      if (p._o == null) {
        const m = /^prod-(\d+)$/.exec(p.id);
        p._o = m ? +m[1] : Utils.now() + n++;
      }
    });
  }
  /* Una venta no puede estar a la vez en «ventas» y en «pendientes» (dos cajas la movieron a la vez).
     Manda el campo status: pagado → ventas; pendiente → pendientes. Devuelve cuántas quitó. */
  function dedupeSales() {
    const S = app.state;
    if (!Array.isArray(S.sales) || !Array.isArray(S.pendingSales)) return 0;
    const inSales = new Set(S.sales.map((x) => x.id));
    const inPend = new Set(S.pendingSales.map((x) => x.id));
    const p0 = S.pendingSales.length,
      s0 = S.sales.length;
    S.pendingSales = S.pendingSales.filter((x) => !(x.status === "pagado" && inSales.has(x.id)));
    /* Quitar de ventas solo lo hace el admin (las reglas no dejan a un empleado borrar ventas) */
    if (app.currentRole === "admin")
      S.sales = S.sales.filter((x) => !(x.status === "pendiente" && inPend.has(x.id)));
    /* Si aún queda repetida (la copia vieja dice «pendiente» y la otra «pagado»), gana la pagada */
    const sIds = new Set(S.sales.filter((x) => x.status !== "pendiente").map((x) => x.id));
    S.pendingSales = S.pendingSales.filter((x) => !sIds.has(x.id));
    return p0 - S.pendingSales.length + (s0 - S.sales.length);
  }
  function flat() {
    prep();
    dedupeSales();
    const S = app.state,
      ent = {},
      num = {};
    COLS.forEach((c) =>
      S[c].forEach((e) => {
        ent[c + "/" + key(e.id)] = ser(e, c);
      }),
    );
    S.products.forEach((p) => {
      num["stock/" + key(p.id)] = +p.stock || 0;
    });
    CFG_KEYS.forEach((k) => {
      num["cfg/" + k] = +S[k] || 0;
    });
    Object.keys(CNT).forEach((k) => {
      num["cnt/" + k] = +getPath(S, CNT[k]) || 0;
    });
    return { ent, num };
  }

  /* ---------- ENVIAR cambios locales ---------- */
  /* ¿Este equipo trabaja con las reglas de empleado? (con cuentas y sin ser administrador) */
  const restricted = () =>
    !!(app && accountsMode() && app.currentRole !== "admin");
  /* ¿El usuario NO puede modificar registros que ya existen en esta colección? (lo de la nube manda) */
  const locked = (c) => restricted() && empMode(c) !== "rw";
  const inRemote = (p) => {
    const i = p.indexOf("/");
    const node = R[p.slice(0, i)];
    return !!(node && typeof node === "object" && node[p.slice(i + 1)] !== undefined);
  };
  /* Un registro rechazado espera RETRY_MS antes de reintentarse, salvo que haya cambiado */
  function onHold(p, h) {
    const r = rejected.get(p);
    if (!r) return false;
    if (r.h !== h) {
      rejected.delete(p);
      return false;
    }
    return Date.now() - r.t < RETRY_MS;
  }
  /* dry = true: solo cuenta lo que falta por subir (no toca el shadow) */
  function buildPush(dry) {
    const { ent, num } = flat();
    const up = {},
      undo = [];
    const setSh = dry
      ? () => {}
      : (p, v) => {
          undo.push([
            p,
            Object.prototype.hasOwnProperty.call(shadow, p) ? shadow[p] : undefined,
          ]);
          if (v === undefined) delete shadow[p];
          else shadow[p] = v;
        };
    const emp = restricted();
    /* Empleado: nada en nodos del administrador; en ventas, clientes y abonos solo registros
       cuyo id aún no está en la nube (crear, nunca modificar). Así una diferencia de forma o
       una edición local nunca se manda como «update» que las reglas rechazan. */
    const mayWrite = (p) => {
      const top = p.split("/")[0];
      if (denied.has(top)) return false;
      if (!emp) return true;
      const m = empMode(top);
      if (m === "none") return false;
      if (m === "rw") return true;
      return !inRemote(p);
    };
    const mayDelete = (p) => {
      const top = p.split("/")[0];
      if (denied.has(top)) return false;
      if (!emp) return true;
      const m = empMode(top);
      return m === "rw" || m === "createDelete";
    };
    /* Lo rechazado que ya no existe en este equipo deja de contarse */
    if (!dry)
      rejected.forEach((r, p) => {
        const top = p.split("/")[0];
        if (COLS.indexOf(top) >= 0 && !(p in ent)) rejected.delete(p);
      });
    for (const p in ent) {
      if (!mayWrite(p)) continue;
      const h = hash(ent[p]);
      if (shadow[p] !== h) {
        if (onHold(p, h)) continue;
        up[p] = ent[p];
        setSh(p, h);
      }
    }
    Object.keys(shadow).forEach((p) => {
      const top = p.split("/")[0];
      if (
        (COLS.indexOf(top) >= 0 && !(p in ent)) ||
        (top === "stock" && !(p in num))
      ) {
        if (!mayDelete(p)) return;
        up[p] = null;
        setSh(p, undefined);
      }
    });
    for (const p in num) {
      const v = num[p],
        top = p.split("/")[0];
      if (denied.has(top)) continue;
      if (emp && empMode(top) === "none") continue;
      if (onHold(p, "n")) continue;
      if (top === "cfg") {
        if (shadow[p] !== v) {
          up[p] = v;
          setSh(p, v);
        }
      } else {
        const sv = shadow[p] || 0;
        if (v !== sv) {
          up[p] = dry ? v - sv : firebase.database.ServerValue.increment(v - sv);
          setSh(p, v);
        }
      }
    }
    return { up, undo };
  }
  function revert(undo) {
    dirty = true; /* no llegó a la nube: la próxima revisión lo vuelve a enviar */
    undo
      .slice()
      .reverse()
      .forEach(([p, v]) => {
        if (v === undefined) delete shadow[p];
        else shadow[p] = v;
      });
  }
  function writeShadow() {
    clearTimeout(shT);
    const copy = { ...shadow };
    inflight.forEach((u) => {
      u.slice()
        .reverse()
        .forEach(([p, v]) => {
          if (v === undefined) delete copy[p];
          else copy[p] = v;
        });
    });
    LSset(shKey, JSON.stringify(copy));
  }
  function persistShadow() {
    clearTimeout(shT);
    shT = setTimeout(writeShadow, 400);
  }
  const readDenied = new Set();
  const NODE_LABEL = {
    categories: "categorías",
    settings: "ajustes de factura",
    products: "productos",
    sales: "ventas",
    pendingSales: "pendientes",
    abonos: "abonos",
    clients: "clientes",
    openOrders: "mesas",
    orderItems: "pedidos de mesa",
  };
  let permNote = "";
  function noteDenied() {
    const list = Array.from(readDenied).map((n) => NODE_LABEL[n] || n);
    permNote =
      "Las reglas de Firebase no permiten: " +
      list.join(", ") +
      ". Lo demás sí se sincroniza. Pega las reglas nuevas (Sincronización → Opciones avanzadas → Reglas).";
    if (modalOpen()) renderModal();
    clearTimeout(noteDenied.t);
    noteDenied.t = setTimeout(() => {
      Toast.warning("Faltan permisos en Firebase para: " + list.join(", "));
    }, 300);
  }
  /* Datos que llegan de la nube: ids seguros y valores conocidos (evita inyectar código) */
  const SAFE_ID = /^[\w.-]{1,64}$/;
  function clean(c, e) {
    if (!e || typeof e !== "object") return null;
    if (e.id != null && !SAFE_ID.test(String(e.id))) return null;
    if (c === "sales" || c === "pendingSales") {
      if (!["pagado", "pendiente"].includes(e.status))
        e.status = c === "sales" ? "pagado" : "pendiente";
      if (!["efectivo", "transferencia", "mixto"].includes(e.paymentMethod))
        e.paymentMethod = "efectivo";
      if (e.clientId != null && !SAFE_ID.test(String(e.clientId)))
        e.clientId = null;
      (e.items || []).forEach((i) => delete i.image);
      if (e.invoiceName != null) e.invoiceName = String(e.invoiceName).slice(0, 40);
      e.abonado = Math.max(0, +e.abonado || 0);
      /* Domicilio (2.11.0): se normaliza SOLO si la venta lo trae. Nunca se agrega a las demás: un
         campo nuevo por defecto cambiaría su huella y parecería una modificación por subir. */
      if ("delivery" in e) {
        const d = e.delivery;
        if (d && typeof d === "object") {
          const fee = +d.fee;
          e.delivery = {
            fee: Number.isFinite(fee) ? Math.max(0, fee) : 0,
            address: String(d.address == null ? "" : d.address).slice(0, 120),
          };
        } else delete e.delivery;
      }
    }
    if (c === "abonos") {
      if (e.clientId != null && !SAFE_ID.test(String(e.clientId))) e.clientId = null;
      e.monto = Math.max(0, +e.monto || 0);
      if (!e.monto) return null;
      if (!["efectivo", "transferencia", "mixto"].includes(e.paymentMethod))
        e.paymentMethod = "efectivo";
      e.mixtoEfectivo = Math.max(0, +e.mixtoEfectivo || 0);
      e.timestamp = +e.timestamp || 0;
      e.user = String(e.user || "").slice(0, 40);
      e.clientName = String(e.clientName || "").slice(0, 60);
      e.saleIds = (Array.isArray(e.saleIds) ? e.saleIds : [])
        .filter((x) => SAFE_ID.test(String(x)))
        .map(String);
      e.applied = (Array.isArray(e.applied) ? e.applied : [])
        .filter((x) => x && SAFE_ID.test(String(x.id)))
        .map((x) => ({ id: String(x.id), m: +x.m || 0 }));
    }
    if (c === "products" && e.subgroup != null) {
      e.subgroup = String(e.subgroup).trim().slice(0, 30);
      if (!e.subgroup) delete e.subgroup;
    }
    if (c === "orderItems") {
      if (!SAFE_ID.test(String(e.orderId || ""))) return null;
      if (e.productId != null && !SAFE_ID.test(String(e.productId))) return null;
      if (e.variantId != null && !SAFE_ID.test(String(e.variantId)))
        e.variantId = null;
      if (e.cartKey != null && !/^[\w.-]{1,130}$/.test(String(e.cartKey)))
        e.cartKey = null;
      if (e.batch != null && !SAFE_ID.test(String(e.batch))) e.batch = null;
      e.quantity = Math.max(0, Math.round(+e.quantity || 0));
      e.price = +e.price || 0;
      e.chickenUnits = +e.chickenUnits || 0;
      if (!["raw", "cooked", "fried"].includes(e.chickenSource))
        e.chickenSource = null;
      if (!e.quantity) return null;
    }
    if (c === "openOrders") {
      e.table = e.table ? Math.round(+e.table) || null : null;
      e.name = e.name == null ? null : String(e.name).slice(0, 40);
    }
    return e;
  }
  const isDenied = (e) =>
    !!(
      e &&
      (e.code === "PERMISSION_DENIED" ||
        /permission_denied/i.test(e.message || ""))
    );
  /* Vuelve a poner en este equipo la copia de la nube de UN registro (una modificación o un
     borrado que la nube no permitió). Lo demás del nodo no se toca. */
  function restoreRecord(c, k) {
    const S = app.state;
    const list = Array.isArray(S[c]) ? S[c] : (S[c] = []);
    const i = list.findIndex((e) => key(e.id) === k);
    const str = (R[c] || {})[k];
    let e = null;
    try {
      e = str !== undefined ? clean(c, JSON.parse(str)) : null;
    } catch (x) {}
    if (!e) return;
    if (c === "products") e.stock = i >= 0 ? list[i].stock : e.stock || 0;
    if (i >= 0) list[i] = e;
    else list.push(e);
    S[c] = sortCol(c, list);
    shadow[c + "/" + k] = hash(ser(e, c));
    app.persistLocal();
    if (app.currentRole) app.render();
  }
  function noteRejected() {
    if (deniedNotified || !rejected.size) return;
    deniedNotified = true;
    Toast.warning(
      "La nube no aceptó " +
        plural(rejected.size, "cambio", "cambios") +
        " (tu cuenta no tiene permiso). Se guardan en este equipo y se reintentan.",
    );
  }
  /* La nube rechazó esta ruta. Una creación se conserva y se reintenta luego; una modificación
     o un borrado no permitidos se deshacen trayendo la copia de la nube de ese registro. */
  function onRejected(p, v, undo) {
    revert(undo.filter(([q]) => q === p));
    const i = p.indexOf("/"),
      top = p.slice(0, i),
      k = p.slice(i + 1);
    if (COLS.indexOf(top) >= 0) {
      if (inRemote(p)) {
        restoreRecord(top, k);
        rejected.delete(p);
      } else if (v !== null) rejected.set(p, { h: hash(v), t: Date.now() });
    } else rejected.set(p, { h: "n", t: Date.now() });
  }
  /* Envía un grupo; si la nube lo rechaza por permisos lo parte en mitades hasta aislar el
     registro rechazado (un update de varias rutas es todo o nada en Firebase). */
  async function sendPart(part, undo) {
    const keys = Object.keys(part);
    if (!keys.length) return;
    try {
      await ref.update(part);
      lastSync = Date.now();
      keys.forEach((k) => rejected.delete(k));
    } catch (e) {
      if (!isDenied(e)) {
        revert(undo.filter(([p]) => keys.indexOf(p) >= 0));
        fail(e);
        return;
      }
      if (keys.length === 1) {
        onRejected(keys[0], part[keys[0]], undo);
        return;
      }
      const half = Math.ceil(keys.length / 2);
      const pick = (ks) => ks.reduce((o, k) => ((o[k] = part[k]), o), {});
      await sendPart(pick(keys.slice(0, half)), undo);
      await sendPart(pick(keys.slice(half)), undo);
    }
  }
  async function sendAll(up, undo) {
    try {
      await ref.update(up);
      lastSync = Date.now();
      Object.keys(up).forEach((k) => rejected.delete(k));
      return;
    } catch (e) {
      if (!isDenied(e)) {
        revert(undo);
        fail(e);
        return;
      }
    }
    const groups = {};
    Object.keys(up).forEach((k) => {
      const t = k.split("/")[0];
      (groups[t] = groups[t] || {})[k] = up[k];
    });
    for (const top of Object.keys(groups)) await sendPart(groups[top], undo);
    noteRejected();
  }
  function push() {
    if (!ready || paused || !ref) return;
    const { up, undo } = buildPush();
    lastCheck = Date.now();
    if (!Object.keys(up).length) {
      dirty = false;
      refreshIndicator(0);
      return;
    }
    inflight.add(undo);
    pendingWrites++;
    persistShadow();
    refreshIndicator();
    sendAll(up, undo)
      .catch((e) => fail(e))
      .then(() => {
        inflight.delete(undo);
        writeShadow(); /* guardar ya: si la app se cierra, no se vuelve a aplicar el cambio */
        pendingWrites--;
        refreshIndicator();
        if (modalOpen()) renderModal();
        /* Si llegaron cambios mientras se enviaba, se revisan ahora */
        if (first) queuePull();
      });
  }
  /* Reserva el siguiente número de factura en la nube con una transacción (atómica entre cajas).
     Devuelve el número, o null si no hay conexión/permiso (la app usa entonces uno provisional). */
  async function reserveInvoice(floor) {
    if (!ready || !ref || status !== "online" || denied.has("cnt")) return null;
    if (Date.now() - invDeniedAt < RETRY_MS) return null;
    try {
      const res = await withTimeout(
        ref.child("cnt/inv").transaction((v) => Math.max(+v || 0, +floor || 0) + 1),
        3500,
      );
      if (!res || !res.committed) return null;
      const n = +res.snapshot.val();
      if (!n) return null;
      shadow["cnt/inv"] = n; /* ya está en la nube: no subir otro incremento */
      persistShadow();
      return n;
    } catch (e) {
      /* Sin permiso: número provisional por un rato (los demás contadores siguen subiendo) */
      if (isDenied(e)) invDeniedAt = Date.now();
      return null;
    }
  }
  /* Marca renglones de mesa como enviados a la comanda (printedAt). En la nube se cambia solo ese
     campo, sobre la copia que haya allá y con una transacción: si otra caja ya cobró o quitó el
     renglón no vuelve a aparecer, y si cambió su cantidad no se pisa. Los renglones que aún no han
     subido llevan la marca en su envío normal. */
  function markPrinted(items, ts) {
    const can = ready && !paused && ref && !denied.has("orderItems");
    items.forEach((e) => {
      const p = "orderItems/" + key(e.id);
      const synced = can && inRemote(p) && shadow[p] === hash(ser(e, "orderItems"));
      e.printedAt = ts;
      if (!synced) return;
      shadow[p] = hash(ser(e, "orderItems"));
      ref
        .child(p)
        .transaction((cur) => {
          if (cur == null) return undefined; /* ya no está en la mesa */
          try {
            const o = JSON.parse(cur);
            if (o.printedAt) return undefined;
            o.printedAt = ts;
            return JSON.stringify(o);
          } catch (x) {
            return undefined;
          }
        })
        .catch(() => {});
    });
    if (can) persistShadow();
  }
  const deviceTag = () => deviceId.slice(-2).toUpperCase();
  function schedulePush() {
    dirty = true;
    if (!ready) return;
    clearTimeout(pushT);
    pushT = setTimeout(push, 120);
  }

  /* Revisión cada 30 s: reintenta lo que no se pudo enviar y sube la actividad. Comparar todo es lento,
     así que se salta si no hubo cambios aquí ni queda nada por enviar. Cada 5 min se revisa igual,
     por si algo cambió sin avisar con saveState(). */
  function tick() {
    if (dirty || rejected.size || inflight.size || Date.now() - lastCheck > 290000) schedulePush();
  }

  /* ---------- RECIBIR cambios remotos ---------- */
  /* Huella de un registro remoto en la forma que queda en este equipo (después de clean).
     El shadow guarda esta huella: así la normalización (p. ej. abonado: 0) nunca parece un
     cambio local que haya que subir. */
  function remoteHash(c, k, str) {
    const p = c + "/" + k,
      rh = hash(str),
      m = normCache.get(p);
    if (m && m[0] === rh) return m[1];
    let nh = rh;
    try {
      const e = clean(c, JSON.parse(str));
      if (e) nh = hash(ser(e, c));
    } catch (x) {}
    normCache.set(p, [rh, nh]);
    return nh;
  }
  function reconcile(adopt, only) {
    prep();
    const S = app.state;
    let changed = false,
      newSales = 0;
    const want = (n) => !readDenied.has(n) && (!only || only.has(n));
    /* Rutas que este equipo está enviando: se revisan cuando la nube confirme */
    const busy = new Set();
    inflight.forEach((u) => u.forEach(([p]) => busy.add(p)));
    COLS.forEach((c) => {
      if (!want(c)) return;
      const rm = R[c] || {};
      if (adopt) {
        const out = [];
        for (const k in rm) {
          try {
            const ce = clean(c, JSON.parse(rm[k]));
            if (ce) {
              out.push(ce);
              shadow[c + "/" + k] = hash(ser(ce, c));
            }
          } catch (e) {}
        }
        Object.keys(shadow).forEach((p) => {
          if (p.indexOf(c + "/") === 0 && !(p.slice(c.length + 1) in rm))
            delete shadow[p];
        });
        if (c === "products") {
          /* El stock viaja aparte (nodo «stock»): conservar el local para no ponerlo en 0 */
          const prev = new Map((S.products || []).map((p) => [p.id, p.stock]));
          const rs0 = R.stock || {};
          out.forEach((p) => {
            const r = rs0[key(p.id)];
            p.stock =
              r !== undefined
                ? +r
                : prev.has(p.id)
                  ? prev.get(p.id)
                  : p.stock || 0;
          });
        }
        S[c] = sortCol(c, out);
        changed = true;
        return;
      }
      const list = S[c],
        byKey = new Map(list.map((e) => [key(e.id), e]));
      let lc = false;
      /* Empleado en ventas, pendientes, clientes, abonos y nodos del admin: no puede modificar lo
         que ya está en la nube, así que la copia de la nube manda (también si aquí difiere). */
      const lk = locked(c);
      for (const k in rm) {
        const str = rm[k],
          p = c + "/" + k,
          sS = shadow[p];
        if (busy.has(p)) continue;
        const sR = remoteHash(c, k, str);
        const loc = byKey.get(k);
        if (sR === sS && !(lk && loc && hash(ser(loc, c)) !== sR)) continue;
        let e;
        try {
          e = clean(c, JSON.parse(str));
        } catch (x) {
          continue;
        }
        if (!e) continue;
        if (!loc) {
          list.push(e);
          byKey.set(k, e);
          lc = true;
          if ((c === "sales" || c === "pendingSales") && sS === undefined) newSales++;
          shadow[p] = sR;
        } else {
          const sL = hash(ser(loc, c));
          if (sL !== sR && (sL === sS || lk)) {
            if (c === "products") e.stock = loc.stock;
            list[list.indexOf(loc)] = e;
            byKey.set(k, e);
            lc = true;
          }
          shadow[p] = sR;
        }
      }
      Object.keys(shadow).forEach((p) => {
        if (p.indexOf(c + "/") !== 0) return;
        const k = p.slice(c.length + 1);
        if (k in rm || busy.has(p)) return;
        const loc = byKey.get(k);
        /* Se borró en la nube: aquí se quita si no se cambió desde la última sincronización
           (o, para un empleado, siempre: no puede conservar una versión distinta) */
        if (loc && (hash(ser(loc, c)) === shadow[p] || lk)) {
          list.splice(list.indexOf(loc), 1);
          byKey.delete(k);
          lc = true;
        }
        delete shadow[p];
      });
      if (lc) {
        S[c] = sortCol(c, list);
        changed = true;
      }
    });
    /* stock por producto (contador) */
    const rs = R.stock || {};
    if (want("stock"))
      S.products.forEach((p) => {
        const k = key(p.id),
          path = "stock/" + k;
        if (!adopt && busy.has(path)) return;
        let rv = rs[k];
        if (rv === undefined) {
          if (p.stock == null) p.stock = 0;
          return;
        }
        rv = +rv;
        const sv = shadow[path];
        if (adopt || sv === undefined) {
          if (p.stock !== rv) {
            p.stock = rv;
            changed = true;
          }
        } else if (rv !== sv) {
          p.stock = (+p.stock || 0) + (rv - sv);
          changed = true;
        }
        shadow[path] = rv;
      });
    /* contadores de pollos */
    const rc = R.cnt || {};
    if (want("cnt"))
      Object.keys(CNT).forEach((k) => {
        if (rc[k] === undefined) return;
        if (!adopt && busy.has("cnt/" + k)) return;
        const rv = +rc[k],
          sv = shadow["cnt/" + k],
          cur = +getPath(S, CNT[k]) || 0;
        if (adopt || sv === undefined) {
          if (cur !== rv) {
            setPath(S, CNT[k], rv);
            changed = true;
          }
        } else if (rv !== sv) {
          setPath(S, CNT[k], cur + (rv - sv));
          changed = true;
        }
        shadow["cnt/" + k] = rv;
      });
    /* ajustes (último en escribir gana) */
    const rf = R.cfg || {};
    if (want("cfg"))
      CFG_KEYS.forEach((k) => {
        if (rf[k] === undefined) return;
        const rv = +rf[k],
          sv = shadow["cfg/" + k];
        if (adopt || sv === undefined || (+S[k] || 0) === sv) {
          if (S[k] !== rv) {
            S[k] = rv;
            changed = true;
          }
        }
        shadow["cfg/" + k] = rv;
      });
    if (dedupeSales()) changed = true;
    if (changed) {
      app.persistLocal();
      persistShadow();
      if (app.currentRole) app.render();
      if (newSales > 0 && !adopt)
        Toast.info(
          '' +
            (newSales === 1
              ? "Nueva venta registrada"
              : newSales + " ventas nuevas") +
            " desde otro dispositivo",
        );
    }
    lastSync = Date.now();
    schedulePush();
  }

  function onFirst() {
    const hasRemote = !!(R.meta && R.meta.initAt);
    const hasShadow = Object.keys(shadow).length > 0;
    const S = app.state;
    if (!hasRemote) {
      shadow = {};
      ready = true;
      const { up, undo } = buildPush();
      up["meta/initAt"] = firebase.database.ServerValue.TIMESTAMP;
      inflight.add(undo);
      pendingWrites++;
      ref
        .update(up)
        .then(() => {
          lastSync = Date.now();
          inflight.delete(undo);
          persistShadow();
        })
        .catch((e) => {
          inflight.delete(undo);
          revert(undo);
          fail(e);
        })
        .then(() => {
          pendingWrites--;
          if (modalOpen()) renderModal();
        });
      setStatus(connected ? "online" : "offline");
      return;
    }
    if (!hasShadow) {
      const nontrivial =
        S.sales.length ||
        S.pendingSales.length ||
        S.clients.length ||
        S.expenses.length ||
        S.usageHistory.length ||
        S.mermas.length;
      if (nontrivial) {
        if (
          !confirm(
            "Este dispositivo tiene datos propios y la nube ya tiene los datos del negocio.\n\nAceptar = usar los datos de la nube (recomendado; se guarda una copia de seguridad de este dispositivo).\nCancelar = no sincronizar en este dispositivo.",
          )
        ) {
          paused = true;
          setStatus(
            "paused",
            "Elegiste no sincronizar. Pulsa «Reintentar» cuando quieras unirte a la nube.",
          );
          return;
        }
        LSset("pos_state_before_cloud", JSON.stringify(S));
      }
      reconcile(true);
    } else reconcile(false);
    ready = true;
    /* Recuperación: ventas, pendientes, clientes o abonos de este equipo que nunca llegaron a la
       nube (no están allá ni se sincronizaron antes) se suben ahora como registros nuevos. */
    if (hasShadow) {
      const lost = ["sales", "pendingSales", "clients", "abonos"].reduce(
        (n, c) =>
          n +
          (S[c] || []).filter((e) => {
            const p = c + "/" + key(e.id);
            return !inRemote(p) && shadow[p] === undefined;
          }).length,
        0,
      );
      if (lost)
        Toast.info(
          "Subiendo a la nube " +
            (lost === 1
              ? "1 registro de este equipo que no había llegado"
              : lost + " registros de este equipo que no habían llegado"),
        );
    }
    setStatus(connected ? "online" : "offline");
    schedulePush();
  }

  function onRemote() {
    if (paused || !ref) return;
    if (NODES.some((n) => !got[n])) return;
    if (!first) {
      first = true;
      onFirst();
      return;
    }
    reconcile(false);
  }
  function queuePull() {
    clearTimeout(pullT);
    pullT = setTimeout(onRemote, 40);
  }

  function onConn() {
    if (!db) return;
    if (connected) {
      const p = ref.child("presence/" + deviceId);
      try {
        const od = p.onDisconnect().remove();
        if (od && od.catch) od.catch(() => {});
      } catch (x) {}
      p.set({
        k: /Mobi|Android|iPhone/i.test(navigator.userAgent)
          ? "Celular"
          : "Computador",
        t: firebase.database.ServerValue.TIMESTAMP,
      }).catch(() => {});
      if (notifiedOffline) {
        notifiedOffline = false;
        Toast.success("Conexión restablecida");
      }
      if (ready) {
        /* Al reconectar se reintenta también lo que la nube había rechazado */
        rejected.clear();
        setStatus("online");
        schedulePush();
      } else if (!paused && status !== "error") setStatus("connecting");
    } else {
      if (ready) {
        setStatus("offline");
        if (!notifiedOffline) {
          notifiedOffline = true;
          Toast.warning(
            "Sin conexión: tus cambios se guardan y se enviarán al reconectar",
          );
        }
      } else if (!paused && status !== "error")
        setStatus(Date.now() - t0 > 6000 ? "offline" : "connecting");
    }
  }

  /* ---------- carga del SDK e inicio ---------- */
  function loadScript(src, ms) {
    return new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = src;
      const t = setTimeout(() => rej(new Error("tiempo agotado")), ms || 15000);
      s.onload = () => {
        clearTimeout(t);
        res();
      };
      s.onerror = () => {
        clearTimeout(t);
        rej(new Error("no se pudo descargar " + src.split("/").pop()));
      };
      document.head.appendChild(s);
    });
  }
  async function loadOne(f) {
    try {
      await loadScript(FIREBASE_SDK_LOCAL + f, 6000);
    } catch (e) {
      await loadScript(FIREBASE_SDK_URL + f);
    }
  }
  async function loadSdk() {
    if (window.firebase && firebase.database) return;
    await loadOne("firebase-app-compat.js");
    await Promise.all([
      loadOne("firebase-database-compat.js"),
      loadOne("firebase-auth-compat.js").catch(() => {}),
    ]);
  }
  function withTimeout(p, ms, code) {
    return Promise.race([
      p,
      new Promise((_, rj) =>
        setTimeout(() => rj({ code: code || "timeout" }), ms),
      ),
    ]);
  }
  const accountsFlag = () => LS("pos_accounts") === "1";
  const accountsMode = () =>
    accountsFlag() || accountsCloud || !!(staff && Object.keys(staff).length);
  const emailUser = () => !!(user && !user.isAnonymous);
  const myRole = () => {
    if (!emailUser()) return null;
    if (staffKnown) return me ? me.r : null;
    return LS("pos_role_" + user.uid);
  };
  function ensureDb() {
    const uid = user ? user.uid : null;
    if (dbStarted && (listenFailed || dbUid !== uid)) stopDb();
    listenFailed = false;
    startDb();
  }
  const failListen = (e) => {
    listenFailed = true;
    fail(e);
  };
  function startDb() {
    if (dbStarted) return;
    dbStarted = true;
    dbUid = user ? user.uid : null;
    db.ref(".info/connected").on("value", (s) => {
      connected = !!s.val();
      onConn();
    });
    db.ref(".info/serverTimeOffset").on(
      "value",
      (s) => {
        offset = +s.val() || 0;
      },
      () => {},
    );
    NODES.forEach((n) =>
      ref.child(n).on(
        "value",
        (snap) => {
          R[n] = snap.val();
          got[n] = 1;
          queuePull();
        },
        (e) => {
          /* Un nodo sin permiso (reglas viejas) no debe detener toda la sincronización */
          if (!isDenied(e)) return failListen(e);
          readDenied.add(n);
          denied.add(n);
          got[n] = 1;
          noteDenied();
          queuePull();
        },
      ),
    );
    ref.child("presence").on(
      "value",
      (snap) => {
        const v = snap.val() || {};
        devices = Object.keys(v).map((k) => Object.assign({ id: k }, v[k]));
        if (modalOpen()) renderModal();
      },
      () => {},
    );
    ref.child("staff").on(
      "value",
      (snap) => {
        staff = snap.val();
        if (staff && Object.keys(staff).length) {
          accountsCloud = true;
          LSset("pos_accounts", "1");
        }
        if (modalOpen()) renderModal();
      },
      () => {},
    );
    if (emailUser())
      ref.child("staff/" + user.uid).on(
        "value",
        (snap) => {
          me = snap.val();
          staffKnown = true;
          if (app && app.setAccountName) app.setAccountName(me && me.n);
          if (booted) gate();
          if (modalOpen()) renderModal();
        },
        () => {},
      );
    ref.child("accounts").on(
      "value",
      (snap) => {
        if (snap.val() === true) {
          accountsCloud = true;
          LSset("pos_accounts", "1");
        }
      },
      () => {},
    );
    setTimeout(() => {
      if (!connected && !ready && status === "connecting") setStatus("offline");
    }, 6500);
  }
  function stopDb() {
    if (!dbStarted) return;
    try {
      NODES.concat(["presence", "staff", "accounts"]).forEach((n) =>
        ref.child(n).off(),
      );
      if (user) ref.child("staff/" + user.uid).off();
      db.ref(".info/connected").off();
    } catch (e) {}
    dbStarted = false;
    ready = false;
    first = false;
    got = {};
    R = {};
    connected = false;
    clearTimeout(pushT);
    clearTimeout(pullT);
  }
  /* «accounts» y mi ficha en «staff» se leen a la vez (antes una esperaba a la otra) */
  async function readStaff() {
    if (!user || !ref) return;
    /* Cada lectura aparte: si falla o tarda (sin internet) queda null = «no se pudo confirmar».
       staffKnown solo es true cuando la nube SÍ respondió (aunque la respuesta sea «no existe»). */
    const quiet = (fn) => {
      try {
        return withTimeout(fn(), 7000).then(
          (s) => s,
          () => null,
        );
      } catch (e) {
        return Promise.resolve(null);
      }
    };
    const mail = emailUser();
    const [f, m] = await Promise.all([
      quiet(() => ref.child("accounts").once("value")),
      mail ? quiet(() => ref.child("staff/" + user.uid).once("value")) : null,
    ]);
    if (f && f.val() === true) {
      accountsCloud = true;
      LSset("pos_accounts", "1");
    }
    staffKnown = mail ? !!m : !!f;
    if (mail && m) me = m.val();
  }
  /* Cuenta elegida en esta pestaña: Firebase recuerda la última sesión, pero la app no entra
     sola con ella; la persona elige «Continuar como …» o entra con otra cuenta. */
  let chosenUid = null,
    expectLogin = false;
  const SS = (k) => {
    try {
      return sessionStorage.getItem(k);
    } catch (e) {
      return null;
    }
  };
  const SSset = (k, v) => {
    try {
      if (v == null) sessionStorage.removeItem(k);
      else sessionStorage.setItem(k, v);
    } catch (e) {}
  };
  /* ¿La app corre instalada (pantalla completa)? */
  function standalone() {
    try {
      return (
        (window.matchMedia && matchMedia("(display-mode: standalone)").matches) ||
        window.navigator.standalone === true
      );
    } catch (e) {
      return false;
    }
  }
  const keepFlag = () => LS("pos_keep_session") === "1";
  /* La elección de cuenta se guarda en el dispositivo (localStorage) en la app instalada o si la
     persona marcó «Mantener sesión en este dispositivo»; si no, solo vale para esta pestaña. */
  const persistent = () => standalone() || keepFlag();
  const SESSION_KEY = "pos_session";
  function isChosen() {
    return !!(
      user &&
      (chosenUid === user.uid ||
        SS("pos_chosen_uid") === user.uid ||
        (persistent() && LS("pos_chosen_uid") === user.uid))
    );
  }
  function markChosen() {
    if (!user) return;
    chosenUid = user.uid;
    SSset("pos_chosen_uid", user.uid);
    if (persistent()) LSset("pos_chosen_uid", user.uid);
  }
  /* Cerrar sesión (o elegir otra cuenta) borra todo lo recordado */
  function clearChosen() {
    chosenUid = null;
    SSset("pos_chosen_uid", null);
    LSdel("pos_chosen_uid");
    LSdel(SESSION_KEY);
  }
  /* Rol de la última vez: permite abrir la app al instante y confirmarlo por detrás */
  function saveSessionCache(role) {
    if (!persistent() || !user || !user.email) return;
    LSset(
      SESSION_KEY,
      JSON.stringify({ u: user.uid, r: role, e: user.email, n: (me && me.n) || "", s: storeId }),
    );
  }
  function readSessionCache() {
    try {
      const o = JSON.parse(LS(SESSION_KEY) || "null");
      if (
        o &&
        o.u &&
        (o.r === "admin" || o.r === "employee") &&
        o.s === storeId &&
        persistent() &&
        accountsFlag() &&
        LS("pos_chosen_uid") === o.u
      )
        return o;
    } catch (e) {}
    return null;
  }
  /* true mientras se entró con el rol guardado y aún no se confirmó con la nube */
  let provisional = false,
    provisionalRole = null,
    provisionalUid = null,
    authSettled = false; /* Firebase Auth ya dijo quién es (con usuario o sin él) */
  function optimisticEntry() {
    const c = readSessionCache();
    if (!c || !app || app.currentRole) return;
    provisional = true;
    provisionalRole = c.r;
    provisionalUid = c.u;
    app.loginFromCloud(c.r, c.e, c.n);
  }
  function syncKeepUI() {
    const row = $("accKeepRow"),
      cb = $("accKeep");
    if (!row || !cb) return;
    if (standalone()) {
      row.style.display = "none"; /* en la app instalada siempre se mantiene */
      return;
    }
    cb.checked = keepFlag();
    if (!cb.dataset.bound) {
      cb.dataset.bound = "1";
      cb.addEventListener("change", () => {
        LSset("pos_keep_session", cb.checked ? "1" : "0");
        if (!cb.checked) {
          LSdel("pos_chosen_uid");
          LSdel(SESSION_KEY);
        }
      });
    }
  }
  function knownEmails() {
    try {
      const a = JSON.parse(LS("pos_known_emails") || "[]");
      return Array.isArray(a) ? a.filter((x) => typeof x === "string") : [];
    } catch (e) {
      return [];
    }
  }
  function rememberEmail(e) {
    if (!e) return;
    const a = knownEmails().filter((x) => x !== e);
    a.unshift(e);
    LSset("pos_known_emails", JSON.stringify(a.slice(0, 8)));
  }
  function forgetEmail(e) {
    LSset(
      "pos_known_emails",
      JSON.stringify(knownEmails().filter((x) => x !== e)),
    );
    if (app && app.renderKnownAccounts) app.renderKnownAccounts();
  }
  /* Decide si se puede entrar: sin cuentas = modo anterior; con cuentas = hace falta sesión con correo y rol */
  function gate() {
    if (!app) return;
    const acc = accountsMode();
    dirty = true; /* pudo cambiar lo que esta cuenta puede subir */
    app.setAccountsMode(acc);
    if (!acc) {
      denied.clear();
      /* Se había entrado con el rol guardado y ya no se usan cuentas: se cierra ese acceso */
      if (provisional && app.currentRole) app.forceLogout();
      provisional = false;
      ensureDb();
      return;
    }
    if (!emailUser()) {
      /* Entrada rápida y Firebase Auth aún no responde (sin internet o lento): no se sabe si la
         sesión sigue vigente, así que se conserva el rol guardado y no se sincroniza todavía.
         Cuando Auth responda, onUser vuelve a pasar por aquí. */
      if (provisional && app.currentRole && !authSettled) {
        stopDb();
        setStatus("offline", "Sin conexión: trabajando con tu sesión guardada.");
        return;
      }
      stopDb();
      setStatus("paused", "Inicia sesión con tu cuenta para sincronizar.");
      if (provisional && app.currentRole && typeof Toast !== "undefined")
        Toast.warning("Tu sesión ya no es válida: vuelve a entrar");
      provisional = false;
      LSdel(SESSION_KEY);
      if (app.currentRole) app.forceLogout();
      if (app.showSessionOffer) app.showSessionOffer(null);
      return;
    }
    /* Firebase tiene a otra persona distinta de la guardada: se cierra el acceso rápido */
    if (provisional && provisionalUid && user.uid !== provisionalUid) {
      provisional = false;
      LSdel(SESSION_KEY);
      if (app.currentRole) app.forceLogout();
    }
    if (!isChosen()) {
      if (expectLogin) {
        expectLogin = false;
        markChosen();
      } else {
        stopDb();
        setStatus("paused", "Elige con qué cuenta entrar.");
        provisional = false;
        if (app.currentRole) app.forceLogout();
        if (app.showSessionOffer) app.showSessionOffer(user.email);
        return;
      }
    }
    if (app.showSessionOffer) app.showSessionOffer(null);
    let r = myRole();
    /* Entrada rápida con el rol guardado: si la nube no se pudo consultar (sin internet, error de
       red, tiempo agotado) se mantiene el rol guardado, también administrador. Solo cuando la nube
       RESPONDE (staffKnown) y dice otra cosa se cambia o se cierra el acceso. */
    if (provisional && !staffKnown && provisionalRole) r = provisionalRole;
    if (!r) {
      provisional = false;
      if (app.currentRole) app.forceLogout();
      if (staffKnown) {
        const uid = user.uid,
          mail = user.email;
        const done = () => {
          app.accountError(
            "Tu cuenta aún no tiene acceso a este negocio. Ya le enviamos una solicitud al administrador; vuelve a entrar cuando te apruebe.",
          );
          signOut();
        };
        ref
          .child("requests/" + uid)
          .set({ e: mail, t: Date.now() })
          .then(done, done);
      } else
        setStatus(
          "error",
          "No se pudo verificar tu cuenta. Revisa tu conexión.",
        );
      return;
    }
    if (r) {
      if (staffKnown) {
        LSset("pos_role_" + user.uid, r);
        saveSessionCache(r);
      }
      const was = app.currentRole;
      if (provisional && staffKnown && was === "admin" && r !== "admin" && typeof Toast !== "undefined")
        Toast.warning("Tu cuenta ya no es de administrador: entraste como empleado");
      if (staffKnown) provisional = false;
      rememberEmail(user.email);
      denied.clear();
      ensureDb();
      app.loginFromCloud(r, user.email, me && me.n);
      if (r === "admin")
        loadRequests().then(() => {
          const n = Object.keys(requests).length;
          if (n)
            Toast.info(
              n + " solicitud(es) de acceso pendientes (Sincronización)",
            );
        });
    }
  }
  function onUser(u) {
    user = u;
    authSettled = true;
    if (!booted) return;
    readStaff().then(gate);
  }
  function firstUser() {
    return withTimeout(
      new Promise((res) => {
        const off = auth.onAuthStateChanged((u) => {
          authSettled = true;
          off();
          res(u);
        });
      }),
      6000,
    ).catch(() => auth.currentUser);
  }
  /* El SDK empieza a bajar apenas carga este archivo (no espera a que la app termine de armarse) */
  let sdkP = null;
  const ensureSdk = () => sdkP || (sdkP = loadSdk());
  ensureSdk().catch(() => {});
  async function start(a) {
    app = a;
    shadow = loadShadow();
    setStatus("connecting");
    syncKeepUI();
    /* Con sesión guardada se abre la app ya, con el rol de la última vez; la nube lo confirma después */
    Promise.resolve().then(optimisticEntry);
    try {
      await ensureSdk();
    } catch (e) {
      /* Sin SDK no se puede confirmar nada: se conserva el rol guardado (admin o empleado) y se
         trabaja sin sincronizar; en la próxima apertura con internet se confirma. */
      if (!(provisional && app.currentRole)) app.setAccountsMode(false);
      setStatus(
        "local",
        "No se pudo cargar Firebase (" +
          e.message +
          "). La app sigue funcionando sin sincronizar.",
      );
      return;
    }
    try {
      if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG);
      db = firebase.database();
      ref = db.ref("pos/" + storeId);
      auth = firebase.auth ? firebase.auth() : null;
      if (auth) {
        user = await firstUser();
        if (!user && !accountsFlag()) {
          try {
            await withTimeout(auth.signInAnonymously(), 8000);
            user = auth.currentUser;
          } catch (e) {
            authNote = (e && (e.code || e.message)) || "";
          }
        }
        auth.onAuthStateChanged(onUser);
      }
      await readStaff();
      booted = true;
      gate();
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") writeShadow();
        else if (dbStarted) {
          try {
            db.goOnline();
          } catch (e) {}
          schedulePush();
        }
      });
      window.addEventListener("pagehide", writeShadow);
    } catch (e) {
      setStatus("error", (e && e.message) || String(e));
    }
  }

  /* ---------- cuentas ---------- */
  const AUTH_MSG = {
    "auth/invalid-credential": "Correo o contraseña incorrectos.",
    "auth/wrong-password": "Correo o contraseña incorrectos.",
    "auth/user-not-found": "Correo o contraseña incorrectos.",
    "auth/invalid-email": "El correo no es válido.",
    "auth/too-many-requests": "Demasiados intentos. Espera unos minutos.",
    "auth/network-request-failed": "Sin conexión con el servicio de cuentas.",
    "auth/email-already-in-use": "Ese correo ya tiene una cuenta.",
    "auth/weak-password": "La contraseña debe tener al menos 6 caracteres.",
    "auth/operation-not-allowed":
      "Activa «Correo electrónico/contraseña» en Firebase → Authentication → Método de acceso.",
    "auth/user-disabled": "Esta cuenta está deshabilitada.",
  };
  const authMsg = (c) => AUTH_MSG[c] || "No se pudo completar (" + c + ")";
  const $ = (id) => document.getElementById(id);
  const val = (id) => ($(id) ? $(id).value : "").trim();
  function formErr(m) {
    const e = $("accError");
    if (e) {
      e.textContent = m || "";
      e.style.display = m ? "block" : "none";
    }
  }
  async function signInFromForm() {
    const e = val("accEmail"),
      p = $("accPass") ? $("accPass").value : "";
    formErr("");
    if (!auth) {
      formErr("Sin conexión con el servicio de cuentas. Revisa tu internet.");
      return;
    }
    if (!e || !p) {
      formErr("Escribe tu correo y contraseña.");
      return;
    }
    const b = $("accBtn");
    if (b) b.disabled = true;
    expectLogin = true;
    try {
      await auth.signInWithEmailAndPassword(e, p);
      if ($("accPass")) $("accPass").value = "";
      /* Si ya era la misma sesión guardada, Firebase no avisa de cambio: entrar igual */
      if (auth.currentUser && !isChosen()) {
        user = auth.currentUser;
        expectLogin = false;
        markChosen();
        readStaff().then(gate);
      }
    } catch (err) {
      expectLogin = false;
      const bad = /invalid-credential|wrong-password|user-not-found/.test(
        err.code || "",
      );
      formErr(
        authMsg(err.code) +
          (bad ? " Si la olvidaste, pulsa «¿Olvidaste tu contraseña?»." : ""),
      );
    } finally {
      if (b) b.disabled = false;
    }
  }
  /* «¿Olvidaste tu contraseña?»: muestra el aviso de «correo enviado» como en cualquier página.
     El mensaje es el mismo exista o no la cuenta, para no revelar qué correos están registrados. */
  let resetTimer = null,
    resetEmail = "";
  function startResetCountdown() {
    clearInterval(resetTimer);
    let left = 60;
    const b = $("accResetResend");
    const tick = () => {
      if (!b) return;
      b.disabled = left > 0;
      b.textContent = left > 0 ? "Reenviar correo (" + left + " s)" : "Reenviar correo";
      left--;
      if (left < 0) clearInterval(resetTimer);
    };
    tick();
    resetTimer = setInterval(tick, 1000);
  }
  function showResetSent(e) {
    resetEmail = e;
    if ($("accResetEmail")) $("accResetEmail").textContent = e;
    if ($("accForm")) $("accForm").style.display = "none";
    if ($("accResetSent")) $("accResetSent").style.display = "block";
    startResetCountdown();
  }
  function closeResetSent() {
    clearInterval(resetTimer);
    if ($("accResetSent")) $("accResetSent").style.display = "none";
    if ($("accForm")) $("accForm").style.display = "block";
    if ($("accPass")) $("accPass").focus();
  }
  async function sendResetMail(e) {
    try {
      await auth.sendPasswordResetEmail(e);
    } catch (err) {
      /* Cuenta inexistente: se responde igual (no se revela). Los demás errores sí se avisan. */
      if (err.code !== "auth/user-not-found") throw err;
    }
  }
  async function resetFromForm() {
    const e = val("accEmail");
    formErr("");
    if (!auth) {
      formErr("Sin conexión con el servicio de cuentas.");
      return;
    }
    if (!e) {
      formErr("Escribe tu correo arriba y vuelve a pulsar.");
      return;
    }
    try {
      await sendResetMail(e);
      showResetSent(e);
    } catch (err) {
      formErr(authMsg(err.code));
    }
  }
  async function resendReset() {
    if (!resetEmail) return;
    try {
      await sendResetMail(resetEmail);
      Toast.success("Correo reenviado");
      startResetCountdown();
    } catch (err) {
      Toast.error(authMsg(err.code));
    }
  }
  async function signOut() {
    clearChosen();
    try {
      if (auth) await auth.signOut();
    } catch (e) {}
    user = null;
    if (accountsMode()) {
      stopDb();
      setStatus("paused", "Inicia sesión con tu cuenta para sincronizar.");
    }
  }
  function onLogout() {
    clearChosen();
    if (accountsMode()) signOut();
  }
  /* «Continuar como …»: usar la sesión que Firebase recordó en este equipo */
  function continueSession() {
    if (!emailUser()) {
      if (app.showSessionOffer) app.showSessionOffer(null);
      return;
    }
    markChosen();
    readStaff().then(gate);
  }
  /* «Usar otra cuenta»: cerrar la sesión guardada y mostrar el formulario vacío */
  async function switchAccount() {
    clearChosen();
    await signOut();
    if (app.showSessionOffer) app.showSessionOffer(null);
    const em = $("accEmail");
    if (em) {
      em.value = "";
      em.focus();
    }
    if ($("accPass")) $("accPass").value = "";
  }
  async function checkPassword(p) {
    if (
      accountsMode() &&
      emailUser() &&
      firebase.auth &&
      firebase.auth.EmailAuthProvider
    ) {
      try {
        await user.reauthenticateWithCredential(
          firebase.auth.EmailAuthProvider.credential(user.email, p),
        );
        return true;
      } catch (e) {
        return false;
      }
    }
    return checkAdminPassword(p);
  }
  let requests = {};
  function loadRequests() {
    if (!ref || !accountsMode()) return Promise.resolve();
    return ref
      .child("requests")
      .once("value")
      .then((sn) => {
        requests = sn.val() || {};
      })
      .catch(() => {
        requests = {};
      });
  }
  async function approveRequest(uid) {
    const q = requests[uid];
    if (!q) return;
    const sel = $("reqRole_" + uid);
    const r = sel && sel.value === "admin" ? "admin" : "employee";
    try {
      await ref.child("staff/" + uid).set({ r: r, e: q.e });
      await ref.child("requests/" + uid).remove();
      Toast.success("Acceso aprobado: " + q.e);
      await loadRequests();
      renderModal();
    } catch (err) {
      Toast.error(authMsg(err.code || err.message));
    }
  }
  async function rejectRequest(uid) {
    try {
      await ref.child("requests/" + uid).remove();
      await loadRequests();
      renderModal();
    } catch (err) {
      Toast.error(authMsg(err.code || err.message));
    }
  }
  async function sendReset(email) {
    if (!auth || !email) return;
    try {
      await auth.sendPasswordResetEmail(email);
      Toast.success("Correo para cambiar la contraseña enviado a " + email);
    } catch (err) {
      Toast.error(authMsg(err.code || err.message));
    }
  }
  function resetMine() {
    if (user && user.email) sendReset(user.email);
  }
  function resetStaff(uid) {
    const s = (staff || {})[uid];
    if (s && s.e) sendReset(s.e);
  }
  /* Crea la cuenta; si el correo ya existía (cuenta quitada antes) intenta reactivarla con esa contraseña */
  async function createOrReuse(authObj, e, p) {
    try {
      return (await authObj.createUserWithEmailAndPassword(e, p)).user;
    } catch (err) {
      if (err.code !== "auth/email-already-in-use") throw err;
      try {
        return (await authObj.signInWithEmailAndPassword(e, p)).user;
      } catch (e2) {
        const x = new Error("exists");
        x.code = "pos/exists-other-password";
        throw x;
      }
    }
  }
  const EXISTS_MSG =
    "Ese correo ya tuvo una cuenta con otra contraseña. Pídele a la persona que entre con «Entrar con una cuenta» (puede usar «¿Olvidaste tu contraseña?»): te llegará aquí una solicitud para aprobar.";
  async function createAdmin() {
    const e = val("accNewEmail"),
      nm = val("accNewName").slice(0, 40),
      p = ($("accNewPass") || { value: "" }).value;
    if (!auth) {
      Toast.error("Sin conexión con Firebase");
      return;
    }
    if (!e || p.length < 6) {
      Toast.error("Escribe un correo y una contraseña de 6 o más caracteres");
      return;
    }
    try {
      user = await createOrReuse(auth, e, p);
      const rec = nm ? { r: "admin", e: e, n: nm } : { r: "admin", e: e };
      await ref.update({
        ["staff/" + user.uid]: rec,
        accounts: true,
      });
      LSset("pos_accounts", "1");
      LSset("pos_role_" + user.uid, "admin");
      accountsCloud = true;
      staffKnown = true;
      me = rec;
      staff = Object.assign({}, staff, { [user.uid]: rec });
      Toast.success(
        "Cuenta de administrador creada. Ahora actualiza las reglas de Firebase (abajo).",
      );
      gate();
      renderModal();
    } catch (err) {
      if (err.code === "pos/exists-other-password")
        Toast.error(
          "Ese correo ya existe con otra contraseña. Escribe la contraseña que tenía.",
        );
      else Toast.error(authMsg(err.code || err.message));
    }
  }
  async function addStaff() {
    const e = val("accNewEmail"),
      nm = val("accNewName").slice(0, 40),
      p = ($("accNewPass") || { value: "" }).value,
      r = val("accNewRole") || "employee";
    if (!e || p.length < 6) {
      Toast.error("Escribe un correo y una contraseña de 6 o más caracteres");
      return;
    }
    let sec = null;
    try {
      sec = firebase.initializeApp(FIREBASE_CONFIG, "sec" + Date.now());
      const u = await createOrReuse(sec.auth(), e, p);
      const uid = u.uid;
      await sec.auth().signOut();
      await ref.child("staff/" + uid).set(nm ? { r: r, e: e, n: nm } : { r: r, e: e });
      await ref
        .child("requests/" + uid)
        .remove()
        .catch(() => {});
      Toast.success("Cuenta agregada: " + e);
      if ($("accNewEmail")) $("accNewEmail").value = "";
      if ($("accNewPass")) $("accNewPass").value = "";
      if ($("accNewName")) $("accNewName").value = "";
    } catch (err) {
      if (err.code === "pos/exists-other-password") Toast.warning(EXISTS_MSG);
      else Toast.error(authMsg(err.code || err.message));
    } finally {
      if (sec) {
        try {
          await sec.delete();
        } catch (x) {}
      }
    }
  }
  /* El nombre que sale en las facturas (en vez del correo). Solo el administrador lo cambia. */
  async function setStaffName(uid) {
    const cur = (staff && staff[uid]) || {};
    const nm = prompt("Nombre que saldrá en las facturas", cur.n || "");
    if (nm === null) return;
    const clean = nm.trim().slice(0, 40);
    try {
      if (clean) await ref.child("staff/" + uid + "/n").set(clean);
      else await ref.child("staff/" + uid + "/n").remove();
      staff = Object.assign({}, staff, {
        [uid]: Object.assign({}, cur, { n: clean || undefined }),
      });
      if (user && uid === user.uid && app && app.setAccountName)
        app.setAccountName(clean);
      Toast.success(clean ? "Nombre guardado: " + clean : "Nombre quitado");
      renderModal();
    } catch (err) {
      Toast.error(authMsg(err.code || err.message));
    }
  }
  async function removeStaff(uid) {
    if (user && uid === user.uid) {
      Toast.error("No puedes quitarte a ti mismo");
      return;
    }
    if (
      !confirm(
        "¿Quitar el acceso a esta cuenta? Ya no podrá ver ni registrar datos.",
      )
    )
      return;
    try {
      await ref.child("staff/" + uid).remove();
      Toast.success("Acceso retirado");
    } catch (err) {
      Toast.error(authMsg(err.code || err.message));
    }
  }

  /* ---------- reglas recomendadas de Firebase ---------- */
  function rulesText(mode) {
    if (mode === "A")
      return JSON.stringify(
        {
          rules: {
            pos: {
              $store: { ".read": "auth != null", ".write": "auth != null" },
            },
          },
        },
        null,
        2,
      );
    const S =
      "auth != null && root.child('pos').child($store).child('staff').child(auth.uid).exists()";
    const A =
      "auth != null && root.child('pos').child($store).child('staff').child(auth.uid).child('r').val() === 'admin'";
    const BOOT = "!root.child('pos').child($store).child('staff').exists()";
    const node = {
      accounts: {
        ".read": "auth != null",
        ".write":
          "auth != null && (" +
          A.replace("auth != null && ", "") +
          " || (" +
          BOOT +
          " && newData.val() === true))",
        ".validate": "newData.val() === true",
      },
      staff: {
        ".read": A,
        $uid: {
          ".read": "auth != null && auth.uid === $uid",
          ".write":
            "auth != null && (" +
            A.replace("auth != null && ", "") +
            " || (auth.uid === $uid && newData.child('r').val() === 'admin' && !root.child('pos').child($store).child('staff').exists()))",
          ".validate":
            "newData.child('r').val() === 'admin' || newData.child('r').val() === 'employee'",
        },
      },
    };
    node.requests = {
      ".read": A,
      $uid: {
        ".write":
          "auth != null && (auth.uid === $uid || " +
          A.replace("auth != null && ", "") +
          ")",
        ".validate": "newData.hasChildren(['e','t'])",
      },
    };
    /* Empleados: crean ventas, abonos y clientes pero no los modifican ni borran (eso es del admin, igual que en la app).
       Pendientes y bitácora: crear y borrar (cobrar un fiado lo mueve a ventas; la bitácora recorta lo viejo). */
    const only = (cond) => ({
      ".read": S,
      $id: { ".write": "(" + A + ") || (" + S + " && " + cond + ")" },
    });
    EMP_NODES.forEach((n) => {
      /* Misma tabla que usa la app al subir (empMode): ventas, clientes y abonos solo crear;
         pendientes y bitácora crear y borrar; lo demás leer y escribir */
      const m = empMode(n);
      if (m === "create") node[n] = only("!data.exists()");
      else if (m === "createDelete")
        node[n] = only("(!data.exists() || !newData.exists())");
      else node[n] = { ".read": S, ".write": S };
    });
    ADM_NODES.forEach((n) => {
      node[n] = { ".read": n === "archives" ? A : S, ".write": A };
    });
    return JSON.stringify({ rules: { pos: { $store: node } } }, null, 2);
  }
  function copyRules() {
    const t = $("rulesTxt");
    if (!t) return;
    t.select();
    try {
      navigator.clipboard.writeText(t.value);
      Toast.success("Reglas copiadas");
    } catch (e) {
      document.execCommand && document.execCommand("copy");
      Toast.success("Reglas copiadas");
    }
  }

  /* ---------- ventana «Sincronización» ---------- */
  function renderModal() {
    const el = $("syncBody");
    if (!el) return;
    const admin = app && app.currentRole === "admin";
    const esc = (v) => Utils.sanitizeInput(String(v));
    const dev = devices.length
      ? devices
          .map(
            (d) =>
              '<div class="sync-dev">' +
              (d.id === deviceId
                ? '<i class="ic ic-map-pin"></i> Este dispositivo'
                : d.k === "Celular"
                  ? '<i class="ic ic-smartphone"></i> Celular'
                  : '<i class="ic ic-laptop"></i> Computador') +
              "</div>",
          )
          .join("")
      : '<div class="sync-dev">—</div>';
    const acc = accountsMode();
    const pi = pendingInfo();
    const pText = pendingText(pi);
    const dotCls =
      pi.rejected && (status === "online" || status === "offline")
        ? "error"
        : pi.pending && status === "online"
          ? "connecting"
          : status;
    let h =
      '<div class="sync-status"><span class="cloud-dot ' +
      dotCls +
      ' static"></span><b>' +
      (status === "online" && pText ? "Conectado · con cambios sin subir" : LABEL[status]) +
      "</b></div>" +
      (pText
        ? '<p class="sync-note" style="color:' +
          (pi.rejected ? "var(--danger,#ef4444)" : "var(--warning,#f59e0b)") +
          '"><i class="ic ic-triangle-alert"></i> ' +
          esc(pText) +
          (pi.rejected
            ? ". Revisa que estén pegadas las reglas de Firebase actuales y pulsa «Reintentar»."
            : "") +
          "</p>"
        : "") +
      (statusMsg ? '<p class="sync-note">' + esc(statusMsg) + "</p>" : "") +
      (permNote
        ? '<p class="sync-note" style="color:var(--warning,#f59e0b)"><i class="ic ic-triangle-alert"></i> ' +
          esc(permNote) +
          "</p>"
        : "") +
      (/operation-not-allowed|admin-restricted|configuration-not-found/.test(
        authNote,
      )
        ? '<p class="sync-note">El inicio de sesión anónimo no está activado (' +
          esc(authNote) +
          `). Si tus reglas exigen sesión, actívalo en Firebase → Authentication → Método de acceso → Anónimo.</p>`
        : "") +
      '<p class="sync-note">' +
      (pi.pending || pi.rejected
        ? "Sincronización incompleta" +
          (lastSync
            ? " · último intercambio con la nube: " +
              new Date(lastSync).toLocaleTimeString("es-CO")
            : "")
        : lastSync
          ? "Última sincronización: " +
            new Date(lastSync).toLocaleTimeString("es-CO")
          : "Aún sin sincronizar") +
      (pendingWrites ? " · enviando…" : "") +
      "</p>" +
      '<div class="form-group"><label class="form-label">Dispositivos conectados (' +
      devices.length +
      ")</label>" +
      dev +
      "</div>";
    if (emailUser())
      h +=
        `<div class="form-group">
          <label class="form-label">Tu cuenta</label><div class="sync-dev"><i class="ic ic-user"></i> ` +
        esc(user.email) +
        " · <b>" +
        (myRole() === "admin" ? "Administrador" : "Empleado") +
        `</b></div>
          <button
            class="btn btn-outline btn-sm"
            style="margin-top:.4rem"
            onclick="app.hideModal('syncModal');app.logout()">Cerrar sesión</button>
          <button
            class="btn btn-outline btn-sm"
            style="margin-top:.4rem"
            onclick="Cloud.resetMine()"><i class="ic ic-key-round"></i> Cambiar mi contraseña</button></div>`;
    let adv = "";
    if (admin) {
      adv +=
        `<div class="form-group">
        <label class="form-label">Código del negocio</label><input class="form-input"
        id="syncCode"
        value="` +
        esc(storeId) +
        `" autocapitalize="off"
        autocomplete="off"
        spellcheck="false"><p class="sync-note"><i class="ic ic-triangle-alert"></i> Solo cámbialo si sabes lo que haces: todos los dispositivos deben usar el mismo código. Pide la contraseña de administrador.</p>
        </div><button
            class="btn btn-outline"
            style="width:100%"
            onclick="Cloud.saveCode()">Cambiar código</button>`;
    }
    if (admin && auth) {
      h += `<div class="sync-sep">
          </div>
          <div class="form-group">
          <label class="form-label"><i class="ic ic-lock"></i> Cuentas del negocio</label>`;
      if (!acc) {
        h +=
          `<p class="sync-note">Ahora cualquiera con el enlace y el código puede entrar. Crea la cuenta del administrador para exigir correo y contraseña (los empleados se agregan después).</p>` +
          `<input
              class="form-input"
              id="accNewEmail"
              type="email"
              placeholder="Correo del administrador"
              autocomplete="off"
              style="margin-bottom:.4rem"><input
              class="form-input"
              id="accNewName"
              placeholder="Nombre (saldrá en las facturas)"
              autocomplete="off"
              maxlength="40"
              style="margin-bottom:.4rem"><input
              class="form-input"
              id="accNewPass"
              type="password"
              placeholder="Contraseña (mínimo 6)"
              autocomplete="new-password"
              style="margin-bottom:.5rem"><button
              class="btn btn-primary"
              style="width:100%"
              onclick="Cloud.createAdmin()">Crear cuenta y proteger</button>`;
      } else {
        const rows = Object.keys(staff || {})
          .map((uid) => {
            const s = staff[uid] || {};
            return (
              '<div class="sync-dev sync-staff"><span>' +
              (s.r === "admin" ? '<i class="ic ic-shield-check"></i>' : '<i class="ic ic-user"></i>') +
              " <b>" +
              esc(s.n || "Sin nombre") +
              "</b> <small>" +
              esc(s.e || uid) +
              " · " +
              (s.r === "admin" ? "admin" : "empleado") +
              "</small></span>" +
              '<button class="btn btn-outline btn-sm" title="Nombre que sale en las facturas" onclick="Cloud.setStaffName(\'' +
              esc(uid) +
              "')\"><i class='ic ic-pencil'></i></button>" +
              '<button class="btn btn-outline btn-sm" title="Enviar correo para cambiar la contraseña" onclick="Cloud.resetStaff(\'' +
              esc(uid) +
              "')\"><i class='ic ic-key-round'></i></button>" +
              (user && uid === user.uid
                ? ""
                : '<button class="btn btn-outline btn-sm" onclick="Cloud.removeStaff(\'' +
                  esc(uid) +
                  "')\">Quitar</button>") +
              "</div>"
            );
          })
          .join("");
        const reqs = Object.keys(requests || {})
          .map(
            (uid) =>
              '<div class="sync-dev sync-staff"><span><i class="ic ic-bell"></i> ' +
              esc((requests[uid] || {}).e || uid) +
              '</span><span><select class="form-select" id="reqRole_' +
              esc(uid) +
              '"><option value="employee">Empleado</option><option value="admin">Admin</option></select> ' +
              '<button class="btn btn-primary btn-sm" onclick="Cloud.approveRequest(\'' +
              esc(uid) +
              "')\">Aprobar</button> " +
              '<button class="btn btn-outline btn-sm" onclick="Cloud.rejectRequest(\'' +
              esc(uid) +
              "')\">✕</button></span></div>",
          )
          .join("");
        h +=
          (reqs
            ? '<p class="sync-note" style="margin-top:.6rem">Solicitudes de acceso:</p>' +
              reqs
            : "") +
          rows +
          `<p
              class="sync-note"
              style="margin-top:.6rem">Agregar persona:</p>
            <input
              class="form-input"
              id="accNewEmail"
              type="email"
              placeholder="Correo"
              autocomplete="off"
              style="margin-bottom:.4rem"><input
              class="form-input"
              id="accNewName"
              placeholder="Nombre (saldrá en las facturas)"
              autocomplete="off"
              maxlength="40"
              style="margin-bottom:.4rem"><input
              class="form-input"
              id="accNewPass"
              type="password"
              placeholder="Contraseña (mínimo 6)"
              autocomplete="new-password"
              style="margin-bottom:.4rem"><select
              class="form-select"
              id="accNewRole"
              style="margin-bottom:.5rem"><option value="employee">Empleado / Cajero</option><option value="admin">Administrador</option></select><button
              class="btn btn-primary"
              style="width:100%"
              onclick="Cloud.addStaff()">Agregar</button>`;
      }
      h += "</div>";
      adv +=
        `<details style="margin-top:.8rem"><summary
            class="sync-note"
            style="cursor:pointer">Reglas de Firebase recomendadas (` +
        (acc ? "con cuentas" : "actuales") +
        ')</summary><p class="sync-note">' +
        (acc
          ? "Pégalas en Firebase → Realtime Database → Reglas → Publicar. Hazlo apenas crees la cuenta de administrador."
          : "Mientras no uses cuentas, estas reglas exigen al menos sesión anónima.") +
        `</p>
          <textarea
            id="rulesTxt"
            class="form-input"
            readonly
            rows="8"
            style="font-family:monospace;font-size:12px">` +
        esc(rulesText(acc ? "B" : "A")) +
        `</textarea><button
            class="btn btn-outline btn-sm"
            style="margin-top:.4rem"
            onclick="Cloud.copyRules()">Copiar reglas</button></details>`;
    }
    h +=
      `<div class="sync-sep">
        </div>
        <details><summary class="sync-note" style="cursor:pointer"><i class="ic ic-settings"></i> Opciones avanzadas</summary>` +
      (adv ||
        '<p class="sync-note">Solo el administrador puede ver estas opciones.</p>') +
      `</details>
        <button
          class="btn btn-outline"
          style="width:100%;margin-top:.6rem"
          onclick="Cloud.retry()">Reintentar / sincronizar ahora</button>` +
      (PWA.canInstall()
        ? `<button
            class="btn btn-primary"
            style="width:100%;margin-top:.5rem"
            onclick="PWA.install()"><i class="ic ic-smartphone"></i> Instalar la app en este dispositivo</button>`
        : `<p
            class="sync-note"
            style="margin-top:.6rem">Para instalarla: en Android, menú ⋮ → «Instalar app»; en iPhone, Compartir → «Agregar a inicio».</p>`) +
      '<p class="sync-note">Versión ' +
      APP_VERSION +
      "</p>";
    el.innerHTML = h;
  }
  function openModal() {
    if (!(app && app.currentRole === "admin")) {
      const pi = pendingInfo();
      const t = pendingText(pi);
      const msg =
        "Sincronización: " +
        LABEL[status] +
        (t ? " · " + t : "") +
        (devices.length ? " · " + devices.length + " dispositivo(s)" : "");
      if (pi.pending || pi.rejected) Toast.warning(msg);
      else Toast.info(msg);
      /* Tocar ☁️ también vuelve a intentar subir lo rechazado */
      if (pi.rejected) {
        rejected.clear();
        deniedNotified = false;
        schedulePush();
      }
      return;
    }
    app.showModal("syncModal");
    renderModal();
    loadRequests().then(() => {
      if (modalOpen()) renderModal();
    });
  }
  function saveCode() {
    if (!(app && app.currentRole === "admin")) {
      Toast.error("Solo el administrador puede cambiar el código");
      return;
    }
    const c = (document.getElementById("syncCode").value || "").trim();
    if (!/^[A-Za-z0-9_-]{3,40}$/.test(c)) {
      Toast.error("Usa 3 a 40 letras, números, - o _");
      return;
    }
    if (c === storeId) {
      Toast.info("Ese ya es el código actual");
      return;
    }
    app.hideModal("syncModal");
    app.state.passwordCallback = () => {
      const warn =
        "Cambiar el código abre un espacio de datos NUEVO y vacío en este dispositivo; las ventas actuales no se mueven. ¿Continuar?";
      if (!confirm(warn)) return;
      app.persistLocal();
      LSset("pos_store_code", c);
      Toast.success("Código guardado. Recargando…");
      app.allowUnload();
      setTimeout(() => location.reload(), 600);
    };
    document.getElementById("adminPassword").value = "";
    document.getElementById("passwordError").style.display = "none";
    document.getElementById("passwordModalDesc").textContent =
      "Contraseña de administrador";
    app.showModal("passwordModal");
  }
  function retry() {
    if (!ref || readDenied.size) {
      if (app) {
        app.persistLocal();
        app.allowUnload();
      }
      location.reload();
      return;
    }
    paused = false;
    errShown = false;
    deniedNotified = false;
    denied.clear();
    rejected.clear();
    invDeniedAt = 0;
    if (status === "error" || status === "paused") setStatus("connecting");
    readStaff().then(() => {
      if (!first) onRemote();
      else {
        reconcile(false);
        schedulePush();
      }
    });
  }
  function pushArchive(a) {
    try {
      if (ref && !paused)
        ref
          .child("archives/" + a.archivedAt)
          .set(JSON.stringify(a))
          .catch((e) => {
            if (isDenied(e))
              Toast.warning(
                "No se pudo guardar el archivo del día en la nube: tu cuenta no tiene permiso",
              );
          });
    } catch (e) {}
  }

  return {
    start,
    schedulePush,
    tick,
    touch: () => {
      dirty = true;
    },
    waitingFirst,
    pushArchive,
    markPrinted,
    openModal,
    saveCode,
    retry,
    renderModal,
    signInFromForm,
    resetFromForm,
    resendReset,
    closeResetSent,
    signOut,
    onLogout,
    continueSession,
    switchAccount,
    knownEmails,
    forgetEmail,
    checkPassword,
    createAdmin,
    addStaff,
    removeStaff,
    setStaffName,
    approveRequest,
    rejectRequest,
    resetMine,
    resetStaff,
    copyRules,
    rulesText,
    reserveInvoice,
    deviceTag,
    keepSession: keepFlag,
    now: () => Date.now() + offset,
    offset: () => offset,
    accountsFlag,
    available: () => !!auth,
    rulesSpec: () => ({ emp: EMP_NODES.slice(), adm: ADM_NODES.slice() }),
    info: () => ({
      status,
      ready,
      storeId,
      deviceId,
      devices: devices.length,
      shadow: Object.keys(shadow).length,
      pendingWrites,
      ...pendingInfo(),
    }),
  };
})();
