// ====== CONFIGURACIÓN BASE ======
const CONFIG = {
  titulo: "Entrevistas RRHH",
  lugarDefault: "SÃO Medialunas y Café",
  horariosDefault: ["09:00","09:30","10:00","10:30","11:00","11:30","12:00","12:30"],
  cupoDefault: 5,
  duracionMinutos: 30,
  autoHideMs: 120000,
  logoUrl: "Logo Sao Sistemas.jpg",
  scriptUrl: "https://script.google.com/macros/s/AKfycbx_vDMMy1CGO1X_PjoIgR6bPAD2YWiAAZE5zjS9SVoI__hYxCmadC3WFUOzmrTcRuQnOQ/exec"
};

const urlParams = new URLSearchParams(window.location.search);
const paramFecha = urlParams.get("fecha");
const paramLocal = (urlParams.get("local") || "").trim();
const paramAsig = (urlParams.get("asig") || "").trim();
const IS_PUBLIC_LINK = /^\d{4}-\d{2}-\d{2}$/.test(paramFecha || "");

const ACTIVE_FECHA = IS_PUBLIC_LINK ? paramFecha : "";
const ACTIVE_LOCAL = paramLocal;
const ACTIVE_ASIG = paramAsig;
const ACTIVE_LUGAR = ACTIVE_LOCAL ? `SÃO - Local ${ACTIVE_LOCAL}` : CONFIG.lugarDefault;

const $ = id => document.getElementById(id);
let counts = {}, disabledSlots = {}, cuposPorHorario = {}, horariosPublicos = [...CONFIG.horariosDefault], cupoDefault = 5;
let selected = null, busy = false;

// Estado Admin / Gerente
let adminPass = "", adminRole = "", adminUser = null, adminFecha = "";
let cachedTurnos = [], cachedHorarios = [], cachedDisabled = new Set(), cachedCupos = {}, cachedDiasActivos = [];
let vistaCuadroModo = "tabla"; // "tabla" | "calendario"
let calMonthDate = new Date();
let hideAlertTimer = null, toastTimer = null;

// Estado temporal del generador de links
let genSlotsState = CONFIG.horariosDefault.map(h => ({ hora: h, activo: true, cupo: CONFIG.cupoDefault }));

function formatFechaLarga(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return "";
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Intl.DateTimeFormat("es-AR", {
    weekday: "long", day: "numeric", month: "long", year: "numeric"
  }).format(new Date(y, m - 1, d));
}

// ---------- INDICADOR DE CARGA Y TOAST ----------
function setLoading(show, text = "Cargando…") {
  $("loadingText").textContent = text;
  $("loadingOverlay").hidden = !show;
}

function showToast(text) {
  if (toastTimer) clearTimeout(toastTimer);
  const el = $("toastBox");
  el.textContent = text;
  el.hidden = false;
  toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
}

// ---------- MODAL PERSONALIZADO ----------
function showModal({ title, body, confirmText = "Confirmar", cancelText = "Volver", danger = false, onlyOk = false }) {
  return new Promise(resolve => {
    $("modalTitle").textContent = title;
    $("modalBody").innerHTML = body;
    const actions = $("modalActions");
    actions.innerHTML = "";

    if (!onlyOk) {
      const btnCancel = document.createElement("button");
      btnCancel.className = "btn";
      btnCancel.textContent = cancelText;
      btnCancel.onclick = () => { $("customModal").hidden = true; resolve(false); };
      actions.append(btnCancel);
    }

    const btnOk = document.createElement("button");
    btnOk.className = "btn " + (danger ? "btn-danger" : "btn-accent");
    btnOk.textContent = onlyOk ? "Entendido" : confirmText;
    btnOk.onclick = () => { $("customModal").hidden = true; resolve(true); };
    actions.append(btnOk);

    $("customModal").hidden = false;
  });
}

function say(el, text, cls) {
  el.textContent = text;
  el.className = "msg " + (cls || "");
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// =====================================================================
// INICIALIZACIÓN
// =====================================================================
function initApp() {
  if (IS_PUBLIC_LINK) {
    $("vistaPublica").hidden = false;
    $("vistaAdmin").hidden = true;
    $("titulo").textContent = ACTIVE_LOCAL ? `${CONFIG.titulo} · ${ACTIVE_LOCAL}` : CONFIG.titulo;
    $("subtitulo").textContent = "Elegí el horario que mejor te quede para tu entrevista.";
    $("dia").textContent = formatFechaLarga(ACTIVE_FECHA);
    if (ACTIVE_LOCAL) {
      $("badgeLocal").textContent = "Sucursal: " + ACTIVE_LOCAL;
      $("badgeLocal").hidden = false;
    }
    cargarPublico();
  } else {
    $("vistaPublica").hidden = true;
    $("vistaAdmin").hidden = false;
    $("titulo").textContent = "Entrevistas SÃO · Gestión";
    $("subtitulo").textContent = "Acceso para Recursos Humanos, Gerentes y Distritales.";
  }
}

// =====================================================================
// VISTA POSTULANTES
// =====================================================================
function limpiarCartelesTurno() {
  if (hideAlertTimer) { clearTimeout(hideAlertTimer); hideAlertTimer = null; }
  $("resultadoBox").innerHTML = "";
  $("boxTurnoConsultado").innerHTML = "";
  say($("msgConsulta"), "");
}

function renderPublico() {
  const grid = $("grid");
  grid.textContent = "";
  horariosPublicos.forEach(h => {
    const key = ACTIVE_FECHA + "|" + h;
    const isOff = !!disabledSlots[key];
    const n = counts[key] || 0;
    const cupoEsteHorario = cuposPorHorario[h] || cupoDefault;
    const quedan = cupoEsteHorario - n;

    const b = document.createElement("button");
    b.className = "slot" + (selected === h ? " sel" : "");
    b.disabled = isOff || quedan <= 0;

    const t = document.createElement("b");
    t.textContent = h;
    const s = document.createElement("small");
    if (isOff) s.textContent = "No disponible";
    else if (quedan <= 0) s.textContent = "Ocupado";
    else s.textContent = quedan + (quedan === 1 ? " lugar" : " lugares");

    b.append(t, s);
    b.onclick = () => {
      selected = h;
      say($("msg"), "");
      limpiarCartelesTurno();
      renderPublico();
    };
    grid.append(b);
  });

  $("formCard").hidden = !selected;
  if (selected) $("elegido").textContent = selected + " hs";
}

async function cargarPublico() {
  setLoading(true, "Cargando horarios…");
  try {
    const u = new URL(CONFIG.scriptUrl);
    u.searchParams.set("fecha", ACTIVE_FECHA);
    const r = await fetch(u.toString());
    const d = await r.json();
    cupoDefault = d.cupoDefault || CONFIG.cupoDefault;
    cuposPorHorario = d.cupos || {};
    counts = d.counts || {};
    disabledSlots = d.disabled || {};
    horariosPublicos = (d.horarios && d.horarios.length) ? d.horarios : [...CONFIG.horariosDefault];
    $("hint").textContent = "Seleccioná un horario disponible para reservar tu lugar:";
  } catch (e) {
    $("hint").textContent = "No se pudieron cargar los horarios. Revisá la conexión.";
  }
  renderPublico();
  setLoading(false);
}

function crearLinkGoogleCalendar(turno) {
  const [y, m, d] = turno.fecha.split("-").map(Number);
  const [hh, mm] = turno.horario.split(":").map(Number);
  const start = new Date(y, m - 1, d, hh, mm, 0);
  const end = new Date(start.getTime() + CONFIG.duracionMinutos * 60000);

  const fmt = dt => dt.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  const lugarFinal = turno.local ? `SÃO - Local ${turno.local}` : ACTIVE_LUGAR;
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: `Entrevista SÃO${turno.local ? " (" + turno.local + ")" : ""} - ${turno.nombre}`,
    dates: fmt(start) + "/" + fmt(end),
    details: `Recordatorio de entrevista SÃO\nPostulante: ${turno.nombre}\nEmail: ${turno.email}${turno.local ? "\nSucursal: " + turno.local : ""}`,
    location: lugarFinal
  });
  return "https://calendar.google.com/calendar/render?" + params.toString();
}

