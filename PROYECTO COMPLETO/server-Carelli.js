process.env.TZ = 'America/Argentina/Buenos_Aires';

const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const {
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
} = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

function argTime() {
  const d = new Date();
  return d.getFullYear() + '-' +
    String(d.getMonth()+1).padStart(2,'0') + '-' +
    String(d.getDate()).padStart(2,'0') + ' ' +
    String(d.getHours()).padStart(2,'0') + ':' +
    String(d.getMinutes()).padStart(2,'0') + ':' +
    String(d.getSeconds()).padStart(2,'0');
}

app.set('trust proxy', 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' }, contentSecurityPolicy: false }));
const authLimiter = rateLimit({ windowMs: 15*60*1000, max: 30, message: { error: 'Demasiados intentos.' } });
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(session({
  secret: process.env.SESSION_SECRET || 'west-security-prod-secret-change-me',
  resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, secure: false, sameSite: 'lax', maxAge: 24*60*60*1000 }
}));
app.use(express.static(path.join(__dirname, 'public')));

function requiereAuth(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: 'No autenticado' });
  next();
}

function requiereAdmin(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: 'No autenticado' });
  const user = buscarUsuarioPorId(req.session.userId);
  if (!user || user.rol !== 'admin') return res.status(403).json({ error: 'Acceso denegado' });
  next();
}

/* ===== UNIFIED LOGIN ===== */
app.post('/api/login', authLimiter, async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'Completá todos los campos.' });

    const user = buscarUsuario(username);
    if (!user) return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });

    const match = await bcrypt.compare(password, user.password);
    if (!match) return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });

    req.session.userId = user.id;
    res.json({ success: true, rol: user.rol, user: { id: user.id, username: user.username, nombre: user.nombre, dni: user.dni, rol: user.rol } });
  } catch (err) {
    console.error('Error en login:', err);
    res.status(500).json({ error: 'Error interno.' });
  }
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => res.json({ success: true }));
});

app.get('/api/me', requiereAuth, (req, res) => {
  const user = buscarUsuarioPorId(req.session.userId);
  if (!user) return res.status(404).json({ error: 'No encontrado.' });
  user.bloqueos = JSON.parse(user.bloqueos || '{}');
  res.json({ user });
});

/* ===== GUARD ROUTES ===== */
app.post('/api/guardias', requiereAuth, (req, res) => {
  try {
    const { nombre, dni, latitud, longitud, foto, servicio: sNombre, tipo, horario_id } = req.body;
    if (!nombre || !dni || !sNombre) return res.status(400).json({ error: 'Nombre, DNI y servicio obligatorios.' });

    const userId = req.session.userId;
    const local = listarLocales().find(l => l.nombre === sNombre);
    if (!local) return res.status(400).json({ error: 'Servicio no encontrado.' });

    if (!local.latitud || !local.longitud) return res.status(400).json({ error: 'El servicio no tiene ubicación configurada. Consultá al administrador.' });

    if (!latitud || !longitud) return res.status(400).json({ error: 'Primero obtené tu ubicación actual.' });

    const distancia = calcularDistanciaMetros(latitud, longitud, local.latitud, local.longitud);
    if (distancia > 100) return res.status(403).json({ error: 'No estás en la ubicación del servicio. Distancia: ' + Math.round(distancia) + 'm.' });

    const fotoRequerida = local.foto_obligatoria !== 0;
    if (fotoRequerida && !foto) return res.status(400).json({ error: 'La foto de prueba es obligatoria para este servicio.' });

    const ts = argTime();

    if (tipo === 'ingreso') {
      const activo = tieneServicioActivo(userId) || tieneServicioActivoPorNombreDni(nombre, dni, sNombre);
      if (activo) return res.status(400).json({ error: 'El guardia ' + nombre + ' ya tiene un servicio activo (' + activo.servicio + '). Registrá el egreso primero.' });

      const horariosDia = listarHorariosPublicosPorLocal(local.id);
      if (!horariosDia.length) return res.status(403).json({ error: 'No hay turnos disponibles para hoy en este servicio.' });

      if (!horario_id) return res.status(400).json({ error: 'Seleccioná el turno al que ingresás.' });

      const horarioValido = horariosDia.some(h => h.id === parseInt(horario_id));
      if (!horarioValido) return res.status(400).json({ error: 'El turno seleccionado no es válido para hoy.' });

      const grupo = contarGuardiasEnGrupo(sNombre, parseInt(horario_id));
      if (grupo.asignados > 0 && grupo.activos >= grupo.asignados) {
        return res.status(403).json({ error: 'Ya se alcanzó el máximo de guardias activos para este turno en este servicio.' });
      }

      const id = guardarRegistro(userId, nombre, dni, latitud, longitud, foto, sNombre, ts, horario_id);
      return res.json({ success: true, message: 'Ingreso registrado.', id });
    }

    if (tipo === 'egreso') {
      const activo = tieneServicioActivo(userId);
      if (!activo) return res.status(400).json({ error: 'No tenés ningún servicio activo para registrar egreso.' });
      completarRegistro(activo.id, latitud, longitud, foto, ts);
      return res.json({ success: true, message: 'Egreso registrado. Turno completo.' });
    }

    res.status(400).json({ error: 'Tipo inválido.' });
  } catch (err) {
    console.error('Error:', err);
    res.status(500).json({ error: 'Error interno.' });
  }
});

