const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'data', 'west_control.db');
let db = null, SQL = null;

async function initDB() {
  SQL = await initSqlJs();
  const dir = path.dirname(DB_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  if (fs.existsSync(DB_PATH)) {
    db = new SQL.Database(fs.readFileSync(DB_PATH));
  } else {
    db = new SQL.Database();
  }
  db.run('PRAGMA foreign_keys = ON');
  initTables();
  migrate();
  saveDB();
}

function saveDB() {
  fs.writeFileSync(DB_PATH, Buffer.from(db.export()));
}

function hasColumn(table, col) {
  const s = db.prepare('PRAGMA table_info(' + table + ')');
  while (s.step()) { if (s.getAsObject().name === col) { s.free(); return true; } }
  s.free(); return false;
}

function initTables() {
  db.run("CREATE TABLE IF NOT EXISTS usuarios (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, password TEXT NOT NULL, nombre TEXT NOT NULL, dni TEXT NOT NULL, rol TEXT DEFAULT 'guardia', bloqueos TEXT DEFAULT '{}', created_at DATETIME DEFAULT CURRENT_TIMESTAMP)");
  db.run("CREATE TABLE IF NOT EXISTS registros (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, nombre TEXT NOT NULL, dni TEXT NOT NULL, latitud REAL, longitud REAL, foto TEXT, servicio TEXT NOT NULL, tipo TEXT DEFAULT 'ingreso', timestamp TEXT, FOREIGN KEY (user_id) REFERENCES usuarios(id))");
  db.run("CREATE TABLE IF NOT EXISTS locales (id INTEGER PRIMARY KEY AUTOINCREMENT, nombre TEXT UNIQUE NOT NULL)");
  db.run("CREATE TABLE IF NOT EXISTS horarios (id INTEGER PRIMARY KEY AUTOINCREMENT, local_id INTEGER NOT NULL, guardia_id INTEGER, horario_inicio TEXT, horario_fin TEXT, dia_inicio INTEGER DEFAULT 0, dia_fin INTEGER DEFAULT 6, FOREIGN KEY (local_id) REFERENCES locales(id) ON DELETE CASCADE, FOREIGN KEY (guardia_id) REFERENCES usuarios(id))");
}

function migrate() {
  if (!hasColumn('usuarios', 'rol')) db.run("ALTER TABLE usuarios ADD COLUMN rol TEXT DEFAULT 'guardia'");
  if (!hasColumn('usuarios', 'bloqueos')) db.run("ALTER TABLE usuarios ADD COLUMN bloqueos TEXT DEFAULT '{}'");
  if (!hasColumn('registros', 'tipo')) db.run("ALTER TABLE registros ADD COLUMN tipo TEXT DEFAULT 'ingreso'");
  if (!hasColumn('registros', 'timestamp')) db.run("ALTER TABLE registros ADD COLUMN timestamp TEXT");
  if (!hasColumn('registros', 'egreso_timestamp')) {
    db.run("ALTER TABLE registros ADD COLUMN egreso_timestamp TEXT");
    db.run("ALTER TABLE registros ADD COLUMN egreso_lat REAL");
    db.run("ALTER TABLE registros ADD COLUMN egreso_lng REAL");
    db.run("ALTER TABLE registros ADD COLUMN egreso_foto TEXT");
    db.run("DELETE FROM registros");
    console.log('Migracion: columnas egreso agregadas, registros anteriores eliminados (nuevo modelo: turno completo).');
  }
  if (!hasColumn('locales', 'latitud')) {
    db.run("ALTER TABLE locales ADD COLUMN latitud REAL");
    db.run("ALTER TABLE locales ADD COLUMN longitud REAL");
    console.log('Migracion: columnas latitud/longitud agregadas a locales.');
  }
  if (!hasColumn('registros', 'horario_id')) {
    db.run("ALTER TABLE registros ADD COLUMN horario_id INTEGER");
    console.log('Migracion: columna horario_id agregada a registros.');
  }
  if (!hasColumn('locales', 'requiere_foto')) {
    db.run("ALTER TABLE locales ADD COLUMN requiere_foto INTEGER DEFAULT 0");
    console.log('Migracion: columna requiere_foto agregada a locales.');
  }
  if (!hasColumn('registros', 'ingreso_diff')) {
    db.run("ALTER TABLE registros ADD COLUMN ingreso_diff INTEGER");
    console.log('Migracion: columna ingreso_diff agregada a registros.');
  }
  if (!hasColumn('registros', 'egreso_diff')) {
    db.run("ALTER TABLE registros ADD COLUMN egreso_diff INTEGER");
    console.log('Migracion: columna egreso_diff agregada a registros.');
  }
  if (!hasColumn('registros', 'admin_completado')) {
    db.run("ALTER TABLE registros ADD COLUMN admin_completado INTEGER DEFAULT 0");
    console.log('Migracion: columna admin_completado agregada a registros.');
  }
  if (!hasColumn('notificaciones', 'id')) {
    db.run("CREATE TABLE IF NOT EXISTS notificaciones (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, mensaje TEXT NOT NULL, leida INTEGER DEFAULT 0, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (user_id) REFERENCES usuarios(id))");
    console.log('Migracion: tabla notificaciones creada.');
  }
  if (!hasColumn('valores_servicio', 'id')) {
    db.run("CREATE TABLE IF NOT EXISTS valores_servicio (id INTEGER PRIMARY KEY AUTOINCREMENT, servicio_id INTEGER NOT NULL, mes INTEGER NOT NULL, anio INTEGER NOT NULL, valor_hs_sueldo REAL DEFAULT 0, valor_hs_servicio REAL DEFAULT 0, UNIQUE(servicio_id, mes, anio), FOREIGN KEY (servicio_id) REFERENCES locales(id) ON DELETE CASCADE)");
    console.log('Migracion: tabla valores_servicio creada.');
  }
  if (hasColumn('locales', 'guardia_id')) {
    const s = db.prepare("SELECT id, guardia_id, horario_inicio, horario_fin FROM locales WHERE guardia_id IS NOT NULL");
    while (s.step()) {
      const r = s.getAsObject();
      const existing = db.prepare("SELECT id FROM horarios WHERE local_id = ? AND guardia_id = ?");
      existing.bind([r.id, r.guardia_id]);
      if (!existing.step()) {
        existing.free();
        db.run("INSERT INTO horarios (local_id, guardia_id, horario_inicio, horario_fin) VALUES (?, ?, ?, ?)", [r.id, r.guardia_id, r.horario_inicio, r.horario_fin]);
      } else { existing.free(); }
    }
    s.free();
  }
}

function seedAdmin(hashedPassword) {
  if (!buscarUsuario('westcompany')) {
    db.run("INSERT INTO usuarios (username, password, nombre, dni, rol) VALUES (?, ?, ?, ?, 'admin')", ['westcompany', hashedPassword, 'Administrador', '00.000.000']);
    saveDB();
  }
}

function crearUsuario(username, hashedPassword, nombre, dni, rol) {
  db.run("INSERT INTO usuarios (username, password, nombre, dni, rol, bloqueos) VALUES (?, ?, ?, ?, ?, '{}')", [username, hashedPassword, nombre, dni, rol || 'guardia']);
  saveDB();
}

function eliminarUsuario(id) {
  db.run("DELETE FROM usuarios WHERE id = ?", [id]);
  saveDB();
}

function buscarUsuario(username) {
  const s = db.prepare("SELECT * FROM usuarios WHERE username = ?"); s.bind([username]);
  let u = null; if (s.step()) u = s.getAsObject(); s.free(); return u;
}

function buscarUsuarioPorId(id) {
  const s = db.prepare("SELECT id, username, nombre, dni, rol, bloqueos FROM usuarios WHERE id = ?"); s.bind([id]);
  let u = null; if (s.step()) u = s.getAsObject(); s.free(); return u;
}

function listarUsuarios() {
  const s = db.prepare("SELECT id, username, password, nombre, dni, rol, bloqueos, created_at FROM usuarios");
  const r = []; while (s.step()) r.push(s.getAsObject()); s.free(); return r;
}

function actualizarUsuario(id, campos) {
  const sets = []; const vals = [];
  Object.keys(campos).forEach(k => { sets.push(k + ' = ?'); vals.push(campos[k]); });
  vals.push(id);
  db.run("UPDATE usuarios SET " + sets.join(', ') + " WHERE id = ?", vals);
  saveDB();
}

function actualizarBloqueos(id, bloqueos) {
  db.run("UPDATE usuarios SET bloqueos = ? WHERE id = ?", [JSON.stringify(bloqueos), id]);
  saveDB();
}

function crearNotificacion(userId, mensaje) {
  db.run("INSERT INTO notificaciones (user_id, mensaje) VALUES (?, ?)", [userId, mensaje]);
  saveDB();
}

function notificacionesPendientes(userId) {
  const s = db.prepare("SELECT id, mensaje, created_at FROM notificaciones WHERE user_id = ? AND leida = 0 ORDER BY created_at DESC LIMIT 50");
  s.bind([userId]);
  const r = []; while (s.step()) r.push(s.getAsObject()); s.free(); return r;
}

function marcarNotificacionesLeidas(userId) {
  db.run("UPDATE notificaciones SET leida = 1 WHERE user_id = ? AND leida = 0", [userId]);
  saveDB();
}

function getValoresServicio(servicioId, mes, anio) {
  const s = db.prepare("SELECT valor_hs_sueldo, valor_hs_servicio FROM valores_servicio WHERE servicio_id = ? AND mes = ? AND anio = ?");
  s.bind([servicioId, mes, anio]);
  var r = null; if (s.step()) r = s.getAsObject(); s.free();
  return r || { valor_hs_sueldo: 0, valor_hs_servicio: 0 };
}

function setValoresServicio(servicioId, mes, anio, valorHsSueldo, valorHsServicio) {
  const s = db.prepare("INSERT INTO valores_servicio (servicio_id, mes, anio, valor_hs_sueldo, valor_hs_servicio) VALUES (?, ?, ?, ?, ?) ON CONFLICT(servicio_id, mes, anio) DO UPDATE SET valor_hs_sueldo = excluded.valor_hs_sueldo, valor_hs_servicio = excluded.valor_hs_servicio");
  s.run([servicioId, mes, anio, valorHsSueldo, valorHsServicio]);
  s.free();
  saveDB();
}

function listarRegistrosPorServicioYMes(servicioId, anio, mes) {
  const s = db.prepare("SELECT r.id, r.user_id, COALESCE(u.nombre, r.nombre) AS nombre, COALESCE(u.dni, r.dni) AS dni, r.servicio, r.timestamp, r.egreso_timestamp FROM registros r LEFT JOIN usuarios u ON r.user_id = u.id WHERE r.servicio = (SELECT nombre FROM locales WHERE id = ?) AND r.timestamp IS NOT NULL AND r.timestamp LIKE ? ORDER BY r.timestamp ASC");
  var pad = anio + '-' + String(mes).padStart(2, '0') + '%';
  s.bind([servicioId, pad]);
  const r = []; while (s.step()) r.push(s.getAsObject()); s.free();
  return r;
}

/* ===== TURNOS (antes registros individuales) ===== */

function guardarRegistro(userId, nombre, dni, latitud, longitud, foto, servicio, timestamp, horarioId, ingresoDiff) {
  db.run("INSERT INTO registros (user_id, nombre, dni, latitud, longitud, foto, servicio, tipo, timestamp, horario_id, ingreso_diff) VALUES (?, ?, ?, ?, ?, ?, ?, 'ingreso', ?, ?, ?)", [userId, nombre, dni, latitud, longitud, foto, servicio, timestamp, horarioId || null, ingresoDiff != null ? ingresoDiff : null]);
  saveDB();
  return db.exec("SELECT last_insert_rowid()")[0].values[0][0];
}

function completarRegistro(id, egresoLat, egresoLng, egresoFoto, egresoTimestamp, egresoDiff, adminCompletado) {
  db.run("UPDATE registros SET egreso_lat = ?, egreso_lng = ?, egreso_foto = ?, egreso_timestamp = ?, egreso_diff = ?, admin_completado = ? WHERE id = ?", [egresoLat, egresoLng, egresoFoto, egresoTimestamp, egresoDiff != null ? egresoDiff : null, adminCompletado ? 1 : 0, id]);
  saveDB();
}

function eliminarRegistros(ids) {
  if (!ids || !ids.length) return;
  const ph = ids.map(function () { return '?'; }).join(',');
  db.run("DELETE FROM registros WHERE id IN (" + ph + ")", ids);
  saveDB();
}

function listarRegistros() {
  const s = db.prepare("SELECT r.id, u.nombre AS nombre, u.dni AS dni, r.servicio, r.timestamp, r.egreso_timestamp, r.horario_id, r.ingreso_diff, r.egreso_diff, u.username, u.id as user_id FROM registros r JOIN usuarios u ON r.user_id = u.id ORDER BY r.timestamp DESC");
  const r = []; while (s.step()) r.push(s.getAsObject()); s.free(); return r;
}

function buscarRegistroPorId(id) {
  const s = db.prepare("SELECT r.id, r.user_id, u.nombre AS nombre, u.dni AS dni, r.servicio, r.timestamp, r.egreso_timestamp, r.horario_id, r.ingreso_diff, r.egreso_diff, r.admin_completado, r.egreso_lat, r.egreso_lng, r.egreso_foto, u.username FROM registros r JOIN usuarios u ON r.user_id = u.id WHERE r.id = ?"); s.bind([id]);
  let reg = null; if (s.step()) reg = s.getAsObject(); s.free(); return reg;
}

function tieneServicioActivo(userId) {
  const s = db.prepare("SELECT * FROM registros WHERE user_id = ? AND egreso_timestamp IS NULL ORDER BY timestamp DESC LIMIT 1");
  s.bind([userId]);
  let r = null; if (s.step()) r = s.getAsObject(); s.free();
  return r;
}

function tieneServicioActivoPorNombreDni(nombre, dni, servicio) {
  const s = db.prepare("SELECT * FROM registros WHERE nombre = ? AND dni = ? AND servicio = ? AND egreso_timestamp IS NULL ORDER BY timestamp DESC LIMIT 1");
  s.bind([nombre, dni, servicio]);
  let r = null; if (s.step()) r = s.getAsObject(); s.free();
  return r;
}

function eliminarTodosLosRegistros() {
  db.run("DELETE FROM registros");
  saveDB();
}

function listarActivos() {
  const s = db.prepare("SELECT r.id, r.user_id, u.nombre AS nombre, u.dni AS dni, r.servicio, r.timestamp, u.username FROM registros r JOIN usuarios u ON r.user_id = u.id WHERE r.egreso_timestamp IS NULL ORDER BY r.timestamp DESC");
  const r = []; while (s.step()) r.push(s.getAsObject()); s.free(); return r;
}

function listarLocales() {
  const s = db.prepare("SELECT * FROM locales ORDER BY nombre");
  const r = []; while (s.step()) r.push(s.getAsObject()); s.free(); return r;
}

function crearLocal(nombre, latitud, longitud) {
  db.run("INSERT INTO locales (nombre, latitud, longitud, requiere_foto) VALUES (?, ?, ?, 0)", [nombre, latitud || null, longitud || null]);
  saveDB();
}

function calcularDistanciaMetros(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat/2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng/2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function listarHorariosPublicosPorLocal(localId) {
  const dia = new Date().getDay();
  const s = db.prepare("SELECT MIN(h.id) as id, h.horario_inicio, h.horario_fin, h.dia_inicio, h.dia_fin, COUNT(*) as capacidad FROM horarios h WHERE h.local_id = ? AND h.dia_inicio <= ? AND h.dia_fin >= ? GROUP BY h.horario_inicio, h.horario_fin, h.dia_inicio, h.dia_fin ORDER BY h.horario_inicio");
  s.bind([localId, dia, dia]);
  const r = [];
  while (s.step()) {
    var h = s.getAsObject();
    h.capacidad = Number(h.capacidad);
    // count active registrations for this schedule group
    var s2 = db.prepare("SELECT COUNT(*) as cnt FROM registros WHERE horario_id IN (SELECT h2.id FROM horarios h2 WHERE h2.local_id = ? AND h2.horario_inicio = ? AND h2.horario_fin = ? AND h2.dia_inicio = ? AND h2.dia_fin = ?) AND egreso_timestamp IS NULL");
    s2.bind([localId, h.horario_inicio, h.horario_fin, h.dia_inicio, h.dia_fin]);
    s2.step();
    h.registrados = Number(s2.getAsObject().cnt);
    s2.free();
    r.push(h);
  }
  s.free();
  return r;
}

function actualizarLocal(id, campos) {
  const sets = []; const vals = [];
  Object.keys(campos).forEach(k => { sets.push(k + ' = ?'); vals.push(campos[k]); });
  vals.push(id);
  db.run("UPDATE locales SET " + sets.join(', ') + " WHERE id = ?", vals);
  saveDB();
}

function eliminarLocal(id) {
  db.run("DELETE FROM horarios WHERE local_id = ?", [id]);
  db.run("DELETE FROM locales WHERE id = ?", [id]);
  saveDB();
}

function listarGuardias() {
  const s = db.prepare("SELECT id, nombre, dni, username FROM usuarios WHERE rol = 'guardia' ORDER BY nombre");
  const r = []; while (s.step()) r.push(s.getAsObject()); s.free(); return r;
}

function listarLocalesPorGuardia(guardiaId) {
  const s = db.prepare("SELECT DISTINCT l.id, l.nombre, l.requiere_foto FROM horarios h JOIN locales l ON h.local_id = l.id WHERE h.guardia_id = ? ORDER BY l.nombre");
  s.bind([guardiaId]);
  const r = []; while (s.step()) r.push(s.getAsObject()); s.free(); return r;
}

function buscarHorarioGuardia(localId, guardiaId, diaSemana) {
  const s = db.prepare("SELECT * FROM horarios WHERE local_id = ? AND guardia_id = ? AND dia_inicio <= ? AND dia_fin >= ?");
  s.bind([localId, guardiaId, diaSemana, diaSemana]);
  let h = null; if (s.step()) h = s.getAsObject(); s.free(); return h;
}

function listarHorariosPorLocal(localId) {
  const s = db.prepare("SELECT h.*, u.nombre AS guardia_nombre FROM horarios h LEFT JOIN usuarios u ON h.guardia_id = u.id WHERE h.local_id = ? ORDER BY h.horario_inicio"); s.bind([localId]);
  const r = []; while (s.step()) r.push(s.getAsObject()); s.free(); return r;
}

function buscarHorarioPorId(id) {
  const s = db.prepare("SELECT * FROM horarios WHERE id = ?"); s.bind([id]);
  let h = null; if (s.step()) h = s.getAsObject(); s.free(); return h;
}

function crearHorario(localId, guardiaId, horarioInicio, horarioFin, diaInicio, diaFin) {
  db.run("INSERT INTO horarios (local_id, guardia_id, horario_inicio, horario_fin, dia_inicio, dia_fin) VALUES (?, ?, ?, ?, ?, ?)", [localId, guardiaId, horarioInicio, horarioFin, diaInicio, diaFin]);
  saveDB();
}

function actualizarHorario(id, campos) {
  const sets = []; const vals = [];
  Object.keys(campos).forEach(k => { sets.push(k + ' = ?'); vals.push(campos[k]); });
  vals.push(id);
  db.run("UPDATE horarios SET " + sets.join(', ') + " WHERE id = ?", vals);
  saveDB();
}

function eliminarHorario(id) {
  db.run("DELETE FROM horarios WHERE id = ?", [id]);
  saveDB();
}

function eliminarHorariosPorLocal(localId) {
  db.run("DELETE FROM horarios WHERE local_id = ?", [localId]);
  saveDB();
}

module.exports = {
  initDB, seedAdmin,
  crearUsuario, eliminarUsuario, buscarUsuario, buscarUsuarioPorId,
  listarUsuarios, actualizarUsuario, actualizarBloqueos,
  guardarRegistro, completarRegistro, eliminarRegistros, listarRegistros, buscarRegistroPorId,
  listarLocales, crearLocal, actualizarLocal, eliminarLocal,
  listarGuardias,
  listarHorariosPorLocal, buscarHorarioPorId, crearHorario, actualizarHorario, eliminarHorario, eliminarHorariosPorLocal,
  listarLocalesPorGuardia, buscarHorarioGuardia,
  tieneServicioActivo, tieneServicioActivoPorNombreDni, eliminarTodosLosRegistros, listarActivos,
  calcularDistanciaMetros, listarHorariosPublicosPorLocal,
  crearNotificacion, notificacionesPendientes, marcarNotificacionesLeidas,
  getValoresServicio, setValoresServicio, listarRegistrosPorServicioYMes
};