function cargarImagenLogo() {
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = CONFIG.logoUrl;
  });
}

async function descargarRecordatorioPNG(turno) {
  setLoading(true, "Generando imagen…");
  const logoImg = await cargarImagenLogo();

  const canvas = document.createElement("canvas");
  canvas.width = 900;
  canvas.height = 520;
  const ctx = canvas.getContext("2d");

  const bgGrad = ctx.createLinearGradient(0, 0, 900, 520);
  bgGrad.addColorStop(0, "#FFFFFF");
  bgGrad.addColorStop(1, "#F4F6F9");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 900, 520);

  ctx.save();
  ctx.shadowColor = "rgba(26, 29, 35, 0.08)";
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.roundRect(32, 32, 836, 456, 24);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = "#E5E7EB";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(32, 32, 836, 456, 24);
  ctx.stroke();

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(32, 32, 14, 456, [24, 0, 0, 24]);
  ctx.clip();
  ctx.fillStyle = "#45B5B8"; ctx.fillRect(32, 32, 14, 152);
  ctx.fillStyle = "#F3B21B"; ctx.fillRect(32, 184, 14, 152);
  ctx.fillStyle = "#E86F14"; ctx.fillRect(32, 336, 14, 152);
  ctx.restore();

  if (logoImg) {
    const targetH = 62;
    const ratio = logoImg.width / logoImg.height;
    const targetW = targetH * ratio;
    ctx.drawImage(logoImg, 76, 62, targetW, targetH);
  } else {
    ctx.fillStyle = "#1A1D23";
    ctx.font = "900 36px system-ui, sans-serif";
    ctx.fillText("SÃO", 76, 106);
  }

  ctx.fillStyle = "#FFF4EB";
  ctx.beginPath();
  ctx.roundRect(620, 68, 212, 38, 99);
  ctx.fill();
  ctx.fillStyle = "#E86F14";
  ctx.font = "bold 14px system-ui, sans-serif";
  ctx.fillText("RECORDATORIO DE TURNO", 640, 92);

  ctx.fillStyle = "#111827";
  ctx.font = "800 28px system-ui, -apple-system, sans-serif";
  ctx.fillText("Tu entrevista está agendada", 76, 174);

  ctx.fillStyle = "#6B7280";
  ctx.font = "16px system-ui, sans-serif";
  ctx.fillText("Guardá esta imagen para recordar el día y horario de tu encuentro.", 76, 202);

  ctx.fillStyle = "#6B7280";
  ctx.font = "bold 12px system-ui, sans-serif";
  ctx.fillText("POSTULANTE", 76, 248);
  ctx.fillStyle = "#111827";
  ctx.font = "bold 22px system-ui, sans-serif";
  ctx.fillText(turno.nombre, 76, 276);

  const sucTexto = turno.local || ACTIVE_LOCAL;
  if (sucTexto) {
    ctx.fillStyle = "#6B7280";
    ctx.font = "bold 12px system-ui, sans-serif";
    ctx.fillText("SUCURSAL / LOCAL", 520, 248);
    ctx.fillStyle = "#0F766E";
    ctx.font = "bold 20px system-ui, sans-serif";
    ctx.fillText(sucTexto, 520, 276);
  }

  ctx.fillStyle = "#F9FAFB";
  ctx.strokeStyle = "#E5E7EB";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(76, 308, 756, 112, 16);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#6B7280";
  ctx.font = "bold 12px system-ui, sans-serif";
  ctx.fillText("FECHA", 104, 342);
  ctx.fillStyle = "#111827";
  ctx.font = "bold 21px system-ui, sans-serif";
  const fLarga = formatFechaLarga(turno.fecha);
  ctx.fillText(fLarga.charAt(0).toUpperCase() + fLarga.slice(1), 104, 376);

  ctx.fillStyle = "#E86F14";
  ctx.beginPath();
  ctx.roundRect(612, 324, 198, 80, 14);
  ctx.fill();

  ctx.fillStyle = "#FFEDD5";
  ctx.font = "bold 12px system-ui, sans-serif";
  ctx.fillText("HORARIO", 682, 348);
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "900 30px system-ui, sans-serif";
  ctx.fillText(turno.horario + " hs", 650, 386);

  ctx.fillStyle = "#9CA3AF";
  ctx.font = "13px system-ui, sans-serif";
  ctx.fillText(`Registrado con ${turno.email} · Recursos Humanos SÃO`, 76, 456);

  setLoading(false);
  const link = document.createElement("a");
  link.download = `Recordatorio_Entrevista_SAO_${turno.fecha}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
}

function renderTarjetaTurno(container, turno, tipo) {
  limpiarCartelesTurno();

  const isDup = tipo === "duplicate";
  const calUrl = crearLinkGoogleCalendar(turno);
  const fechaMostrar = formatFechaLarga(turno.fecha);

  container.innerHTML = `
    <div class="alert ${isDup ? "alert-warn" : "alert-ok"}">
      <div class="alert-head">
        <div class="alert-title">
          ${isDup ? "⚠️ Ya tenés un turno registrado con este email" : "✅ ¡Turno agendado con éxito!"}
        </div>
        <button class="alert-close" title="Cerrar aviso" aria-label="Cerrar">×</button>
      </div>
      <div>
        ${isDup
          ? `El email <b>${esc(turno.email)}</b> ya tiene turno a nombre de <b>${esc(turno.nombre)}</b> el <b>${esc(fechaMostrar)}</b> a las <b>${esc(turno.horario)} hs</b>.`
          : `Te esperamos el <b>${esc(fechaMostrar)}</b> a las <b>${esc(turno.horario)} hs</b> (${esc(turno.nombre)}).`
        }
      </div>
      <div class="btn-row">
        <button class="btn btn-accent" id="btnDescargarComp">Guardar recordatorio</button>
        <a class="btn" href="${calUrl}" target="_blank" rel="noopener">Agendar en Calendar</a>
        <button class="btn btn-danger" id="btnCancelarMiTurno">Cancelar turno</button>
      </div>
      <div class="timer-note">Este aviso se ocultará automáticamente en 2 minutos.</div>
    </div>
  `;

  container.querySelector(".alert-close").onclick = () => limpiarCartelesTurno();
  container.querySelector("#btnDescargarComp").onclick = () => descargarRecordatorioPNG(turno);
  container.querySelector("#btnCancelarMiTurno").onclick = async () => {
    const ok = await showModal({
      title: "Cancelar entrevista",
      body: `¿Estás segura de que querés cancelar tu turno de las <b>${esc(turno.horario)} hs</b>? El lugar volverá a quedar libre para otro postulante.`,
      confirmText: "Sí, cancelar turno",
      cancelText: "No, mantener",
      danger: true
    });
    if (!ok) return;
    await cancelarTurnoPublico(turno.email, turno.fecha);
  };

  hideAlertTimer = setTimeout(() => {
    limpiarCartelesTurno();
  }, CONFIG.autoHideMs);
}

async function cancelarTurnoPublico(email, fecha) {
  setLoading(true, "Cancelando turno…");
  try {
    const r = await fetch(CONFIG.scriptUrl, {
      method: "POST",
      redirect: "follow",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "cancelar", fecha: fecha, email })
    });
    const d = await r.json();
    setLoading(false);
    limpiarCartelesTurno();
    if (d.ok) {
      $("lookupCard").hidden = true;
      showToast("✅ Turno eliminado con éxito");
      await cargarPublico();
    } else {
      await showModal({ title: "No encontrado", body: "No se encontró un turno activo con ese email para cancelar.", onlyOk: true });
    }
  } catch (e) {
    setLoading(false);
    await showModal({ title: "Error de conexión", body: "No pudimos procesar la cancelación. Por favor intentá de nuevo.", onlyOk: true });
  }
}

$("confirmar").onclick = async () => {
  const nombre = $("nombre").value.trim();
  const email = $("email").value.trim();
  if (!nombre || !/^\S+@\S+\.\S+$/.test(email)) {
    return say($("msg"), "Completá tu nombre y un email válido.", "err");
  }
  if (busy) return;
  busy = true;
  $("confirmar").disabled = true;
  setLoading(true, "Reservando turno…");

  try {
    const r = await fetch(CONFIG.scriptUrl, {
      method: "POST",
      redirect: "follow",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "reservar",
        fecha: ACTIVE_FECHA,
        horario: selected,
        nombre,
        email,
        local: ACTIVE_LOCAL,
        asignadoA: ACTIVE_ASIG
      })
    });
    const d = await r.json();

    if (d.ok) {
      say($("msg"), "");
      selected = null;
      $("nombre").value = "";
      $("email").value = "";
      $("lookupCard").hidden = true;
      renderTarjetaTurno($("resultadoBox"), d.turno, "ok");
    } else if (d.error === "duplicate") {
      say($("msg"), "");
      selected = null;
      $("lookupCard").hidden = true;
      renderTarjetaTurno($("resultadoBox"), d.turno, "duplicate");
    } else if (d.error === "disabled") {
      say($("msg"), "Este horario fue deshabilitado por RRHH. Elegí otro.", "err");
      selected = null;
    } else {
      say($("msg"), "Ese horario se acaba de llenar. Elegí otro.", "err");
      selected = null;
    }
  } catch (e) {
    say($("msg"), "No pudimos reservar. Probá de nuevo.", "err");
  }

  busy = false;
  $("confirmar").disabled = false;
  setLoading(false);
  await cargarPublico();
};

$("btnAbrirConsulta").onclick = () => {
  limpiarCartelesTurno();
  selected = null;
  renderPublico();
  $("lookupCard").hidden = false;
  $("emailConsulta").focus();
};
$("btnCerrarConsulta").onclick = () => {
  limpiarCartelesTurno();
  $("lookupCard").hidden = true;
};

$("btnBuscarTurno").onclick = async () => {
  const email = $("emailConsulta").value.trim();
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    return say($("msgConsulta"), "Ingresá un email válido.", "err");
  }
  setLoading(true, "Buscando turno…");
  $("boxTurnoConsultado").innerHTML = "";
  try {
    const r = await fetch(CONFIG.scriptUrl, {
      method: "POST",
      redirect: "follow",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "consultar", fecha: ACTIVE_FECHA, email })
    });
    const d = await r.json();
    setLoading(false);
    if (d.ok) {
      say($("msgConsulta"), "");
      renderTarjetaTurno($("boxTurnoConsultado"), d.turno, "duplicate");
    } else {
      say($("msgConsulta"), "No encontramos ningún turno activo con ese email para esta fecha.", "err");
    }
  } catch (e) {
    setLoading(false);
    say($("msgConsulta"), "Error al consultar. Probá de nuevo.", "err");
  }
};

// =====================================================================
// VISTA ADMIN RRHH Y GERENTES / DISTRITALES
// =====================================================================
function activarTab(tabId) {
  document.querySelectorAll(".tab-btn").forEach(b => {
    b.classList.toggle("active", b.getAttribute("data-tab") === tabId);
  });
  document.querySelectorAll(".tab-pane").forEach(p => {
    p.hidden = (p.id !== tabId);
  });
}

document.querySelectorAll(".tab-btn").forEach(btn => {
  btn.onclick = () => activarTab(btn.getAttribute("data-tab"));
});

$("btnAdminLogout").onclick = () => {
  adminPass = "";
  adminRole = "";
  adminUser = null;
  adminFecha = "";
  $("adminPassInput").value = "";
  $("adminPanel").hidden = true;
  $("adminLoginCard").hidden = false;
  $("btnAdminLogout").hidden = true;
  $("badgeUser").hidden = true;
};

$("btnAdminLogin").onclick = async () => {
  const pass = $("adminPassInput").value.trim();
  if (!pass) return say($("adminLoginMsg"), "Ingresá tu contraseña.", "err");
  adminPass = pass;
  setLoading(true, "Verificando acceso…");
  const ok = await cargarAdmin(true);
  setLoading(false);
  if (ok) {
    say($("adminLoginMsg"), "");
    $("adminLoginCard").hidden = true;
    $("adminPanel").hidden = false;
    $("btnAdminLogout").hidden = false;

    $("badgeUser").textContent = `${adminUser.nombre} (${adminRole === "rrhh" ? "RRHH" : adminUser.local})`;
    $("badgeUser").hidden = false;

    if (adminRole === "rrhh") {
      document.querySelectorAll("[data-rrhh-only='true']").forEach(el => el.hidden = false);
      activarTab("tabGenerar");
      renderGenChips();
    } else {
      // Gerente / Distrital: solo ve el Cuadro de entrevistas asignadas
      document.querySelectorAll("[data-rrhh-only='true']").forEach(el => el.hidden = true);
      $("cuadroTitulo").textContent = `Mis entrevistas asignadas · ${adminUser.nombre}`;
      activarTab("tabCuadro");
    }
  } else {
    adminPass = "";
    say($("adminLoginMsg"), "Contraseña incorrecta.", "err");
  }
};

// --- PESTAÑA 1: GENERADOR DE LINK + CUPOS + ASIGNACIÓN ---
function renderGenChips() {
  const wrap = $("genChips");
  wrap.innerHTML = "";
  genSlotsState.sort((a, b) => a.hora.localeCompare(b.hora));

  genSlotsState.forEach((item, idx) => {
    const card = document.createElement("div");
    card.className = "gen-slot-card " + (item.activo ? "on" : "off");

    const toggle = document.createElement("div");
    toggle.className = "gen-slot-toggle";
    toggle.innerHTML = `<span>${item.activo ? "✓" : "✕"} ${item.hora}</span>`;
    toggle.onclick = () => {
      genSlotsState[idx].activo = !genSlotsState[idx].activo;
      renderGenChips();
    };

    const cupoBox = document.createElement("div");
    cupoBox.className = "gen-slot-cupo";
    cupoBox.innerHTML = `<span>Cupos:</span>`;
    const inp = document.createElement("input");
    inp.type = "number";
    inp.min = "1";
    inp.max = "50";
    inp.value = item.cupo;
    inp.disabled = !item.activo;
    inp.onchange = () => {
      const val = parseInt(inp.value, 10);
      genSlotsState[idx].cupo = (!isNaN(val) && val >= 1) ? val : 1;
      inp.value = genSlotsState[idx].cupo;
    };
    cupoBox.append(inp);

    card.append(toggle, cupoBox);
    wrap.append(card);
  });
}

$("btnAplicarCupoTodos").onclick = () => {
  const val = parseInt($("genCupoGlobal").value, 10);
  if (isNaN(val) || val < 1) return;
  genSlotsState.forEach(s => { s.cupo = val; });
  renderGenChips();
  showToast(`✅ Cupo de ${val} aplicado a todos los horarios`);
};

$("btnGenAddHour").onclick = () => {
  const val = $("genNewHour").value;
  const cp = parseInt($("genNewCupo").value, 10) || CONFIG.cupoDefault;
  if (!val) return;
  const existe = genSlotsState.find(s => s.hora === val);
  if (existe) {
    existe.activo = true;
    existe.cupo = cp;
  } else {
    genSlotsState.push({ hora: val, activo: true, cupo: cp });
  }
  $("genNewHour").value = "";
  renderGenChips();
};

$("genFecha").onchange = async () => {
  const f = $("genFecha").value;
  if (!f) return;
  setLoading(true, "Cargando horarios de esa fecha…");
  try {
    const u = new URL(CONFIG.scriptUrl);
    u.searchParams.set("fecha", f);
    const r = await fetch(u.toString());
    const d = await r.json();
    const dis = d.disabled || {};
    const cpMap = d.cupos || {};
    const hors = (d.horarios && d.horarios.length) ? d.horarios : [...CONFIG.horariosDefault];
    genSlotsState = hors.map(h => ({
      hora: h,
      activo: !dis[f + "|" + h],
      cupo: cpMap[h] || d.cupoDefault || CONFIG.cupoDefault
    }));
    renderGenChips();
  } catch {}
  setLoading(false);
};

$("btnGuardarYCopiar").onclick = async () => {
  const f = $("genFecha").value;
  const loc = $("genLocal").value.trim();
  const asig = $("genAsignado").value.trim();
  if (!f) return say($("msgGenLink"), "Elegí una fecha para generar el link.", "err");

  const activos = genSlotsState.filter(s => s.activo);
  if (activos.length === 0) {
    return say($("msgGenLink"), "Tenés que dejar al menos un horario activo.", "err");
  }

  const baseUrl = window.location.origin + window.location.pathname;
  const u = new URL(baseUrl);
  u.searchParams.set("fecha", f);
  if (loc) u.searchParams.set("local", loc);
  if (asig) u.searchParams.set("asig", asig);
  const urlFinal = u.toString();

  setLoading(true, "Guardando horarios y link…");
  try {
    await fetch(CONFIG.scriptUrl, {
      method: "POST",
      redirect: "follow",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "admin_save_schedule",
        fecha: f,
        local: loc,
        asignadoA: asig,
        items: genSlotsState,
        url: urlFinal,
        pass: adminPass
      })
    });

    try {
      await navigator.clipboard.writeText(urlFinal);
      say($("msgGenLink"), "✅ Horarios guardados y link copiado: " + urlFinal, "ok");
      showToast("✅ Link copiado al portapapeles");
    } catch {
      say($("msgGenLink"), "✅ Horarios guardados. Link: " + urlFinal, "ok");
    }

    adminFecha = f;
    await cargarAdmin(false);
  } catch {
    say($("msgGenLink"), "Error al guardar la configuración.", "err");
  }
  setLoading(false);
};

$("btnRefreshLinks").onclick = async () => {
  setLoading(true, "Actualizando historial…");
  await cargarAdmin(false);
  setLoading(false);
};

function renderHistorialLinks(links) {
  const box = $("historialLinksList");
  if (!links || links.length === 0) {
    box.innerHTML = `<div style="color:var(--muted);font-size:14px">Todavía no hay links guardados en el historial.</div>`;
    return;
  }

  box.innerHTML = links.map(item => `
    <div class="day-card">
      <div style="flex:1;min-width:220px">
        <strong style="text-transform:capitalize">${formatFechaLarga(item.fecha)}</strong>
        ${item.local ? `<span class="badge" style="margin-left:6px">${esc(item.local)}</span>` : ""}
        ${item.asignadoA ? `<span class="badge asig" style="margin-left:4px">Entrevistador: ${esc(item.asignadoA)}</span>` : ""}
        <div style="font-size:13px;color:var(--muted);margin-top:2px">
          Horarios (cupos): <b>${esc(item.horarios || "Estándar")}</b> · Creado: ${esc(item.creado)}
        </div>
        <div class="link-url-preview">${esc(item.url)}</div>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button class="btn btn-sm btn-accent" data-copy-url="${esc(item.url)}">Copiar link</button>
        <button class="btn btn-sm btn-danger" data-del-link="${esc(item.id)}">Eliminar</button>
      </div>
    </div>
  `).join("");

  box.querySelectorAll("[data-copy-url]").forEach(btn => {
    btn.onclick = async () => {
      await navigator.clipboard.writeText(btn.getAttribute("data-copy-url"));
      showToast("✅ Link copiado al portapapeles");
    };
  });

  box.querySelectorAll("[data-del-link]").forEach(btn => {
    btn.onclick = async () => {
      const id = btn.getAttribute("data-del-link");
      const ok = await showModal({
        title: "Eliminar del historial",
        body: "¿Querés quitar este link del historial? (Los turnos ya reservados no se borran).",
        confirmText: "Eliminar",
        danger: true
      });
      if (!ok) return;
      setLoading(true, "Eliminando…");
      await fetch(CONFIG.scriptUrl, {
        method: "POST",
        redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action: "admin_delete_link", id, pass: adminPass })
      });
      await cargarAdmin(false);
      setLoading(false);
      showToast("✅ Link eliminado con éxito");
    };
  });
}

// --- PESTAÑA 4: PERSONAL (GERENTES / DISTRITALES) ---
$("btnAddStaff").onclick = async () => {
  const nombre = $("staffNombre").value.trim();
  const local = $("staffLocal").value.trim();
  const staffPass = $("staffPass").value.trim();
  if (!nombre || !staffPass) {
    return say($("msgStaff"), "Completá al menos el nombre y una contraseña.", "err");
  }

  setLoading(true, "Agregando personal…");
  const r = await fetch(CONFIG.scriptUrl, {
    method: "POST",
    redirect: "follow",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action: "admin_add_staff", nombre, local, staffPass, pass: adminPass })
  });
  const d = await r.json();
  if (d.ok) {
    $("staffNombre").value = "";
    $("staffLocal").value = "";
    $("staffPass").value = "";
    say($("msgStaff"), "");
    await cargarAdmin(false);
    setLoading(false);
    showToast("✅ Encargado agregado con éxito");
  } else {
    setLoading(false);
    say($("msgStaff"), d.error === "pass_duplicate" || d.error === "pass_conflict"
      ? "Esa contraseña ya está en uso. Elegí otra."
      : "No se pudo guardar el registro.", "err");
  }
};

function renderStaff(staffList) {
  // Actualizar selector de asignación en Pestaña 1
  const sel = $("genAsignado");
  const prevVal = sel.value;
  sel.innerHTML = `<option value="">Sin asignar (Solo RRHH)</option>` +
    staffList.map(s => `<option value="${esc(s.nombre)}">${esc(s.nombre)}${s.local ? " (" + esc(s.local) + ")" : ""}</option>`).join("");
  if (prevVal) sel.value = prevVal;

  const box = $("listaStaff");
  if (!staffList || staffList.length === 0) {
    box.innerHTML = `<div style="color:var(--muted);font-size:14px">No hay gerentes ni distritales cargados todavía.</div>`;
    return;
  }

  box.innerHTML = staffList.map(s => `
    <div class="day-card">
      <div>
        <strong>${esc(s.nombre)}</strong>
        ${s.local ? `<span class="badge" style="margin-left:6px">${esc(s.local)}</span>` : ""}
        <div style="font-size:13px;color:var(--muted);margin-top:2px">
          Contraseña de acceso: <code><b>${esc(s.pass)}</b></code>
        </div>
      </div>
      <button class="btn btn-sm btn-danger" data-del-staff="${esc(s.id)}">Eliminar</button>
    </div>
  `).join("");

  box.querySelectorAll("[data-del-staff]").forEach(btn => {
    btn.onclick = async () => {
      const id = btn.getAttribute("data-del-staff");
      const ok = await showModal({
        title: "Eliminar encargado",
        body: "¿Confirmás eliminar este usuario? Ya no podrá ingresar con su contraseña.",
        confirmText: "Eliminar",
        danger: true
      });
      if (!ok) return;
      setLoading(true, "Eliminando…");
      await fetch(CONFIG.scriptUrl, {
        method: "POST",
        redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action: "admin_delete_staff", id, pass: adminPass })
      });
      await cargarAdmin(false);
      setLoading(false);
      showToast("✅ Eliminado con éxito");
    };
  });
}

// --- CARGA CENTRAL ADMIN / GERENTE ---
$("btnAdminRefresh").onclick = async () => { setLoading(true, "Actualizando…"); await cargarAdmin(false); setLoading(false); };
$("btnCuadroRefresh").onclick = async () => { setLoading(true, "Actualizando…"); await cargarAdmin(false); setLoading(false); };
$("cuadroFechaPicker").onchange = async () => {
  if ($("cuadroFechaPicker").value) {
    adminFecha = $("cuadroFechaPicker").value;
    setLoading(true, "Cargando fecha…");
    await cargarAdmin(false);
    setLoading(false);
  }
};
$("filtroResultado").onchange = () => renderCuadroActual();

$("btnEditAddHour").onclick = async () => {
  const val = $("editNewHour").value;
  const cp = parseInt($("editNewCupo").value, 10) || CONFIG.cupoDefault;
  if (!val || !adminFecha) return;
  setLoading(true, "Agregando horario…");
  await fetch(CONFIG.scriptUrl, {
    method: "POST",
    redirect: "follow",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action: "admin_update_slot", fecha: adminFecha, horario: val, disable: false, cupo: cp, pass: adminPass })
  });
  $("editNewHour").value = "";
  await cargarAdmin(false);
  setLoading(false);
  showToast("✅ Horario agregado con éxito");
};

async function cargarAdmin(isInitialLogin = false) {
  try {
    const rList = await fetch(CONFIG.scriptUrl, {
      method: "POST",
      redirect: "follow",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "admin_list", fecha: adminFecha, pass: adminPass })
    });
    const dList = await rList.json();
    if (!dList.ok) return false;

    adminRole = dList.role;
    adminUser = dList.user;
    if (dList.targetFecha) adminFecha = dList.targetFecha;

    cupoDefault = dList.cupoDefault || CONFIG.cupoDefault;
    cachedCupos = dList.cupos || {};
    cachedHorarios = (dList.horarios && dList.horarios.length) ? dList.horarios : [...CONFIG.horariosDefault];
    cachedDisabled = new Set(dList.disabled || []);
    cachedTurnos = dList.turnos || [];
    cachedDiasActivos = dList.diasActivos || [];

    if (adminRole === "rrhh") {
      renderStaff(dList.staff || []);
      renderHistorialLinks(dList.links || []);
      renderDiasActivos(cachedDiasActivos);
    }

    if (adminFecha) {
      $("detalleDiaCard").hidden = false;
      $("adminDia").textContent = formatFechaLarga(adminFecha);
      $("adminFechaIso").textContent = "Fecha: " + adminFecha;
      $("cuadroFechaTxt").textContent = formatFechaLarga(adminFecha);
      $("cuadroFechaPicker").value = adminFecha;
      if (adminRole === "rrhh") {
        renderAdminAgenda(cachedTurnos, cachedHorarios, cachedDisabled, cachedCupos);
      }
      renderCuadroActual();
    } else {
      $("detalleDiaCard").hidden = true;
      $("cuadroFechaTxt").textContent = "Sin entrevistas asignadas aún";
      $("vistaCuadroTabla").innerHTML = `<div style="color:var(--muted);padding:12px 0">No tenés entrevistas asignadas todavía.</div>`;
    }
    return true;
  } catch (e) {
    if (isInitialLogin) say($("adminLoginMsg"), "Error de conexión con el servidor.", "err");
    return false;
  }
}

function renderDiasActivos(diasActivos) {
  const box = $("listaDiasActivos");
  if (diasActivos.length === 0) {
    box.innerHTML = `<div style="color:var(--muted);font-size:14px">Todavía no hay días activos registrados.</div>`;
    return;
  }
  box.innerHTML = diasActivos.map(d => {
    const isCurrent = d.fecha === adminFecha;
    return `
      <div class="day-card ${isCurrent ? "current" : ""}">
        <div>
          <strong style="text-transform:capitalize">${formatFechaLarga(d.fecha)}</strong>
          ${d.asignadoA ? `<span class="badge asig" style="margin-left:6px">Asignado: ${esc(d.asignadoA)}</span>` : ""}
          <div style="font-size:13px;color:var(--muted)">
            ${d.fecha} · <b>${d.inscriptos}</b> inscripto(s) ${d.locales ? `· Local: <b>${esc(d.locales)}</b>` : ""}
          </div>
        </div>
        <button class="btn btn-sm ${isCurrent ? "btn-accent" : ""}" data-select-day="${d.fecha}">
          ${isCurrent ? "Viendo este día" : "Ver / Editar"}
        </button>
      </div>
    `;
  }).join("");

  box.querySelectorAll("[data-select-day]").forEach(btn => {
    btn.onclick = async () => {
      adminFecha = btn.getAttribute("data-select-day");
      setLoading(true, "Cargando día…");
      await cargarAdmin(false);
      setLoading(false);
    };
  });
}

function renderAdminAgenda(turnos, horariosDia, disabledSet, cuposMap) {
  const activos = horariosDia.filter(h => !disabledSet.has(h));
  const totalCapacidad = activos.reduce((acc, h) => acc + (cuposMap[h] || cupoDefault), 0);

  $("adminStats").innerHTML = `
    <div class="stat-box"><b>${turnos.length}</b><small>Inscriptos</small></div>
    <div class="stat-box"><b>${Math.max(0, totalCapacidad - turnos.length)}</b><small>Lugares libres</small></div>
    <div class="stat-box"><b>${activos.length}/${horariosDia.length}</b><small>Horarios activos</small></div>
  `;

  const cont = $("adminSchedule");
  cont.innerHTML = "";

  horariosDia.forEach(h => {
    const isOff = disabledSet.has(h);
    const lista = turnos.filter(t => t.horario === h);
    const cupoActual = cuposMap[h] || cupoDefault;

    const box = document.createElement("div");
    box.className = "admin-slot" + (isOff ? " off" : "");

    const badgeCls = isOff ? "off" : (lista.length > 0 ? "ok" : "");
    const badgeTxt = isOff ? "Horario dado de baja" : `${lista.length} / ${cupoActual} ocupados`;

    box.innerHTML = `
      <div class="admin-slot-head">
        <div>
          <strong style="font-size:17px">${h} hs</strong>
          <span class="badge ${badgeCls}" style="margin-left:8px">${badgeTxt}</span>
        </div>
        <div class="admin-slot-controls">
          <div class="cupo-inline-box">
            <span>Cupos:</span>
            <input type="number" min="1" max="50" value="${cupoActual}" data-cupo-inp="${h}">
            <button class="btn btn-sm" data-save-cupo="${h}">Guardar</button>
          </div>
          <button class="btn btn-sm ${isOff ? "" : "btn-danger"}" data-toggle="${h}">
            ${isOff ? "Habilitar" : "Dar de baja"}
          </button>
        </div>
      </div>
      <div class="slot-list">
        ${lista.length === 0
          ? `<div style="color:var(--muted);font-size:13px">Sin postulantes anotados en este horario.</div>`
          : lista.map(p => `
              <div class="person-row">
                <div class="person-info">
                  <b>${esc(p.nombre)} ${p.local ? `<span class="badge" style="margin-left:4px">${esc(p.local)}</span>` : ""}</b>
                  <span>${esc(p.email)}</span>
                </div>
                <button class="btn btn-sm btn-danger" data-cancel-email="${esc(p.email)}">Cancelar turno</button>
              </div>
            `).join("")
        }
      </div>
    `;

    box.querySelector(`[data-save-cupo="${h}"]`).onclick = async () => {
      const inp = box.querySelector(`[data-cupo-inp="${h}"]`);
      const nuevoCupo = parseInt(inp.value, 10);
      if (isNaN(nuevoCupo) || nuevoCupo < 1) return;
      setLoading(true, "Actualizando cupos…");
      await fetch(CONFIG.scriptUrl, {
        method: "POST",
        redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action: "admin_update_slot", fecha: adminFecha, horario: h, disable: isOff, cupo: nuevoCupo, pass: adminPass })
      });
      await cargarAdmin(false);
      setLoading(false);
      showToast(`✅ Cupos de ${h} hs actualizados a ${nuevoCupo}`);
    };

    box.querySelector("[data-toggle]").onclick = async () => {
      if (!isOff && lista.length > 0) {
        const ok = await showModal({
          title: `Dar de baja horario ${h} hs`,
          body: `Ya hay <b>${lista.length} persona(s)</b> anotada(s). ¿Querés cerrarlo para nuevos turnos?`,
          confirmText: "Dar de baja horario",
          danger: true
        });
        if (!ok) return;
      }
      setLoading(true, "Actualizando horario…");
      await fetch(CONFIG.scriptUrl, {
        method: "POST",
        redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action: "admin_update_slot", fecha: adminFecha, horario: h, disable: !isOff, cupo: cupoActual, pass: adminPass })
      });
      await cargarAdmin(false);
      setLoading(false);
      showToast(isOff ? "✅ Horario habilitado con éxito" : "✅ Horario dado de baja con éxito");
    };

    box.querySelectorAll("[data-cancel-email]").forEach(btn => {
      btn.onclick = async () => {
        const email = btn.getAttribute("data-cancel-email");
        const ok = await showModal({
          title: "Cancelar turno de postulante",
          body: `¿Confirmás eliminar el turno de <b>${esc(email)}</b> de las <b>${h} hs</b>?`,
          confirmText: "Eliminar turno",
          danger: true
        });
        if (!ok) return;
        setLoading(true, "Eliminando turno…");
        await fetch(CONFIG.scriptUrl, {
          method: "POST",
          redirect: "follow",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({ action: "cancelar", fecha: adminFecha, email, admin: true, pass: adminPass })
        });
        await cargarAdmin(false);
        setLoading(false);
        showToast("✅ Turno eliminado con éxito");
      };
    });

    cont.append(box);
  });
}

// =====================================================================
// PESTAÑA 3: CUADRO DE ENTREVISTAS (TABLA, CALENDARIO, GCAL, EXCEL, PDF)
// =====================================================================
$("btnViewTabla").onclick = () => {
  vistaCuadroModo = "tabla";
  $("btnViewTabla").classList.add("btn-accent");
  $("btnViewCalendario").classList.remove("btn-accent");
  $("vistaCuadroTabla").hidden = false;
  $("vistaCuadroCalendario").hidden = true;
};

$("btnViewCalendario").onclick = () => {
  vistaCuadroModo = "calendario";
  $("btnViewCalendario").classList.add("btn-accent");
  $("btnViewTabla").classList.remove("btn-accent");
  $("vistaCuadroTabla").hidden = true;
  $("vistaCuadroCalendario").hidden = false;
  if (adminFecha) {
    const [y, m] = adminFecha.split("-").map(Number);
    calMonthDate = new Date(y, m - 1, 1);
  }
  renderCalendarioMensual();
};

function renderCuadroActual() {
  actualizarLinkGCalAdmin();
  renderCuadroTabla();
  if (vistaCuadroModo === "calendario") renderCalendarioMensual();
}

function actualizarLinkGCalAdmin() {
  if (!adminFecha) return;
  const [y, m, d] = adminFecha.split("-").map(Number);
  const start = new Date(y, m - 1, d, 9, 0, 0);
  const end = new Date(y, m - 1, d, 13, 0, 0);
  const fmt = dt => dt.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";

  const resumen = cachedTurnos.map(t => `• ${t.horario} hs - ${t.nombre} (${t.email})`).join("\n");
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: `Entrevistas SÃO (${cachedTurnos.length} postulantes)`,
    dates: fmt(start) + "/" + fmt(end),
    details: resumen || "Jornada de entrevistas SÃO",
    location: "SÃO Medialunas y Café"
  });
  $("btnGCalAdmin").href = "https://calendar.google.com/calendar/render?" + params.toString();
}

function renderCuadroTabla() {
  const cont = $("vistaCuadroTabla");
  const filtro = $("filtroResultado").value;
  const activos = cachedHorarios.filter(h => !cachedDisabled.has(h) || cachedTurnos.some(t => t.horario === h));

  if (activos.length === 0) {
    cont.innerHTML = `<div style="color:var(--muted);padding:12px 0">No hay horarios configurados para este día.</div>`;
    return;
  }

  let rowsHtml = "";
  activos.forEach(h => {
    let lista = cachedTurnos.filter(t => t.horario === h);
    if (filtro === "PASA") lista = lista.filter(t => t.resultado === "PASA");
    else if (filtro === "NO_PASA") lista = lista.filter(t => t.resultado === "NO_PASA");
    else if (filtro === "PENDIENTE") lista = lista.filter(t => !t.resultado);

    const cupoEste = cachedCupos[h] || cupoDefault;
    if (lista.length === 0) {
      if (filtro !== "ALL") return;
      rowsHtml += `
        <tr>
          <td class="board-hour">${h} hs<div style="font-size:11px;font-weight:500;color:var(--muted)">0/${cupoEste} cupos</div></td>
          <td colspan="4" style="color:var(--muted);font-style:italic">Horario libre (${cupoEste} lugares disponibles)</td>
        </tr>
      `;
    } else {
      lista.forEach((p, idx) => {
        const rowCls = p.resultado === "PASA" ? "row-pasa" : (p.resultado === "NO_PASA" ? "row-nopasa" : "");
        rowsHtml += `
          <tr class="${rowCls}">
            ${idx === 0 ? `<td class="board-hour" rowspan="${lista.length}">${h} hs<div style="font-size:11px;font-weight:500;color:var(--muted)">${lista.length}/${cupoEste} cupos</div></td>` : ""}
            <td>
              <strong>${esc(p.nombre)}</strong>
              <div>
                ${p.local ? `<span class="badge">${esc(p.local)}</span>` : ""}
                ${adminRole === "rrhh" && p.asignadoA ? `<span class="badge asig">${esc(p.asignadoA)}</span>` : ""}
              </div>
            </td>
            <td style="color:var(--muted)">${esc(p.email)}</td>
            <td>
              <div class="eval-btns">
                <button class="btn-eval pass ${p.resultado === "PASA" ? "active" : ""}" title="Pasa a siguiente etapa" data-eval="PASA" data-email="${esc(p.email)}">✓</button>
                <button class="btn-eval fail ${p.resultado === "NO_PASA" ? "active" : ""}" title="No pasa" data-eval="NO_PASA" data-email="${esc(p.email)}">✕</button>
              </div>
            </td>
            <td>
              <div class="obs-box">
                <input class="obs-input" type="text" value="${esc(p.obs || "")}" placeholder="Observación…" data-obs-input="${esc(p.email)}">
                <button class="btn btn-sm" data-save-obs="${esc(p.email)}">Guardar</button>
              </div>
            </td>
          </tr>
        `;
      });
    }
  });

  cont.innerHTML = `
    <table class="board-table">
      <thead>
        <tr>
          <th>Horario</th>
          <th>Postulante</th>
          <th>Email</th>
          <th>Estado</th>
          <th>Observaciones</th>
        </tr>
      </thead>
      <tbody>${rowsHtml || `<tr><td colspan="5" style="color:var(--muted);text-align:center">Sin postulantes para este filtro.</td></tr>`}</tbody>
    </table>
  `;

  // Guardar Tick (PASA) o Cruz (NO_PASA)
  cont.querySelectorAll("[data-eval]").forEach(btn => {
    btn.onclick = async () => {
      const email = btn.getAttribute("data-email");
      const val = btn.getAttribute("data-eval");
      const turnoObj = cachedTurnos.find(t => t.email.toLowerCase() === email.toLowerCase());
      const nuevoEstado = (turnoObj && turnoObj.resultado === val) ? "" : val; // permite destildar si toca de nuevo

      setLoading(true, "Guardando estado…");
      await fetch(CONFIG.scriptUrl, {
        method: "POST",
        redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action: "admin_save_eval", fecha: adminFecha, email, resultado: nuevoEstado, pass: adminPass })
      });
      if (turnoObj) turnoObj.resultado = nuevoEstado;
      setLoading(false);
      renderCuadroTabla();
      showToast(nuevoEstado === "PASA" ? "✅ Marcado: Pasa" : (nuevoEstado === "NO_PASA" ? "❌ Marcado: No pasa" : "Estado limpiado"));
    };
  });

  // Guardar Observación
  cont.querySelectorAll("[data-save-obs]").forEach(btn => {
    btn.onclick = async () => {
      const email = btn.getAttribute("data-save-obs");
      const inp = cont.querySelector(`[data-obs-input="${CSS.escape(email)}"]`);
      const obs = inp ? inp.value.trim() : "";
      setLoading(true, "Guardando observación…");
      await fetch(CONFIG.scriptUrl, {
        method: "POST",
        redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action: "admin_save_eval", fecha: adminFecha, email, obs, pass: adminPass })
      });
      const turnoObj = cachedTurnos.find(t => t.email.toLowerCase() === email.toLowerCase());
      if (turnoObj) turnoObj.obs = obs;
      setLoading(false);
      showToast("✅ Observación guardada");
    };
  });
}

// Vista Calendario Mensual
function renderCalendarioMensual() {
  const cont = $("vistaCuadroCalendario");
  const year = calMonthDate.getFullYear();
  const month = calMonthDate.getMonth();
  const mesTitulo = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric" }).format(calMonthDate);

  const firstDay = new Date(year, month, 1).getDay(); // 0=Dom
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const eventosPorDia = {};
  cachedDiasActivos.forEach(d => { eventosPorDia[d.fecha] = d; });

  let cellsHtml = ["Dom","Lun","Mar","Mié","Jue","Vie","Sáb"].map(d => `<div class="cal-dow">${d}</div>`).join("");
  for (let i = 0; i < firstDay; i++) cellsHtml += `<div class="cal-cell empty"></div>`;

  for (let day = 1; day <= daysInMonth; day++) {
    const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const info = eventosPorDia[iso];
    const isSel = iso === adminFecha;
    cellsHtml += `
      <div class="cal-cell ${info ? "has-events" : ""} ${isSel ? "selected" : ""}" data-cal-iso="${iso}">
        <span class="cal-day-num">${day}</span>
        ${info ? `<span class="cal-event-pill">${info.inscriptos} turno(s)</span>` : ""}
      </div>
    `;
  }

  cont.innerHTML = `
    <div class="cal-header">
      <button class="btn btn-sm" id="btnCalPrev">◀ Anterior</button>
      <strong style="text-transform:capitalize;font-size:16px">${mesTitulo}</strong>
      <button class="btn btn-sm" id="btnCalNext">Siguiente ▶</button>
    </div>
    <div class="cal-grid">${cellsHtml}</div>
  `;

  cont.querySelector("#btnCalPrev").onclick = () => { calMonthDate = new Date(year, month - 1, 1); renderCalendarioMensual(); };
  cont.querySelector("#btnCalNext").onclick = () => { calMonthDate = new Date(year, month + 1, 1); renderCalendarioMensual(); };

  cont.querySelectorAll("[data-cal-iso]").forEach(cell => {
    cell.onclick = async () => {
      adminFecha = cell.getAttribute("data-cal-iso");
      setLoading(true, "Cargando día…");
      await cargarAdmin(false);
      setLoading(false);
      $("btnViewTabla").click();
    };
  });
}

// Exportar Excel (.csv con BOM UTF-8 para abrir directo en Excel con tildes)
$("btnExportExcel").onclick = () => {
  if (!adminFecha) return;
  const filas = [["Fecha", "Horario", "Postulante", "Email", "Local", "Asignado a", "Estado", "Observaciones"]];
  cachedTurnos.forEach(t => {
    const est = t.resultado === "PASA" ? "Pasa" : (t.resultado === "NO_PASA" ? "No pasa" : "Pendiente");
    filas.push([t.fecha, t.horario, t.nombre, t.email, t.local, t.asignadoA, est, t.obs]);
  });

  const csv = "\uFEFF" + filas.map(r => r.map(v => `"${String(v || "").replace(/"/g, '""')}"`).join(";")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `Entrevistas_SAO_${adminFecha}.csv`;
  link.click();
};

// Exportar PDF (impresión limpia del cuadro)
$("btnExportPDF").onclick = () => {
  if (vistaCuadroModo !== "tabla") $("btnViewTabla").click();
  window.print();
};

initApp();