app.get('/api/mis-servicios', requiereAuth, (req, res) => {
  res.json({ locales: listarLocalesPorGuardia(req.session.userId) });
});

app.get('/api/servicio/:nombre/horarios', requiereAuth, (req, res) => {
  const local = listarLocales().find(l => l.nombre === req.params.nombre);
  if (!local) return res.json({ horarios: [] });
  const horarios = listarHorariosPublicosPorLocal(local.id);
  res.json({ horarios });
});

app.get('/api/mi-activo', requiereAuth, (req, res) => {
  const activo = tieneServicioActivo(req.session.userId);
  res.json({ activo });
});

app.get('/api/verificar-horario', requiereAuth, (req, res) => {
  const { servicio: sNombre, tipo: tp, horario_id } = req.query;
  if (!sNombre) return res.status(400).json({ error: 'Servicio requerido.' });
  const local = listarLocales().find(l => l.nombre === sNombre);
  if (!local) return res.json({ horario: null });
  const dia = new Date().getDay();
  const horarios = listarHorariosPorLocal(local.id);
  let match;
  if (horario_id) {
    match = horarios.find(h => h.id === parseInt(horario_id));
  } else {
    match = horarios.find(h => h.guardia_id === req.session.userId && dia >= h.dia_inicio && dia <= h.dia_fin);
  }
  if (!match) return res.json({ horario: null });
  const now = new Date();
  const ts = now.getFullYear() + '-' +
    String(now.getMonth()+1).padStart(2,'0') + '-' +
    String(now.getDate()).padStart(2,'0') + 'T' +
    String(now.getHours()).padStart(2,'0') + ':' +
    String(now.getMinutes()).padStart(2,'0') + ':' +
    String(now.getSeconds()).padStart(2,'0');
  let estado = calcEstadoDif(ts, match.horario_inicio, match.horario_fin, tp === 'ingreso');
  if (estado.diff === null) {
    const ref = tp === 'egreso' ? match.horario_fin : match.horario_inicio;
    if (ref) {
      const h = now.getHours(), m = now.getMinutes();
      const d = h * 60 + m - (ref.split(':').map(Number)[0] * 60 + ref.split(':').map(Number)[1]);
      if (!isNaN(d)) estado = { diff: d, label: null, estado: null };
    }
  }
  res.json({
    horario: {
      inicio: match.horario_inicio,
      fin: match.horario_fin,
      diff: estado.diff,
      label: estado.label,
      estado: estado.estado
    }
  });
});

app.get('/api/locales', (req, res) => { res.json({ locales: listarLocales() }); });
app.get('/api/guardias', (req, res) => { res.json({ guardias: listarGuardias() }); });

/* ===== ADMIN — USUARIOS ===== */
app.get('/api/admin/usuarios', requiereAdmin, (req, res) => { res.json({ usuarios: listarUsuarios() }); });

