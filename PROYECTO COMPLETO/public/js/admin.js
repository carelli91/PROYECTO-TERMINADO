(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var toast = $('toast');
  var toastTimer = null;
  var _svLat = null, _svLng = null, _svMap = null, _svMarker = null;

  function showToast(msg, type) {
    toast.textContent = msg;
    toast.className = 'toast';
    if (type) toast.classList.add('toast--' + type);
    toast.classList.add('toast--visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.classList.remove('toast--visible'); }, 4000);
  }

  /* ---- Auth ---- */
  async function checkAuth() {
    try {
      var res = await fetch('/api/me');
      if (!res.ok) { window.location.href = '/login.html'; return; }
      var data = await res.json();
      if (data.user.rol !== 'admin') { window.location.href = '/login.html'; return; }
    } catch (e) { window.location.href = '/login.html'; }
  }

  async function logout() {
    try { await fetch('/api/logout', { method: 'POST' }); } catch (e) {}
    window.location.href = '/login.html';
  }

  /* ---- Tabs ---- */
  function initTabs() {
    document.querySelectorAll('.admin-tab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        document.querySelectorAll('.admin-tab').forEach(function (t) { t.classList.remove('admin-tab--active'); });
        document.querySelectorAll('.admin-section').forEach(function (s) { s.classList.remove('admin-section--visible'); });
        tab.classList.add('admin-tab--active');
        var section = $('section-' + tab.dataset.tab);
        if (section) section.classList.add('admin-section--visible');
        if (tab.dataset.tab === 'usuarios') { $('searchUsuarios').value = ''; cargarUsuarios(); }
        if (tab.dataset.tab === 'registros') { $('searchRegistros').value = ''; cargarActivos(); cargarRegistrosResumen(); }
        if (tab.dataset.tab === 'servicios') { $('searchServicios').value = ''; cargarServicios(); }
      });
    });
  }

  /* ---- Modal ---- */
  var overlay = $('modalOverlay');
  var modalContent = $('modalContent');

  function openModal(html) { modalContent.innerHTML = html; overlay.classList.add('modal-overlay--visible'); }
  function closeModal() { overlay.classList.remove('modal-overlay--visible'); }
  overlay.addEventListener('click', function (e) { if (e.target === overlay) closeModal(); });
  window.ADMIN = {};
  ADMIN.cerrarModal = closeModal;

  /* ==================================
     USUARIOS
     ================================== */

  $('btnAddUser').addEventListener('click', function () {
    openModal(
      '<button class="modal-close" onclick="ADMIN.cerrarModal()">&times;</button>' +
      '<h2>Crear Usuario</h2>' +
      '<p style="color:#888;font-size:0.85rem;margin-bottom:1rem;">El usuario y la contraseña se generan automáticamente.</p>' +
      '<div class="form-group"><label>Nombre completo</label><input type="text" id="newNombre" class="input" placeholder="Ej: Juan Pérez"></div>' +
      '<div class="form-group"><label>DNI</label><input type="text" id="newDni" class="input" placeholder="Ej: 40.123.456"></div>' +
      '<div class="form-group"><label>Usuario generado</label><input type="text" id="newUsernamePreview" class="input" readonly disabled style="color:#888;"></div>' +
      '<div class="form-group"><label>Contraseña generada</label><input type="text" id="newPasswordPreview" class="input" readonly disabled style="color:#888;"></div>' +
      '<button class="btn btn--full" onclick="ADMIN.crearUsuario()">Crear</button>'
    );
    $('newNombre').addEventListener('input', previewCredenciales);
    $('newDni').addEventListener('input', previewCredenciales);
  });

  function previewCredenciales() {
    var nom = $('newNombre').value.trim();
    var dni = $('newDni').value.trim();
    var gen = generarCredenciales(nom, dni);
    $('newUsernamePreview').value = gen.username;
    $('newPasswordPreview').value = gen.password;
  }

  function generarCredenciales(nombre, dni) {
    var parts = nombre.trim().split(/\s+/);
    var firstName = parts[0];
    var lastName = parts[parts.length - 1];
    function clean(s) {
      return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]/g, '');
    }
    var f = clean(firstName).toLowerCase();
    var l = clean(lastName).toLowerCase();
    var username = f.charAt(0) + '.' + l;
    var limpio = dni.replace(/[^0-9]/g, '');
    var password = l + 'west' + limpio.slice(-3);
    return { username, password };
  }

  ADMIN.crearUsuario = async function () {
    var nombre = $('newNombre').value.trim();
    var dni = $('newDni').value.trim();
    if (!nombre || !dni) { showToast('Nombre y DNI obligatorios.', 'error'); return; }
    var creds = generarCredenciales(nombre, dni);
    try {
      var res = await fetch('/api/admin/usuarios', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: creds.username, password: creds.password, nombre, dni })
      });
      var data = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          creds.username = creds.username + Math.floor(Math.random() * 100);
          res = await fetch('/api/admin/usuarios', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: creds.username, password: creds.password, nombre, dni })
          });
          data = await res.json();
        }
        if (!res.ok) { showToast(data.error || 'Error', 'error'); return; }
      }
      showToast('Creado: ' + creds.username + ' / ' + creds.password, 'success');
      closeModal(); cargarUsuarios();
    } catch (e) { showToast('Error de conexión.', 'error'); }
  };

  var _usuariosData = [];

  async function cargarUsuarios() {
    var div = $('usuariosTable');
    try {
      var res = await fetch('/api/admin/usuarios');
      var data = await res.json();
      _usuariosData = data.usuarios || [];
      if (!Array.isArray(_usuariosData)) {
        console.warn('cargarUsuarios: data.usuarios no es array', data);
        _usuariosData = [];
      }
      renderUsuarios();
    } catch (e) { div.innerHTML = '<div class="empty-state">Error al cargar.</div>'; }
  }

  function renderUsuarios() {
    var div = $('usuariosTable');
    var filtro = ($('searchUsuarios').value || '').toLowerCase().trim();
    var filtered = _usuariosData;
    if (filtro) filtered = _usuariosData.filter(function (u) {
      return (u.nombre + ' ' + u.dni + ' ' + u.username).toLowerCase().indexOf(filtro) !== -1;
    });
    if (!filtered.length) { div.innerHTML = '<div class="empty-state">' + (filtro ? 'Sin resultados.' : 'No hay usuarios.') + '</div>'; return; }
    var html = '<div class="table-wrapper"><table class="admin-table"><thead><tr><th>Nombre</th><th>DNI</th><th>Usuario</th><th>Rol</th><th>Acciones</th></tr></thead><tbody>';
    filtered.forEach(function (u) {
      var isAdmin = u.rol === 'admin';
      html += '<tr><td>' + esc(u.nombre) + '</td><td>' + esc(u.dni) + '</td><td>' + esc(u.username) + '</td><td>' + esc(u.rol) + '</td>';
      html += '<td class="actions">';
      html += '<button class="btn-icon" onclick="ADMIN.editarUsuario(' + u.id + ')">Editar</button>';
      if (!isAdmin) html += '<button class="btn-icon btn-icon--red" onclick="ADMIN.eliminarUsuario(' + u.id + ')">Eliminar</button>';
      html += '</td></tr>';
    });
    html += '</tbody></table></div>';
    div.innerHTML = html;
  }

  ADMIN.editarUsuario = async function (id) {
    try {
      var res = await fetch('/api/admin/usuarios');
      var data = await res.json();
      var u = data.usuarios.find(function (x) { return x.id === id; });
      if (!u) return;
      var pwd = generarCredenciales(u.nombre, u.dni).password;
      openModal(
        '<button class="modal-close" onclick="ADMIN.cerrarModal()">&times;</button>' +
        '<h2>Editar Usuario</h2>' +
        '<div class="form-group"><label>Nombre</label><input type="text" id="editNombre" value="' + escAttr(u.nombre) + '" class="input"></div>' +
        '<div class="form-group"><label>DNI</label><input type="text" id="editDni" value="' + escAttr(u.dni) + '" class="input"></div>' +
        '<div class="form-group"><label>Usuario</label><input type="text" id="editUsername" value="' + escAttr(u.username) + '" class="input"></div>' +
        '<div class="form-group"><label>Rol</label><select id="editRol" class="input"><option value="guardia"' + (u.rol==='guardia'?' selected':'') + '>Guardia</option><option value="admin"' + (u.rol==='admin'?' selected':'') + '>Admin</option></select></div>' +
        '<div class="form-group"><label>Contraseña</label><input type="text" id="editPassword" class="input" value="' + escAttr(pwd) + '"></div>' +
        '<button class="btn btn--full" onclick="ADMIN.guardarUsuario(' + id + ')">Guardar</button>'
      );
    } catch (e) { showToast('Error.', 'error'); }
  };

  ADMIN.guardarUsuario = async function (id) {
    var body = { nombre: $('editNombre').value.trim(), dni: $('editDni').value.trim(), username: $('editUsername').value.trim(), rol: $('editRol').value };
    body.password = $('editPassword').value;
    try {
      var res = await fetch('/api/admin/usuarios/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      var data = await res.json();
      if (!res.ok) { showToast(data.error || 'Error', 'error'); return; }
      showToast('Actualizado.', 'success'); closeModal(); cargarUsuarios();
    } catch (e) { showToast('Error de conexión.', 'error'); }
  };

  ADMIN.eliminarUsuario = async function (id) {
    if (!confirm('¿Eliminar este usuario definitivamente?')) return;
    try {
      var res = await fetch('/api/admin/usuarios/' + id, { method: 'DELETE' });
      if (!res.ok) { showToast('Error al eliminar.', 'error'); return; }
      showToast('Usuario eliminado.', 'success'); cargarUsuarios();
    } catch (e) { showToast('Error de conexión.', 'error'); }
  };

  ADMIN.bloquearUsuario = async function (id) {
    try {
      var res = await fetch('/api/admin/usuarios');
      var data = await res.json();
      var u = data.usuarios.find(function (x) { return x.id === id; });
      if (!u) return;
      var bloqueos = JSON.parse(u.bloqueos || '{}');
      openModal(
        '<button class="modal-close" onclick="ADMIN.cerrarModal()">&times;</button>' +
        '<h2>Bloqueo — ' + esc(u.nombre) + '</h2>' +
        '<p style="color:#999;font-size:0.85rem;margin-bottom:1rem;">Campos que el guardia no puede modificar.</p>' +
        '<div class="form-group"><label class="block-toggle"><input type="checkbox" id="blkNombre"' + (bloqueos.nombre?' checked':'') + '> Bloquear Nombre</label></div>' +
        '<div class="form-group"><label class="block-toggle"><input type="checkbox" id="blkDni"' + (bloqueos.dni?' checked':'') + '> Bloquear DNI</label></div>' +
        '<button class="btn btn--full" onclick="ADMIN.guardarBloqueos(' + id + ')">Guardar</button>'
      );
    } catch (e) { showToast('Error.', 'error'); }
  };

  ADMIN.guardarBloqueos = async function (id) {
    var bloqueos = { nombre: !!($('blkNombre') && $('blkNombre').checked), dni: !!($('blkDni') && $('blkDni').checked) };
    try {
      var res = await fetch('/api/admin/usuarios/' + id + '/bloqueos', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bloqueos }) });
      if (!res.ok) { showToast('Error', 'error'); return; }
      showToast('Bloqueos actualizados.', 'success'); closeModal(); cargarUsuarios();
    } catch (e) { showToast('Error de conexión.', 'error'); }
  };

  /* ==================================
     REGISTROS — Activos + Historial
     ================================== */

  var _activosData = [];
  var _registrosData = [];

  async function cargarActivos() {
    var div = $('activosTable');
    try {
      var res = await fetch('/api/admin/activos');
      var data = await res.json();
      _activosData = data.activos || [];
      renderActivos();
    } catch (e) { div.innerHTML = '<div class="empty-state">Error al cargar.</div>'; }
  }

  function renderActivos() {
    var div = $('activosTable');
    var filtro = ($('searchActivos').value || '').toLowerCase().trim();
    var filtered = _activosData;
    if (filtro) filtered = _activosData.filter(function (a) {
      return (a.nombre + ' ' + a.servicio + ' ' + a.username).toLowerCase().indexOf(filtro) !== -1;
    });
    if (!filtered.length) { div.innerHTML = '<div class="empty-state">' + (filtro ? 'Sin resultados.' : 'No hay servicios activos.') + '</div>'; return; }
    var html = '';
    filtered.forEach(function (a) {
      var ts = a.timestamp ? new Date(a.timestamp.replace(' ', 'T') + '-03:00') : new Date();
      var hora = ts.toLocaleString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
      var fecha = ts.toLocaleDateString('es-AR');
      html += '<div class="active-card">' +
        '<div><div class="guardia-nombre">' + esc(a.nombre) + '</div><div class="servicio-nombre">' + esc(a.servicio) + '</div></div>' +
        '<div style="text-align:right;"><div class="timestamp">Ingreso: ' + fecha + ' ' + hora + '</div></div>' +
        '</div>';
    });
    div.innerHTML = html;
  }

  async function cargarRegistrosResumen() {
    var div = $('registrosTable');
    try {
      var res = await fetch('/api/admin/registros');
      var data = await res.json();
      _registrosData = data.registros || [];
      renderRegistros();
    } catch (e) { div.innerHTML = '<div class="empty-state">Error al cargar.</div>'; }
  }

  function renderRegistros() {
    var div = $('registrosTable');
    var filtro = ($('searchRegistros').value || '').toLowerCase().trim();
    var filtered = _registrosData;
    if (filtro) filtered = _registrosData.filter(function (r) {
      return (r.nombre + ' ' + r.servicio).toLowerCase().indexOf(filtro) !== -1;
    });
    if (!filtered.length) { div.innerHTML = '<div class="empty-state">' + (filtro ? 'Sin resultados.' : 'No hay registros.') + '</div>'; return; }

    var grupos = {};
    filtered.forEach(function (r) {
      var fecha = r.timestamp ? r.timestamp.substring(0, 10) : 'sin-fecha';
      if (!grupos[fecha]) grupos[fecha] = [];
      grupos[fecha].push(r);
    });

    var fechas = Object.keys(grupos).sort().reverse();
    var html = '';
    fechas.forEach(function (f) {
      var label = f === 'sin-fecha' ? 'Sin fecha' : f.split('-').reverse().join('/');
      html += '<div class="date-separator">' + label + '</div>';
      html += '<div class="table-wrapper"><table class="admin-table"><thead><tr><th>Guardia</th><th>Servicio</th><th>Estado</th><th>Ingreso</th><th></th></tr></thead><tbody>';
      grupos[f].forEach(function (r) {
        var ts = r.timestamp ? new Date(r.timestamp.replace(' ', 'T') + '-03:00') : new Date();
        var hora = ts.toLocaleString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
        var estadoLabel = r.completo ? 'Completo' : 'En curso';
        var estadoCls = r.completo ? '' : 'estado-badge--warn';
        html += '<tr onclick="ADMIN.verRegistro(' + r.id + ')" style="cursor:pointer;">';
        html += '<td>' + esc(r.nombre) + '</td><td>' + esc(r.servicio) + '</td>';
        html += '<td><span class="estado-badge ' + estadoCls + '">' + estadoLabel + '</span></td>';
        html += '<td>' + hora + '</td>';
        html += '<td><button class="btn-icon">Ver</button></td></tr>';
      });
      html += '</tbody></table></div>';
    });

    div.innerHTML = html;
  }

  ADMIN.verRegistro = async function (id) {
    try {
      var res = await fetch('/api/admin/registros/' + id);
      var data = await res.json();
      if (!data.registro) { showToast('No encontrado.', 'error'); return; }
      var r = data.registro;

      function fmtTime(ts) {
        if (!ts) return null;
        var d = new Date(ts.replace(' ', 'T') + '-03:00');
        return { fecha: d.toLocaleDateString('es-AR'), hora: d.toLocaleString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false }) };
      }

      function estadoBadge(cls, label) {
        if (!cls) return '<span class="estado-badge" style="color:#666;">—</span>';
        return '<span class="estado-badge estado-badge--' + cls + '">' + esc(label || '') + '</span>';
      }
      function diffDisplay(diff) {
        if (diff === null || diff === undefined) return '<span style="color:#666;">—</span>';
        var abs = Math.abs(diff);
        var txt = diff < 0 ? abs + ' min temprano' : abs + ' min tarde';
        var cls = diff < 0 ? '#ff9800' : '#ef5350';
        return '<span style="color:' + cls + ';font-weight:500;">' + txt + '</span>';
      }

      var ing = fmtTime(r.timestamp);
      var egr = fmtTime(r.egreso_timestamp);
      var completo = !!r.egreso_timestamp;

      var html = '<button class="modal-close" onclick="ADMIN.cerrarModal()">&times;</button>';
      html += '<h2>Detalle del Turno</h2>';

      html += '<div class="detail-grid">';
      html += '<div class="field"><label>Guardia</label><div class="value">' + esc(r.nombre) + '</div></div>';
      html += '<div class="field"><label>DNI</label><div class="value">' + esc(r.dni) + '</div></div>';

      html += '<div class="field"><label>Servicio</label><div class="value">' + esc(r.servicio) + '</div></div>';
      html += '<div class="field"><label>Estado</label><div class="value">' + (completo ? 'Completo' : 'En curso') + '</div></div>';
      html += '</div>';

      html += '<hr style="border:none;border-top:1px solid #333;margin:1.25rem 0;">';

      html += '<div class="detail-grid">';
      html += '<div class="field"><label>Ingreso</label><div class="value">' + (ing ? ing.fecha + ' ' + ing.hora : '—') + '</div></div>';
      html += '<div class="field"><label>Egreso</label><div class="value">' + (egr ? egr.fecha + ' ' + egr.hora : '—') + '</div></div>';
      if (r.ingreso_horario_ref) html += '<div class="field"><label>Ref. ingreso</label><div class="value">' + esc(r.ingreso_horario_ref) + '</div></div>';
      if (r.egreso_horario_ref) html += '<div class="field"><label>Ref. egreso</label><div class="value">' + esc(r.egreso_horario_ref) + '</div></div>';

      html += '<div class="field"><label>Estado ingreso</label><div class="value">' + estadoBadge(r.ingreso_estado, r.ingreso_label) + '</div></div>';
      html += '<div class="field"><label>Diferencia ingreso</label><div class="value">' + diffDisplay(r.ingreso_diff) + '</div></div>';
      html += '<div class="field"><label>Estado egreso</label><div class="value">' + (completo ? estadoBadge(r.egreso_estado, r.egreso_label) : '<span class="estado-badge" style="color:#666;">Pendiente</span>') + '</div></div>';
      html += (completo ? '<div class="field"><label>Diferencia egreso</label><div class="value">' + diffDisplay(r.egreso_diff) + '</div></div>' : '');
      html += '</div>';

      var hasIngFoto = r.foto;
      var hasEgrFoto = r.egreso_foto;

      if (hasIngFoto || hasEgrFoto) {
        html += '<hr style="border:none;border-top:1px solid #333;margin:1.25rem 0;">';
        html += '<div class="detail-grid">';

        if (hasIngFoto) {
          html += '<div class="field full"><label>Foto ingreso</label><br><img src="' + r.foto + '" class="detail-photo" alt="Foto ingreso"></div>';
        }
        if (hasEgrFoto) {
          html += '<div class="field full"><label>Foto egreso</label><br><img src="' + r.egreso_foto + '" class="detail-photo" alt="Foto egreso"></div>';
        }

        html += '</div>';
      }

      openModal(html);
    } catch (e) { showToast('Error.', 'error'); }
  };

  /* ==================================
     SERVICIOS (antes Locales)
     ================================== */

  $('btnAddServicio').addEventListener('click', function () {
    openModal(
      '<button class="modal-close" onclick="ADMIN.cerrarModal()">&times;</button>' +
      '<h2>Nuevo Servicio</h2>' +
      '<div class="form-group"><label>Nombre</label><input type="text" id="svNombre" class="input" placeholder="Ej: YES Gutierrez"></div>' +
      '<div class="form-group"><label>Ubicación del servicio</label>' +
      '<input type="text" id="svSearch" class="input" placeholder="Buscar dirección…" style="margin-bottom:0.5rem;">' +
      '<div id="svMap" style="height:260px;border-radius:8px;border:1px solid #333;"></div>' +
      '<p id="svCoords" style="color:#888;font-size:0.75rem;margin-top:0.3rem;">Hacé clic en el mapa o buscá una dirección para marcar la ubicación</p></div>' +
      '<button class="btn btn--full" onclick="ADMIN.crearServicio()">Crear</button>'
    );
    setTimeout(function () { initMapPicker('svMap', 'svSearch', 'svCoords'); }, 400);
  });

  ADMIN.crearServicio = async function () {
    var nombre = $('svNombre').value.trim();
    if (!nombre) { showToast('El nombre es obligatorio.', 'error'); return; }
    if (!_svLat || !_svLng) { showToast('Marcá la ubicación del servicio en el mapa.', 'error'); return; }
    try {
      var res = await fetch('/api/admin/locales', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre, latitud: _svLat, longitud: _svLng }) });
      if (!res.ok) { showToast('Error.', 'error'); return; }
      showToast('Servicio creado.', 'success'); closeModal(); cargarServicios();
    } catch (e) { showToast('Error de conexión.', 'error'); }
  };

  var _serviciosData = [];

  async function cargarServicios() {
    var div = $('serviciosTable');
    try {
      var res = await fetch('/api/admin/locales');
      var data = await res.json();
      _serviciosData = data.locales || [];
      renderServicios();
    } catch (e) { div.innerHTML = '<div class="empty-state">Error al cargar.</div>'; }
  }

  function renderServicios() {
    var div = $('serviciosTable');
    var filtro = ($('searchServicios').value || '').toLowerCase().trim();
    var filtered = _serviciosData;
    if (filtro) filtered = _serviciosData.filter(function (l) {
      return l.nombre.toLowerCase().indexOf(filtro) !== -1 ||
        (l.horarios || []).some(function (h) { return (h.guardia_nombre || '').toLowerCase().indexOf(filtro) !== -1; });
    });
    if (!filtered.length) { div.innerHTML = '<div class="empty-state">' + (filtro ? 'Sin resultados.' : 'No hay servicios. Agregá uno.') + '</div>'; return; }

    var html = '<div class="table-wrapper"><table class="admin-table"><thead><tr><th>Nombre</th><th>Horarios</th><th>Acciones</th></tr></thead><tbody>';
    filtered.forEach(function (l) {
      var horarios = l.horarios || [];
      var hHtml = horarios.length ? '' : '<span style="color:#555;">—</span>';
      horarios.forEach(function (h) {
        var dias = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
        var gName = h.guardia_nombre || 'Sin asignar';
        hHtml += '<div class="horario-item"><div style="font-size:0.8rem;color:#ccc;">' + esc(gName) + '</div>';
        var diaNombres = []; for (var di2 = h.dia_inicio; di2 <= h.dia_fin; di2++) diaNombres.push(dias[di2]);
        hHtml += '<div style="font-size:0.75rem;color:#888;">' + (h.horario_inicio||'??') + ' — ' + (h.horario_fin||'??') + ' | ' + diaNombres.join(', ') + '</div></div>';
      });

      html += '<tr><td><strong>' + esc(l.nombre) + '</strong></td><td>' + hHtml + '</td>';
      html += '<td class="actions"><button class="btn-icon" onclick="ADMIN.editarServicio(' + l.id + ')">Editar</button><button class="btn-icon btn-icon--red" onclick="ADMIN.eliminarServicio(' + l.id + ')">Eliminar</button></td></tr>';
    });
    html += '</tbody></table></div>';
    div.innerHTML = html;
  }

  ADMIN.editarServicio = async function (id) {
    try {
      var [resLoc, resGuard] = await Promise.all([
        fetch('/api/admin/locales'),
        fetch('/api/guardias')
      ]);
      var dataLoc = await resLoc.json();
      var dataGuard = await resGuard.json();
      var l = dataLoc.locales.find(function (x) { return x.id === id; });
      if (!l) return;
      var guardias = dataGuard.guardias || [];
      var horarios = l.horarios || [];

      var horariosHtml = '';
      horarios.forEach(function (h, i) {
        horariosHtml += renderHorarioForm(h, i, guardias);
      });

      var diasOpts = '';
      for (var di = 0; di <= 6; di++) {
        diasOpts += '<option value="' + di + '">' + ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'][di] + '</option>';
      }

      openModal(
        '<button class="modal-close" onclick="ADMIN.cerrarModal()">&times;</button>' +
        '<h2>Editar Servicio — ' + esc(l.nombre) + '</h2>' +
        '<div class="form-group"><label>Nombre</label><input type="text" id="svEditNombre" value="' + escAttr(l.nombre) + '" class="input"></div>' +
        '<div class="form-group"><label>Ubicación del servicio</label>' +
        '<input type="text" id="svEditSearch" class="input" placeholder="Buscar dirección…" style="margin-bottom:0.5rem;">' +
        '<div id="svEditMap" style="height:220px;border-radius:8px;border:1px solid #333;"></div>' +
        '<p id="svEditCoords" style="color:#888;font-size:0.75rem;margin-top:0.3rem;">Arrastrá el marcador o buscá una dirección para cambiar la ubicación</p></div>' +
        '<hr style="border:none;border-top:1px solid #333;margin:1rem 0;">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.75rem;"><span style="font-weight:500;color:#ccc;font-size:0.85rem;">Horarios por guardia</span><button class="btn btn--sm" onclick="ADMIN.addHorarioForm(' + id + ')">+ Agregar horario</button></div>' +
        '<div id="horariosContainer">' + horariosHtml + '</div>' +
        '<div id="nuevoHorario"></div>' +
        '<button class="btn btn--full" onclick="ADMIN.guardarServicio(' + id + ')">Guardar Cambios</button>'
      );
      setTimeout(function () { initMapPicker('svEditMap', 'svEditSearch', 'svEditCoords', l.latitud, l.longitud); }, 350);
    } catch (e) { showToast('Error.', 'error'); }
  };

  function renderHorarioForm(h, idx, guardias) {
    var dias = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
    var gu = '';
    guardias.forEach(function (g) {
      gu += '<option value="' + g.id + '"' + (h.guardia_id === g.id ? ' selected' : '') + '>' + esc(g.nombre) + ' (' + esc(g.dni) + ')</option>';
    });
    return '<div class="horario-item" data-idx="' + idx + '">' +
      '<div class="form-group" style="margin-bottom:0.5rem;"><label>Guardia</label><select class="input horario-guardia">' + gu + '</select></div>' +
      '<div class="form-row" style="margin-bottom:0.5rem;"><div class="form-group"><label>Desde</label><input type="time" class="input horario-inicio" value="' + (h.horario_inicio || '') + '"></div>' +
      '<div class="form-group"><label>Hasta</label><input type="time" class="input horario-fin" value="' + (h.horario_fin || '') + '"></div></div>' +
      '<div class="form-group"><label>Días</label><div class="dia-select">' +
      '<label><input type="checkbox" class="horario-dia-i" value="0"' + (h.dia_inicio <= 0 ? ' checked' : '') + '> Dom</label>' +
      dias.slice(1).map(function (d, i) {
        var realIdx = i + 1;
        var checked = h.dia_inicio !== undefined && h.dia_fin !== undefined ?
          (realIdx >= h.dia_inicio && realIdx <= h.dia_fin) : false;
        return '<label><input type="checkbox" class="horario-dia" value="' + realIdx + '"' + (checked ? ' checked' : '') + '> ' + d + '</label>';
      }).join('') +
      '</div></div>' +
      '<button class="btn btn--sm btn--outline" style="margin-top:0.25rem;" onclick="ADMIN.eliminarHorario(' + h.id + ')">Eliminar este horario</button></div>';
  }

  ADMIN.addHorarioForm = function (servicioId) {
    var container = $('nuevoHorario');
    var idx = Date.now();
    var guardias = [];
    fetch('/api/guardias').then(function (r) { return r.json(); }).then(function (d) {
      guardias = d.guardias || [];
      var opts = '<option value="">Sin asignar</option>';
      guardias.forEach(function (g) { opts += '<option value="' + g.id + '">' + esc(g.nombre) + '</option>'; });
      container.innerHTML = '<div class="horario-item" style="border:1px solid #8B0000;">' +
        '<div style="color:#8B0000;font-size:0.75rem;margin-bottom:0.5rem;">NUEVO HORARIO</div>' +
        '<div class="form-group" style="margin-bottom:0.5rem;"><label>Guardia</label><select class="input nuevo-guardia">' + opts + '</select></div>' +
        '<div class="form-row" style="margin-bottom:0.5rem;"><div class="form-group"><label>Desde</label><input type="time" class="input nuevo-inicio"></div>' +
        '<div class="form-group"><label>Hasta</label><input type="time" class="input nuevo-fin"></div></div>' +
        '<div class="form-group"><label>Días</label><div class="dia-select">' +
        ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'].map(function (d, i) { return '<label><input type="checkbox" class="nuevo-dia" value="' + i + '"' + (i===0||i===6?'':'') + '> ' + d + '</label>'; }).join('') +
        '</div></div>' +
        '<button class="btn btn--sm" onclick="ADMIN.guardarNuevoHorario(' + servicioId + ')">Guardar horario</button>' +
        '<button class="btn btn--sm btn--outline" style="margin-left:0.5rem;" onclick="ADMIN.cancelarNuevoHorario()">Cancelar</button></div>';
    });
  };

  ADMIN.guardarNuevoHorario = async function (servicioId) {
    var guardia_id = parseInt($('nuevoHorario').querySelector('.nuevo-guardia').value) || null;
    var inicio = $('nuevoHorario').querySelector('.nuevo-inicio').value || null;
    var fin = $('nuevoHorario').querySelector('.nuevo-fin').value || null;
    var checks = $('nuevoHorario').querySelectorAll('.nuevo-dia:checked');
    var dias = Array.from(checks).map(function (c) { return parseInt(c.value); });
    if (!dias.length) { showToast('Seleccioná al menos un día.', 'error'); return; }
    if (!guardia_id) { showToast('Seleccioná un guardia.', 'error'); return; }

    try {
      var res = await fetch('/api/admin/locales/' + servicioId + '/horarios', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guardia_id, horario_inicio: inicio, horario_fin: fin, dia_inicio: Math.min.apply(null, dias), dia_fin: Math.max.apply(null, dias) })
      });
      if (!res.ok) { showToast('Error.', 'error'); return; }
      showToast('Horario agregado.', 'success');
      ADMIN.editarServicio(servicioId);
    } catch (e) { showToast('Error de conexión.', 'error'); }
  };

  ADMIN.cancelarNuevoHorario = function () {
    $('nuevoHorario').innerHTML = '';
  };

  ADMIN.guardarServicio = async function (id) {
    var nombre = $('svEditNombre').value.trim();
    if (!nombre) { showToast('El nombre es obligatorio.', 'error'); return; }
    if (!_svLat || !_svLng) { showToast('La ubicación del servicio es obligatoria.', 'error'); return; }

    try {
      var res = await fetch('/api/admin/locales/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre, latitud: _svLat, longitud: _svLng }) });
      if (!res.ok) { showToast('Error.', 'error'); return; }

      var items = document.querySelectorAll('#horariosContainer .horario-item[data-idx]');
      var peticiones = [];
      items.forEach(function (item) {
        var hGuardia = parseInt(item.querySelector('.horario-guardia').value) || null;
        var hInicio = item.querySelector('.horario-inicio').value || null;
        var hFin = item.querySelector('.horario-fin').value || null;
        var checksI = item.querySelectorAll('.horario-dia-i:checked');
        var checksD = item.querySelectorAll('.horario-dia:checked');
        var allChecks = Array.from(checksI).concat(Array.from(checksD));
        var hDias = allChecks.map(function (c) { return parseInt(c.value); });
        if (!hDias.length) return;
        var dia_inicio = Math.min.apply(null, hDias);
        var dia_fin = Math.max.apply(null, hDias);

        var btn = item.querySelector('button[onclick*="eliminarHorario"]');
        var match = btn && btn.getAttribute('onclick').match(/(\d+)/);
        if (match) {
          var hid = parseInt(match[1]);
          peticiones.push(fetch('/api/admin/horarios/' + hid, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ guardia_id: hGuardia, horario_inicio: hInicio, horario_fin: hFin, dia_inicio, dia_fin }) }));
        }
      });

      var nuevo = $('nuevoHorario');
      if (nuevo && nuevo.querySelector('.nuevo-guardia')) {
        var nGuardia = parseInt(nuevo.querySelector('.nuevo-guardia').value) || null;
        var nInicio = nuevo.querySelector('.nuevo-inicio').value || null;
        var nFin = nuevo.querySelector('.nuevo-fin').value || null;
        var nChecks = nuevo.querySelectorAll('.nuevo-dia:checked');
        var nDias = Array.from(nChecks).map(function (c) { return parseInt(c.value); });
        if (nDias.length && nGuardia) {
          peticiones.push(fetch('/api/admin/locales/' + id + '/horarios', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ guardia_id: nGuardia, horario_inicio: nInicio, horario_fin: nFin, dia_inicio: Math.min.apply(null, nDias), dia_fin: Math.max.apply(null, nDias) }) }));
        }
      }

      await Promise.all(peticiones);
      closeModal();
      cargarServicios();
      showToast('Servicio actualizado.', 'success');
    } catch (e) { showToast('Error de conexión.', 'error'); }
  };

  ADMIN.eliminarServicio = async function (id) {
    if (!confirm('¿Eliminar este servicio definitivamente?')) return;
    try {
      var res = await fetch('/api/admin/locales/' + id, { method: 'DELETE' });
      if (!res.ok) { showToast('Error.', 'error'); return; }
      showToast('Servicio eliminado.', 'success'); cargarServicios();
    } catch (e) { showToast('Error de conexión.', 'error'); }
  };

  ADMIN.eliminarHorario = async function (id) {
    if (!confirm('¿Eliminar este horario?')) return;
    try {
      var res = await fetch('/api/admin/horarios/' + id, { method: 'DELETE' });
      if (!res.ok) { showToast('Error.', 'error'); return; }
      showToast('Horario eliminado.', 'success');
      cargarServicios();
      var modal = document.querySelector('.modal-overlay--visible');
      if (modal) { /* keep modal open */ }
    } catch (e) { showToast('Error de conexión.', 'error'); }
  };

  /* ---- initMapPicker (Leaflet + Esri + Nominatim autocomplete) ---- */
  function initMapPicker(containerId, searchInputId, coordsParaId, lat, lng) {
    if (_svMap) { _svMap.remove(); _svMap = null; _svMarker = null; }
    var container = document.getElementById(containerId);
    if (!container) return;
    _svLat = lat || null; _svLng = lng || null;
    var center = [lat || -32.88971, lng || -68.844638];
    _svMap = L.map(container, { zoomControl: true, attributionControl: false }).setView(center, lat ? 16 : 13);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Esri' }).addTo(_svMap);
    _svMarker = L.marker(center, { draggable: true }).addTo(_svMap);
    function updateCoords(lat2, lng2) {
      _svLat = lat2; _svLng = lng2;
      var p = document.getElementById(coordsParaId);
      if (p) p.textContent = 'Lat: ' + lat2.toFixed(6) + '  ·  Lng: ' + lng2.toFixed(6);
    }
    _svMarker.on('dragend', function () { var pos = _svMarker.getLatLng(); updateCoords(pos.lat, pos.lng); });
    _svMap.on('click', function (e) { _svMarker.setLatLng(e.latlng); updateCoords(e.latlng.lat, e.latlng.lng); });
    if (lat && lng) updateCoords(lat, lng);

    /* ---- Nominatim autocomplete ---- */
    var searchInput = document.getElementById(searchInputId);
    if (searchInput) {
      wrapSearchInput(searchInput);
      var suggestions = createSuggestions(searchInput);
      var debounceTimer;
      searchInput.addEventListener('input', function () {
        clearTimeout(debounceTimer);
        var q = searchInput.value.trim();
        if (q.length < 4) { suggestions.style.display = 'none'; return; }
        debounceTimer = setTimeout(function () {
          fetch('https://nominatim.openstreetmap.org/search?format=json&q=' + encodeURIComponent(q) + '&countrycodes=ar&limit=8&viewbox=-69.5,-32.5,-68.0,-33.5')
            .then(function (r) { return r.json(); })
            .then(function (data) {
              suggestions.innerHTML = '';
              if (!data || !data.length) {
                suggestions.innerHTML = '<div class="map-suggestion-item map-suggestion-item--empty">Sin resultados</div>';
                suggestions.style.display = 'block'; return;
              }
              data.forEach(function (place) {
                var div = document.createElement('div');
                div.className = 'map-suggestion-item';
                div.textContent = place.display_name;
                div.addEventListener('click', function () {
                  var p = [parseFloat(place.lat), parseFloat(place.lon)];
                  _svMarker.setLatLng(p);
                  _svMap.setView(p, 16);
                  updateCoords(p[0], p[1]);
                  searchInput.value = place.display_name;
                  suggestions.style.display = 'none';
                });
                suggestions.appendChild(div);
              });
              suggestions.style.display = 'block';
            })
            .catch(function () { suggestions.style.display = 'none'; });
        }, 400);
      });
      document.addEventListener('click', function (e) {
        if (!searchInput.contains(e.target) && !suggestions.contains(e.target)) suggestions.style.display = 'none';
      });
    }
  }

  function wrapSearchInput(input) {
    var wrap = document.createElement('div');
    wrap.className = 'map-search-wrap';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
  }

  function createSuggestions(input) {
    var div = document.createElement('div');
    div.className = 'map-suggestions';
    input.parentNode.appendChild(div);
    return div;
  }

  /* ---- helpers ---- */
  function esc(s) { if (!s) return ''; return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function escAttr(s) { return esc(s).replace(/'/g,'&#39;'); }

  /* ---- Init ---- */
  document.addEventListener('DOMContentLoaded', async function () {
    await checkAuth();
    initTabs();

    $('searchUsuarios').addEventListener('input', renderUsuarios);
    $('searchActivos').addEventListener('input', renderActivos);
    $('searchRegistros').addEventListener('input', renderRegistros);
    $('searchServicios').addEventListener('input', renderServicios);

    cargarUsuarios();
    $('btnLogout').addEventListener('click', logout);
  });
})();