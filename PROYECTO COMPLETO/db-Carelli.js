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
  if (!hasColumn('locales', 'foto_obligatoria')) {
    db.run("ALTER TABLE locales ADD COLUMN foto_obligatoria INTEGER DEFAULT 1");
    console.log('Migracion: columna foto_obligatoria agregada a locales.');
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
  if (!hasColumn('horarios', 'dias')) {
    db.run("ALTER TABLE horarios ADD COLUMN dias TEXT");
    const s = db.prepare("SELECT id, dia_inicio, dia_fin FROM horarios");
    while (s.step()) {
      const r = s.getAsObject();
      const arr = [];
      for (let d = r.dia_inicio; d <= r.dia_fin; d++) arr.push(String(d));
      const u = db.prepare("UPDATE horarios SET dias = ? WHERE id = ?");
      u.bind([arr.join(','), r.id]);
      u.step();
      u.free();
    }
    s.free();
    console.log('Migracion: columna dias agregada a horarios.');
  }
}

function seedAdmin(hashedPassword) {
  if (!buscarUsuario('westcompany')) {
    db.run("INSERT INTO usuarios (username, password, nombre, dni, rol) VALUES (?, ?, ?, ?, 'admin')", ['westcompany', hashedPassword, 'Administrador', '00.000.000']);
    saveDB();
  }
}