app.post('/api/admin/usuarios', requiereAdmin, async (req, res) => {
  try {
    const { username, password, nombre, dni } = req.body;
    if (!username || !password || !nombre || !dni) return res.status(400).json({ error: 'Todos los campos obligatorios.' });
    if (username.length < 3) return res.status(400).json({ error: 'Usuario: mínimo 3 caracteres.' });
    if (password.length < 4) return res.status(400).json({ error: 'Contraseña: mínimo 4 caracteres.' });
    if (buscarUsuario(username)) return res.status(409).json({ error: 'El usuario ya existe.' });
    const hp = await bcrypt.hash(password, 12);
    crearUsuario(username, hp, nombre, dni);
    res.json({ success: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno.' }); }
});

app.delete('/api/admin/usuarios/:id', requiereAdmin, (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (id === req.session.userId) return res.status(400).json({ error: 'No podés eliminarte a vos mismo.' });
    eliminarUsuario(id);
    res.json({ success: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno.' }); }
});

app.put('/api/admin/usuarios/:id', requiereAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const campos = {};
    if (req.body.nombre !== undefined) campos.nombre = req.body.nombre;
    if (req.body.dni !== undefined) campos.dni = req.body.dni;
    if (req.body.username !== undefined) campos.username = req.body.username;
    if (req.body.rol !== undefined) campos.rol = req.body.rol;
    if (req.body.password) campos.password = await bcrypt.hash(req.body.password, 12);
    if (!Object.keys(campos).length) return res.status(400).json({ error: 'Sin cambios.' });
    actualizarUsuario(id, campos);
    res.json({ success: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno.' }); }
});

app.put('/api/admin/usuarios/:id/bloqueos', requiereAdmin, (req, res) => {
  try { actualizarBloqueos(parseInt(req.params.id), req.body.bloqueos || {}); res.json({ success: true }); }
  catch (err) { console.error(err); res.status(500).json({ error: 'Error interno.' }); }
});

/* ===== ADMIN — ACTIVOS ===== */
app.get('/api/admin/activos', requiereAdmin, (req, res) => {
  res.json({ activos: listarActivos() });
});

app.post('/api/admin/activos/:id/terminar', requiereAdmin, (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const ts = argTime();
    completarRegistro(id, null, null, null, ts);
    res.json({ success: true, message: 'Servicio finalizado manualmente.' });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno.' }); }
});

/* ===== ADMIN — REGISTROS (turnos completos) ===== */

function calcEstadoDif(timestamp, horarioRefInicio, horarioRefFin, esIngreso) {
  if (!timestamp) return { estado: null, label: null, diff: null };
  var hora = new Date(timestamp.replace(' ', 'T'));
  var totalMin = hora.getHours() * 60 + hora.getMinutes();

  function etiqueta(diff) {
    var a = Math.abs(diff);
    if (esIngreso) {
      if (diff === 0) return { estado: 'ok', label: 'Lleg\u00f3 justo a horario' };
      if (diff < 0) return { estado: 'warn', label: 'Lleg\u00f3 antes (' + a + ' min antes)' };
      return { estado: 'err', label: 'Lleg\u00f3 tarde (' + a + ' min despu\u00e9s)' };
    } else {
      if (diff === 0) return { estado: 'ok', label: 'Justo a horario' };
      if (diff < 0) return { estado: 'warn', label: 'Se retir\u00f3 antes (' + a + ' min antes)' };
      return { estado: 'err', label: 'Se retir\u00f3 tarde (' + a + ' min despu\u00e9s)' };
    }
  }

  if (!horarioRefInicio || !horarioRefFin) {
    var refUnico = esIngreso ? (horarioRefInicio || horarioRefFin) : (horarioRefFin || horarioRefInicio);
    if (!refUnico) return { estado: null, label: null, diff: null };
    var partes = refUnico.split(':').map(Number);
    var diff = totalMin - (partes[0] * 60 + partes[1]);
    var e = etiqueta(diff);
    return { diff: diff, estado: e.estado, label: e.label };
  }

  var hI = parseInt(horarioRefInicio.split(':')[0]), mI = parseInt(horarioRefInicio.split(':')[1]);
  var hF = parseInt(horarioRefFin.split(':')[0]), mF = parseInt(horarioRefFin.split(':')[1]);
  var minInicio = hI * 60 + mI;
  var minFin = hF * 60 + mF;
  var diff;

  if (minInicio > minFin) {
    var ref = esIngreso ? minInicio : minFin;
    diff = totalMin - ref;
    if (diff > 720) diff -= 1440;
    if (diff < -720) diff += 1440;
  } else if (totalMin >= minInicio && totalMin <= minFin) {
    diff = esIngreso ? totalMin - minInicio : totalMin - minFin;
  } else {
    var distI = Math.abs(totalMin - minInicio);
    var distF = Math.abs(totalMin - minFin);
    diff = distI <= distF ? totalMin - minInicio : totalMin - minFin;
  }

  var e = etiqueta(diff);
  return { diff: diff, estado: e.estado, label: e.label };
}

app.get('/api/admin/registros', requiereAdmin, (req, res) => {
  const registros = listarRegistros().map(r => {
    const local = listarLocales().find(l => l.nombre === r.servicio);
    let match = null;
    if (local && r.horario_id) {
      const horarios = listarHorariosPorLocal(local.id);
      match = horarios.find(h => h.id === r.horario_id);
    }
    const ingreso = calcEstadoDif(r.timestamp, match ? match.horario_inicio : null, match ? match.horario_fin : null, true);
    const egreso = calcEstadoDif(r.egreso_timestamp, match ? match.horario_inicio : null, match ? match.horario_fin : null, false);
    return {
      id: r.id, nombre: r.nombre, servicio: r.servicio,
      timestamp: r.timestamp, egreso_timestamp: r.egreso_timestamp,
      completo: !!r.egreso_timestamp,
      ingreso_estado: ingreso.estado, ingreso_label: ingreso.label,
      egreso_estado: egreso.estado, egreso_label: egreso.label
    };
  });
  res.json({ registros });
});

app.get('/api/admin/registros/:id', requiereAdmin, (req, res) => {
  const reg = buscarRegistroPorId(parseInt(req.params.id));
  if (!reg) return res.status(404).json({ error: 'No encontrado.' });

  const local = listarLocales().find(l => l.nombre === reg.servicio);
  let match = null;
  if (local && reg.horario_id) {
    const horarios = listarHorariosPorLocal(local.id);
    match = horarios.find(h => h.id === reg.horario_id);
  }

  const ingreso = calcEstadoDif(reg.timestamp, match ? match.horario_inicio : null, match ? match.horario_fin : null, true);
  const egreso = calcEstadoDif(reg.egreso_timestamp, match ? match.horario_inicio : null, match ? match.horario_fin : null, false);

  res.json({
    registro: {
      ...reg,
      ingreso_estado: ingreso.estado,
      ingreso_label: ingreso.label,
      ingreso_diff: ingreso.diff,
      ingreso_horario_ref: match ? match.horario_inicio : null,
      egreso_estado: egreso.estado,
      egreso_label: egreso.label,
      egreso_diff: egreso.diff,
      egreso_horario_ref: match ? match.horario_fin : null
    }
  });
});

app.delete('/api/admin/registros/:id', requiereAdmin, (req, res) => {
  eliminarRegistro(parseInt(req.params.id));
  res.json({ success: true });
});

app.post('/api/admin/registros/batch-delete', requiereAdmin, (req, res) => {
  const ids = req.body.ids;
  if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ error: 'IDs requeridos.' });
  eliminarRegistros(ids);
  res.json({ success: true });
});

app.delete('/api/admin/registros', requiereAdmin, (req, res) => {
  eliminarTodosLosRegistros();
  res.json({ success: true, message: 'Todos los registros eliminados.' });
});

/* ===== ADMIN — SERVICIOS (locales) ===== */
app.get('/api/admin/locales', requiereAdmin, (req, res) => {
  const locales = listarLocales();
  const result = locales.map(l => ({ ...l, horarios: listarHorariosPorLocal(l.id) }));
  res.json({ locales: result });
});

app.post('/api/admin/locales', requiereAdmin, (req, res) => {
  try {
    const { nombre, latitud, longitud, foto_obligatoria } = req.body;
    if (!nombre) return res.status(400).json({ error: 'El nombre es obligatorio.' });
    if (latitud === undefined || longitud === undefined) return res.status(400).json({ error: 'La ubicación del servicio es obligatoria.' });
    crearLocal(nombre, latitud, longitud, foto_obligatoria);
    res.json({ success: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno.' }); }
});

app.put('/api/admin/locales/:id', requiereAdmin, (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const campos = {};
    if (req.body.nombre !== undefined) campos.nombre = req.body.nombre;
    if (req.body.latitud !== undefined) campos.latitud = req.body.latitud;
    if (req.body.longitud !== undefined) campos.longitud = req.body.longitud;
    if (req.body.foto_obligatoria !== undefined) campos.foto_obligatoria = req.body.foto_obligatoria ? 1 : 0;
    actualizarLocal(id, campos);
    res.json({ success: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno.' }); }
});

app.delete('/api/admin/locales/:id', requiereAdmin, (req, res) => {
  try { eliminarLocal(parseInt(req.params.id)); res.json({ success: true }); }
  catch (err) { console.error(err); res.status(500).json({ error: 'Error interno.' }); }
});

/* ===== ADMIN — HORARIOS ===== */
app.get('/api/admin/locales/:id/horarios', requiereAdmin, (req, res) => {
  res.json({ horarios: listarHorariosPorLocal(parseInt(req.params.id)) });
});

app.post('/api/admin/locales/:id/horarios', requiereAdmin, (req, res) => {
  try {
    const localId = parseInt(req.params.id);
    const { guardia_id, horario_inicio, horario_fin, dia_inicio, dia_fin } = req.body;
    crearHorario(localId, guardia_id || null, horario_inicio || null, horario_fin || null, dia_inicio ?? 0, dia_fin ?? 6);
    res.json({ success: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno.' }); }
});

app.post('/api/admin/locales/:id/horarios/batch', requiereAdmin, (req, res) => {
  try {
    const localId = parseInt(req.params.id);
    const grupos = req.body.grupos;
    if (!Array.isArray(grupos)) return res.status(400).json({ error: 'grupos requerido.' });

    eliminarHorariosPorLocal(localId);

    grupos.forEach(function (g) {
      if (!g.guardia_ids || !g.guardia_ids.length) return;
      g.guardia_ids.forEach(function (gid) {
        crearHorario(localId, gid, g.horario_inicio || null, g.horario_fin || null, g.dias || '0,1,2,3,4,5,6');
      });
    });
    res.json({ success: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno.' }); }
});

app.put('/api/admin/horarios/:id', requiereAdmin, (req, res) => {
  try {
    const campos = {};
    if (req.body.guardia_id !== undefined) campos.guardia_id = req.body.guardia_id || null;
    if (req.body.horario_inicio !== undefined) campos.horario_inicio = req.body.horario_inicio || null;
    if (req.body.horario_fin !== undefined) campos.horario_fin = req.body.horario_fin || null;
    if (req.body.dia_inicio !== undefined) campos.dia_inicio = req.body.dia_inicio;
    if (req.body.dia_fin !== undefined) campos.dia_fin = req.body.dia_fin;
    actualizarHorario(parseInt(req.params.id), campos);
    res.json({ success: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno.' }); }
});

app.delete('/api/admin/horarios/:id', requiereAdmin, (req, res) => {
  try { eliminarHorario(parseInt(req.params.id)); res.json({ success: true }); }
  catch (err) { console.error(err); res.status(500).json({ error: 'Error interno.' }); }
});

/* ---- Fallback ---- */
app.get('*', (req, res) => { res.sendFile(path.join(__dirname, 'public', 'index.html')); });

/* ---- Start ---- */
async function start() {
  await initDB();
  seedAdmin(await bcrypt.hash('@West0891', 12));
  if (listarLocales().length === 0) {
    var defaultLoc = [-32.8897, -68.8440];
    ['YES Gutierrez','YES Garibaldi','YES R. Peña','YES Brasil','YES Alameda','YES Rivadavia','YES Zeballos','YES Catamarca'].forEach(n => crearLocal(n, defaultLoc[0], defaultLoc[1]));
    console.log('Locales iniciales creados con ubicación por defecto. Editá cada servicio para ajustar su ubicación real.');
  }
  if (!buscarUsuario('prueba')) {
    crearUsuario('prueba', await bcrypt.hash('prueba', 12), 'Guardia de Prueba', '00.000.001');
    console.log('Usuario de prueba creado (prueba / prueba).');
  }
  app.listen(PORT, '0.0.0.0', () => console.log('Servidor en http://localhost:' + PORT));
}
start();