function crearUsuario(username, hashedPassword, nombre, dni) {
  db.run("INSERT INTO usuarios (username, password, nombre, dni, rol, bloqueos) VALUES (?, ?, ?, ?, 'guardia', '{}')", [username, hashedPassword, nombre, dni]);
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

/* ===== TURNOS (antes registros individuales) ===== */

function guardarRegistro(userId, nombre, dni, latitud, longitud, foto, servicio, timestamp, horarioId) {
  db.run("INSERT INTO registros (user_id, nombre, dni, latitud, longitud, foto, servicio, tipo, timestamp, horario_id) VALUES (?, ?, ?, ?, ?, ?, ?, 'ingreso', ?, ?)", [userId, nombre, dni, latitud, longitud, foto, servicio, timestamp, horarioId || null]);
  saveDB();
  return db.exec("SELECT last_insert_rowid()")[0].values[0][0];
}

function completarRegistro(id, egresoLat, egresoLng, egresoFoto, egresoTimestamp) {
  db.run("UPDATE registros SET egreso_lat = ?, egreso_lng = ?, egreso_foto = ?, egreso_timestamp = ? WHERE id = ?", [egresoLat, egresoLng, egresoFoto, egresoTimestamp, id]);
  saveDB();
}

function listarRegistros() {
  const s = db.prepare("SELECT r.id, r.nombre, r.dni, r.servicio, r.timestamp, r.egreso_timestamp, r.horario_id, u.username, u.id as user_id FROM registros r JOIN usuarios u ON r.user_id = u.id ORDER BY r.timestamp DESC");
  const r = []; while (s.step()) r.push(s.getAsObject()); s.free(); return r;
}

function buscarRegistroPorId(id) {
  const s = db.prepare("SELECT r.*, u.username FROM registros r JOIN usuarios u ON r.user_id = u.id WHERE r.id = ?"); s.bind([id]);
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

function eliminarRegistro(id) {
  db.run("DELETE FROM registros WHERE id = ?", [id]);
  saveDB();
}

function eliminarRegistros(ids) {
  if (!ids || !ids.length) return;
  const placeholders = ids.map(function () { return '?'; }).join(',');
  db.run("DELETE FROM registros WHERE id IN (" + placeholders + ")", ids);
  saveDB();
}

function eliminarTodosLosRegistros() {
  db.run("DELETE FROM registros");
  saveDB();
}

function listarActivos() {
  const s = db.prepare("SELECT r.id, r.user_id, r.nombre, r.dni, r.servicio, r.timestamp, u.username FROM registros r JOIN usuarios u ON r.user_id = u.id WHERE r.egreso_timestamp IS NULL ORDER BY r.timestamp DESC");
  const r = []; while (s.step()) r.push(s.getAsObject()); s.free(); return r;
}

function listarLocales() {
  const s = db.prepare("SELECT * FROM locales ORDER BY nombre");
  const r = []; while (s.step()) r.push(s.getAsObject()); s.free(); return r;
}

function crearLocal(nombre, latitud, longitud, foto_obligatoria) {
  db.run("INSERT INTO locales (nombre, latitud, longitud, foto_obligatoria) VALUES (?, ?, ?, ?)", [nombre, latitud || null, longitud || null, foto_obligatoria !== undefined ? (foto_obligatoria ? 1 : 0) : 1]);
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
  const dia = String(new Date().getDay());
  const s = db.prepare("SELECT id, horario_inicio, horario_fin, dias FROM horarios WHERE local_id = ? AND INSTR(',' || dias || ',', ',' || ? || ',') > 0 ORDER BY horario_inicio");
  s.bind([localId, dia]);
  const r = []; while (s.step()) r.push(s.getAsObject()); s.free(); return r;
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
  const s = db.prepare("SELECT DISTINCT l.id, l.nombre FROM horarios h JOIN locales l ON h.local_id = l.id WHERE h.guardia_id = ? ORDER BY l.nombre");
  s.bind([guardiaId]);
  const r = []; while (s.step()) r.push(s.getAsObject()); s.free(); return r;
}

function buscarHorarioGuardia(localId, guardiaId, diaSemana) {
  const s = db.prepare("SELECT * FROM horarios WHERE local_id = ? AND guardia_id = ? AND INSTR(',' || dias || ',', ',' || ? || ',') > 0");
  s.bind([localId, guardiaId, String(diaSemana)]);
  let h = null; if (s.step()) h = s.getAsObject(); s.free(); return h;
}

function listarHorariosPorLocal(localId) {
  const s = db.prepare("SELECT h.*, u.nombre AS guardia_nombre FROM horarios h LEFT JOIN usuarios u ON h.guardia_id = u.id WHERE h.local_id = ? ORDER BY h.horario_inicio"); s.bind([localId]);
  const r = []; while (s.step()) r.push(s.getAsObject()); s.free(); return r;
}

function crearHorario(localId, guardiaId, horarioInicio, horarioFin, dias) {
  db.run("INSERT INTO horarios (local_id, guardia_id, horario_inicio, horario_fin, dias) VALUES (?, ?, ?, ?, ?)", [localId, guardiaId, horarioInicio, horarioFin, dias || '0,1,2,3,4,5,6']);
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

function contarGuardiasEnGrupo(servicioNombre, horarioId) {
  const h = db.prepare("SELECT local_id, horario_inicio, horario_fin, dias FROM horarios WHERE id = ?");
  h.bind([horarioId]);
  if (!h.step()) { h.free(); return { asignados: 0, activos: 0 }; }
  const hr = h.getAsObject();
  h.free();

  const g = db.prepare("SELECT id, guardia_id FROM horarios WHERE local_id = ? AND horario_inicio = ? AND horario_fin = ? AND dias = ?");
  g.bind([hr.local_id, hr.horario_inicio, hr.horario_fin, hr.dias]);
  const ids = []; const guardias = new Set();
  while (g.step()) { const r = g.getAsObject(); ids.push(r.id); if (r.guardia_id) guardias.add(r.guardia_id); }
  g.free();

  if (!ids.length) return { asignados: 0, activos: 0 };
  const ph = ids.map(function () { return '?'; }).join(',');
  const ac = db.prepare("SELECT COUNT(*) as cnt FROM registros WHERE servicio = ? AND horario_id IN (" + ph + ") AND egreso_timestamp IS NULL");
  ac.bind([servicioNombre].concat(ids));
  ac.step();
  const activos = ac.getAsObject().cnt;
  ac.free();

  return { asignados: guardias.size, activos: activos };
}

module.exports = {
  initDB, seedAdmin,
  crearUsuario, eliminarUsuario, buscarUsuario, buscarUsuarioPorId,
  listarUsuarios, actualizarUsuario, actualizarBloqueos,
  guardarRegistro, completarRegistro, listarRegistros, buscarRegistroPorId,
  listarLocales, crearLocal, actualizarLocal, eliminarLocal,
  listarGuardias,
  listarHorariosPorLocal, crearHorario, actualizarHorario, eliminarHorario, eliminarHorariosPorLocal, contarGuardiasEnGrupo,
  listarLocalesPorGuardia, buscarHorarioGuardia,
  tieneServicioActivo, tieneServicioActivoPorNombreDni, eliminarRegistro, eliminarRegistros, eliminarTodosLosRegistros, listarActivos,
  calcularDistanciaMetros, listarHorariosPublicosPorLocal
};
