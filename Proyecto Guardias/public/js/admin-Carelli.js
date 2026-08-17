(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var toast = $('toast');
  var toastTimer = null;
  var _svLat = null, _svLng = null, _svMap = null, _svMarker = null;
  var _editServicioId = null;
  var _autoSaveTimer = null;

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
  function closeModal() {
    if (_editServicioId !== null) {
      clearTimeout(_autoSaveTimer);
      _autoSaveTimer = null;
      var id = _editServicioId;
      _editServicioId = null;
      if (!!$('svEditNombre')) {
        var nombre = $('svEditNombre').value.trim();
        if (!nombre || !_svLat || !_svLng) {
          _editServicioId = id;
          showToast('Completá todos los campos requeridos.', 'error');
          return;
        }
      }
      _saveServicioData(id, true);
    }
    overlay.classList.remove('modal-overlay--visible');
  }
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
      '<div class="form-row"><div class="form-group"><label>Nombre completo</label><input type="text" id="newNombre" class="input" placeholder="Ej: Juan Pérez"></div>' +
      '<div class="form-group"><label>DNI</label><input type="text" id="newDni" class="input" placeholder="Ej: 40.123.456"></div></div>' +
      '<div class="form-row"><div class="form-group"><label>Usuario generado</label><input type="text" id="newUsernamePreview" class="input" readonly disabled style="color:#888;"></div>' +
      '<div class="form-group"><label>Contraseña generada</label><input type="text" id="newPasswordPreview" class="input" readonly disabled style="color:#888;"></div></div>' +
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
        '<div style="text-align:right;"><div class="timestamp">Ingreso: ' + fecha + ' ' + hora + '</div>' +
        '<button class="btn btn--sm btn--outline" style="margin-top:0.5rem;" onclick="ADMIN.terminarActivo(' + a.id + ')">Terminar Servicio</button></div>' +
        '</div>';
    });
    div.innerHTML = html;
  }

  ADMIN.terminarActivo = async function (id) {
    if (!confirm('¿Finalizar este servicio activo manualmente?')) return;
    try {
      var res = await fetch('/api/admin/activos/' + id + '/terminar', { method: 'POST' });
      if (!res.ok) { showToast('Error.', 'error'); return; }
      showToast('Servicio finalizado.', 'success');
      cargarActivos();
      cargarRegistrosResumen();
    } catch (e) { showToast('Error de conexión.', 'error'); }
  };

  async function cargarRegistrosResumen() {
    var div = $('registrosTable');
    try {
      var res = await fetch('/api/admin/registros');
      var data = await res.json();
      _registrosData = data.registros || [];
      _selectionMode = false;
      _selectedRegs = {};
      renderRegistros();
    } catch (e) { div.innerHTML = '<div class="empty-state">Error al cargar.</div>'; }
  }

  var _selectedRegs = {};
  var _selectionMode = false;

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
    var anyChecked = Object.keys(_selectedRegs).length > 0;
    var selCount = Object.keys(_selectedRegs).length;

    var html = '';

    html += '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.75rem;gap:0.5rem;flex-wrap:wrap;">';
    html += '<span id="selectedCount" style="color:#888;font-size:0.8rem;">' + (_selectionMode && anyChecked ? selCount + ' seleccionados' : '') + '</span>';
    html += '<div style="display:flex;gap:0.5rem;">';
    if (_selectionMode) {
      if (anyChecked) html += '<button class="btn btn--sm btn-icon--red" onclick="ADMIN.eliminarSeleccionados()">Eliminar seleccionados</button>';
      html += '<button class="btn btn--sm btn--outline" onclick="ADMIN.cancelarSeleccion()">Cancelar</button>';
    } else {
      html += '<button class="btn btn--sm btn-icon--red" onclick="ADMIN.activarSeleccion()">Eliminar registros</button>';
    }
    html += '</div></div>';

    fechas.forEach(function (f) {
      var label = f === 'sin-fecha' ? 'Sin fecha' : f.split('-').reverse().join('/');
      html += '<div class="date-separator">' + label + '</div>';
      html += '<div class="table-wrapper"><table class="admin-table"><thead><tr>' +
        (_selectionMode ? '<th style="width:2rem;"><input type="checkbox" id="selAll_' + f + '" onchange="ADMIN.toggleFecha(\'' + f + '\',this.checked)" ' + (grupos[f].every(function (r) { return _selectedRegs[r.id]; }) ? 'checked' : '') + '></th>' : '') +
        '<th>Guardia</th><th>Servicio</th><th>Estado</th><th>Ingreso</th><th></th></tr></thead><tbody>';

      grupos[f].forEach(function (r) {
        var ts = r.timestamp ? new Date(r.timestamp.replace(' ', 'T') + '-03:00') : new Date();
        var hora = ts.toLocaleString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
        var estadoLabel = r.completo ? 'Completo' : 'En curso';
        var estadoCls = r.completo ? '' : 'estado-badge--warn';
        var checked = _selectedRegs[r.id] ? 'checked' : '';

        html += '<tr style="cursor:pointer;">';
        if (_selectionMode) {
          html += '<td><input type="checkbox" class="reg-checkbox" data-id="' + r.id + '" ' + checked + ' onchange="ADMIN.toggleReg(' + r.id + ',this.checked)" onclick="event.stopPropagation();"></td>';
        }
        html += '<td onclick="ADMIN.verRegistro(' + r.id + ')">' + esc(r.nombre) + '</td>';
        html += '<td onclick="ADMIN.verRegistro(' + r.id + ')">' + esc(r.servicio) + '</td>';
        html += '<td onclick="ADMIN.verRegistro(' + r.id + ')"><span class="estado-badge ' + estadoCls + '">' + estadoLabel + '</span></td>';
        html += '<td onclick="ADMIN.verRegistro(' + r.id + ')">' + hora + '</td>';
        html += '<td class="actions"><button class="btn-icon" onclick="event.stopPropagation();ADMIN.verRegistro(' + r.id + ')">Ver</button></td></tr>';
      });
      html += '</tbody></table></div>';
    });

    div.innerHTML = html;
  }

  ADMIN.activarSeleccion = function () {
    _selectionMode = true;
    _selectedRegs = {};
    renderRegistros();
  };

  ADMIN.cancelarSeleccion = function () {
    _selectionMode = false;
    _selectedRegs = {};
    renderRegistros();
  };

  ADMIN.toggleReg = function (id, checked) {
    if (checked) _selectedRegs[id] = true;
    else delete _selectedRegs[id];
    renderRegistros();
  };

  ADMIN.toggleFecha = function (fecha, checked) {
    var grupos = {};
    _registrosData.forEach(function (r) {
      var f = r.timestamp ? r.timestamp.substring(0, 10) : 'sin-fecha';
      if (!grupos[f]) grupos[f] = [];
      grupos[f].push(r);
    });
    (grupos[fecha] || []).forEach(function (r) {
      if (checked) _selectedRegs[r.id] = true;
      else delete _selectedRegs[r.id];
    });
    renderRegistros();
  };

  ADMIN.eliminarRegistro = async function (id) {
    if (!confirm('¿Eliminar este registro definitivamente?')) return;
    try {
      var res = await fetch('/api/admin/registros/' + id, { method: 'DELETE' });
      if (!res.ok) { showToast('Error.', 'error'); return; }
      delete _selectedRegs[id];
      showToast('Registro eliminado.', 'success');
      cargarActivos();
      cargarRegistrosResumen();
    } catch (e) { showToast('Error de conexión.', 'error'); }
  };

  ADMIN.eliminarSeleccionados = async function () {
    var ids = Object.keys(_selectedRegs).map(Number);
    if (!ids.length) return;
    if (!confirm('¿Eliminar ' + ids.length + ' registro(s) definitivamente?')) return;
    try {
      var res = await fetch('/api/admin/registros/batch-delete', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: ids })
      });
      if (!res.ok) { showToast('Error.', 'error'); return; }
      _selectionMode = false;
      _selectedRegs = {};
      showToast(ids.length + ' registro(s) eliminados.', 'success');
      cargarActivos();
      cargarRegistrosResumen();
    } catch (e) { showToast('Error de conexión.', 'error'); }
  };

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
        var txt = diff < 0 ? abs + ' min antes' : abs + ' min tarde';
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
      html += '<div class="field"><label>Estado egreso</label><div class="value">' + (completo ? estadoBadge(r.egreso_estado, r.egreso_label) : '<span class="estado-badge" style="color:#666;">Pendiente</span>') + '</div></div>';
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
      '<div class="form-group"><label class="toggle-switch"><input type="checkbox" id="svFotoReq" checked><span class="toggle-slider"></span><span class="toggle-label">Foto obligatoria</span></label></div>' +
      '<button class="btn btn--full" onclick="ADMIN.crearServicio()">Crear</button>'
    );
    setTimeout(function () { initMapPicker('svMap', 'svSearch', 'svCoords'); }, 400);
  });

  ADMIN.crearServicio = async function () {
    var nombre = $('svNombre').value.trim();
    if (!nombre) { showToast('El nombre es obligatorio.', 'error'); return; }
    if (!_svLat || !_svLng) { showToast('Marcá la ubicación del servicio en el mapa.', 'error'); return; }
    var fotoReq = $('svFotoReq') ? $('svFotoReq').checked : true;
    try {
      var res = await fetch('/api/admin/locales', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre, latitud: _svLat, longitud: _svLng, foto_obligatoria: fotoReq }) });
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
      function formatDiasStr(ds) { if (!ds) return ''; var dd = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb']; var a = ds.split(',').map(Number).sort(function(x,y){return x-y;}); if (a.length<2) return a.length ? dd[a[0]] : ''; var c = true; for (var i=1;i<a.length;i++) if(a[i]!==a[i-1]+1){c=false;break;} return c ? dd[a[0]]+' a '+dd[a[a.length-1]] : a.map(function(n){return dd[n];}).join(', '); }
      var grupos = {};
      horarios.forEach(function (h) {
        var key = (h.horario_inicio||'')+'|'+(h.horario_fin||'')+'|'+(h.dias||'');
        if (!grupos[key]) grupos[key] = { inicio: h.horario_inicio, fin: h.horario_fin, dias: h.dias, guardias: [] };
        grupos[key].guardias.push({ id: h.id, nombre: h.guardia_nombre || 'Sin asignar' });
      });
      var hHtml = Object.keys(grupos).length ? '' : '<span style="color:#555;">—</span>';
      Object.keys(grupos).forEach(function (key) {
        var g = grupos[key];
        hHtml += '<div class="horario-item">';
        hHtml += '<div style="font-size:0.75rem;color:#888;margin-bottom:0.3rem;">' + (g.inicio||'??') + ' — ' + (g.fin||'??') + ' | ' + formatDiasStr(g.dias) + '</div>';
        g.guardias.forEach(function (guard) {
          hHtml += '<div style="font-size:0.8rem;color:#ccc;padding:0.15rem 0;">' +
            '<span>' + esc(guard.nombre) + '</span></div>';
        });
        hHtml += '</div>';
      });

      html += '<tr><td><strong>' + esc(l.nombre) + '</strong></td><td>' + hHtml + '</td>';
      html += '<td class="actions"><button class="btn-icon" onclick="ADMIN.editarServicio(' + l.id + ')">Editar</button><button class="btn-icon btn-icon--red" onclick="ADMIN.eliminarServicio(' + l.id + ')">Eliminar</button></td></tr>';
    });
    html += '</tbody></table></div>';
    div.innerHTML = html;
  }

  var _guardiaList = [];

  ADMIN.editarServicio = async function (id) {
    clearTimeout(_autoSaveTimer);
    _autoSaveTimer = null;
    try {
      var [resLoc, resGuard] = await Promise.all([
        fetch('/api/admin/locales'),
        fetch('/api/guardias')
      ]);
      var dataLoc = await resLoc.json();
      var dataGuard = await resGuard.json();
      var l = dataLoc.locales.find(function (x) { return x.id === id; });
      if (!l) return;
      _guardiaList = dataGuard.guardias || [];
      var guardias = _guardiaList;
      var horarios = l.horarios || [];

      var grupos = agruparHorarios(horarios);
      var horariosHtml = '';
      grupos.forEach(function (g, i) {
        horariosHtml += renderGrupoHorario(g, i, guardias);
      });

      _editServicioId = id;
      openModal(
        '<button class="modal-close" onclick="ADMIN.cerrarModal()">&times;</button>' +
        '<h2>Editar Servicio — ' + esc(l.nombre) + '</h2>' +
        '<div class="form-group"><label>Nombre</label><input type="text" id="svEditNombre" value="' + escAttr(l.nombre) + '" class="input"></div>' +
        '<div class="form-group"><label>Ubicación del servicio</label>' +
        '<input type="text" id="svEditSearch" class="input" placeholder="Buscar dirección…" style="margin-bottom:0.5rem;">' +
        '<div id="svEditMap" style="height:220px;border-radius:8px;border:1px solid #333;"></div>' +
        '<p id="svEditCoords" style="color:#888;font-size:0.75rem;margin-top:0.3rem;">Arrastrá el marcador o buscá una dirección para cambiar la ubicación</p></div>' +
        '<div class="form-group"><label class="toggle-switch"><input type="checkbox" id="svEditFotoReq"' + (l.foto_obligatoria !== 0 ? ' checked' : '') + '><span class="toggle-slider"></span><span class="toggle-label">Foto obligatoria</span></label></div>' +
        '<hr style="border:none;border-top:1px solid #333;margin:1rem 0;">' +
        '<div style="font-weight:500;color:#ccc;font-size:0.85rem;margin-bottom:0.75rem;">Horarios por guardia</div>' +
        '<div id="horariosContainer">' + horariosHtml + '</div>' +
        '<div id="nuevoHorario"></div>' +
        '<div style="display:flex;justify-content:center;margin-top:0.75rem;"><button class="btn btn--sm" onclick="ADMIN.addHorarioForm(' + id + ')">+ Agregar horario</button></div>'
      );
      setTimeout(function () {
        initMapPicker('svEditMap', 'svEditSearch', 'svEditCoords', l.latitud, l.longitud);
        if (_svMarker) _svMarker.on('dragend', scheduleAutoSave);
        initAutoSaveListeners();
      }, 350);
    } catch (e) { showToast('Error.', 'error'); }
  };

  function agruparHorarios(horarios) {
    var grupos = [];
    horarios.forEach(function (h) {
      var diasStr = h.dias || '0,1,2,3,4,5,6';
      var key = (h.horario_inicio || '') + '|' + (h.horario_fin || '') + '|' + diasStr;
      var existente = null;
      for (var i = 0; i < grupos.length; i++) {
        var gk = (grupos[i].inicio || '') + '|' + (grupos[i].fin || '') + '|' + grupos[i].diasStr;
        if (gk === key) { existente = grupos[i]; break; }
      }
      if (existente) {
        if (h.guardia_id && existente.guardia_ids.indexOf(h.guardia_id) === -1) existente.guardia_ids.push(h.guardia_id);
      } else {
        grupos.push({
          inicio: h.horario_inicio,
          fin: h.horario_fin,
          diasStr: diasStr,
          dias: diasStr.split(',').map(Number),
          guardia_ids: h.guardia_id ? [h.guardia_id] : []
        });
      }
    });
    return grupos;
  }

  function renderGrupoHorario(g, idx, guardias) {
    var diasNombres = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
    var guardiasEnGrupo = guardias.filter(function (gu) { return g.guardia_ids.indexOf(gu.id) !== -1; });
    var tagsHtml = guardiasEnGrupo.map(function (gu) {
      return '<span class="guardia-tag" data-id="' + gu.id + '">' + esc(gu.nombre) + ' <button class="tag-remove" type="button" onclick="ADMIN.quitarGuardia(' + idx + ',' + gu.id + ')">&times;</button></span>';
    }).join('');

    return '<div class="horario-item" data-grupo="' + idx + '">' +
      '<div class="form-row" style="margin-bottom:0.5rem;"><div class="form-group"><label>Desde</label><input type="time" class="input horario-inicio" value="' + (g.inicio || '') + '"></div>' +
      '<div class="form-group"><label>Hasta</label><input type="time" class="input horario-fin" value="' + (g.fin || '') + '"></div></div>' +
      '<div class="form-group"><label>Días</label><div class="dia-select">' +
      diasNombres.map(function (d, di) {
        var checked = g.dias.indexOf(di) !== -1;
        return '<label><input type="checkbox" class="horario-dia" value="' + di + '"' + (checked ? ' checked' : '') + '> ' + d + '</label>';
      }).join('') +
      '</div></div>' +
      '<div class="form-group"><label>Guardias</label><div class="guardia-tags" id="guardiaTags_' + idx + '">' + tagsHtml + '</div>' +
      '<div class="guardia-add-row"><input type="text" class="input guardia-search" data-grupo="' + idx + '" placeholder="Buscar guardia para agregar…" oninput="ADMIN.filtrarGuardias(this)" autocomplete="off">' +
      '<div class="guardia-search-results" id="guardiaResults_' + idx + '"></div></div></div></div>';
  }

  ADMIN.filtrarGuardias = function (input) {
    var idx = parseInt(input.dataset.grupo);
    var q = input.value.toLowerCase().trim();
    var results = $('guardiaResults_' + idx);
    if (q.length < 1) { results.style.display = 'none'; return; }
    var existentes = document.querySelectorAll('#guardiaTags_' + idx + ' .guardia-tag');
    var idsExistentes = Array.from(existentes).map(function (t) { return parseInt(t.dataset.id); });
    var filtrados = _guardiaList.filter(function (g) {
      return idsExistentes.indexOf(g.id) === -1 && (g.nombre.toLowerCase().indexOf(q) !== -1 || g.dni.indexOf(q) !== -1 || g.username.toLowerCase().indexOf(q) !== -1);
    });
    if (!filtrados.length) { results.innerHTML = '<div class="map-suggestion-item map-suggestion-item--empty">Sin resultados</div>'; results.style.display = 'block'; return; }
    results.innerHTML = filtrados.map(function (g) {
      return '<div class="map-suggestion-item" onclick="ADMIN.agregarGuardia(' + idx + ',' + g.id + ')">' + esc(g.nombre) + ' (' + esc(g.dni) + ')</div>';
    }).join('');
    results.style.display = 'block';
  };

  ADMIN.agregarGuardia = function (idx, guardiaId) {
    var guardia = _guardiaList.find(function (g) { return g.id === guardiaId; });
    if (!guardia) return;
    var tagsContainer = $('guardiaTags_' + idx);
    tagsContainer.innerHTML += '<span class="guardia-tag" data-id="' + guardiaId + '">' + esc(guardia.nombre) + ' <button class="tag-remove" type="button" onclick="ADMIN.quitarGuardia(' + idx + ',' + guardiaId + ')">&times;</button></span>';
    var input = document.querySelector('.guardia-search[data-grupo="' + idx + '"]');
    if (input) { input.value = ''; input.focus(); }
    var results = $('guardiaResults_' + idx);
    if (results) results.style.display = 'none';
    scheduleAutoSave();
  };

  ADMIN.quitarGuardia = function (idx, guardiaId) {
    var tags = document.querySelectorAll('#guardiaTags_' + idx + ' .guardia-tag');
    tags.forEach(function (t) { if (parseInt(t.dataset.id) === guardiaId) t.remove(); });
    scheduleAutoSave();
  };

  ADMIN.addHorarioForm = function (servicioId) {
    var container = $('nuevoHorario');
    container.innerHTML = '<div class="horario-item" style="border:1px solid #8B0000;">' +
      '<div style="color:#8B0000;font-size:0.75rem;margin-bottom:0.5rem;">NUEVO HORARIO</div>' +
      '<div class="form-row" style="margin-bottom:0.5rem;"><div class="form-group"><label>Desde</label><input type="time" class="input nuevo-inicio"></div>' +
      '<div class="form-group"><label>Hasta</label><input type="time" class="input nuevo-fin"></div></div>' +
      '<div class="form-group"><label>Días</label><div class="dia-select">' +
      ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'].map(function (d, di) {
        return '<label><input type="checkbox" class="nuevo-dia" value="' + di + '"> ' + d + '</label>';
      }).join('') +
      '</div></div>' +
      '<div class="form-group"><label>Guardias</label><div class="guardia-tags" id="nuevoGuardiaTags"></div>' +
      '<div class="guardia-add-row"><input type="text" class="input nuevo-guardia-search" placeholder="Buscar guardia para agregar…" oninput="ADMIN.filtrarNuevoGuardia(this)" autocomplete="off">' +
      '<div class="guardia-search-results" id="nuevoGuardiaResults"></div></div></div>' +
      '<button class="btn btn--sm" onclick="ADMIN.guardarNuevoHorario(' + servicioId + ')">Guardar horario</button>' +
      '<button class="btn btn--sm btn--outline" style="margin-left:0.5rem;" onclick="ADMIN.cancelarNuevoHorario()">Cancelar</button></div>';
  };

  ADMIN.filtrarNuevoGuardia = function (input) {
    var q = input.value.toLowerCase().trim();
    var results = $('nuevoGuardiaResults');
    if (q.length < 1) { results.style.display = 'none'; return; }
    var existentes = document.querySelectorAll('#nuevoGuardiaTags .guardia-tag');
    var idsExistentes = Array.from(existentes).map(function (t) { return parseInt(t.dataset.id); });
    var filtrados = _guardiaList.filter(function (g) {
      return idsExistentes.indexOf(g.id) === -1 && (g.nombre.toLowerCase().indexOf(q) !== -1 || g.dni.indexOf(q) !== -1 || g.username.toLowerCase().indexOf(q) !== -1);
    });
    if (!filtrados.length) { results.innerHTML = '<div class="map-suggestion-item map-suggestion-item--empty">Sin resultados</div>'; results.style.display = 'block'; return; }
    results.innerHTML = filtrados.map(function (g) {
      return '<div class="map-suggestion-item" onclick="ADMIN.agregarNuevoGuardia(' + g.id + ')">' + esc(g.nombre) + ' (' + esc(g.dni) + ')</div>';
    }).join('');
    results.style.display = 'block';
  };

  ADMIN.agregarNuevoGuardia = function (guardiaId) {
    var guardia = _guardiaList.find(function (g) { return g.id === guardiaId; });
    if (!guardia) return;
    var tagsContainer = $('nuevoGuardiaTags');
    tagsContainer.innerHTML += '<span class="guardia-tag" data-id="' + guardiaId + '">' + esc(guardia.nombre) + ' <button class="tag-remove" type="button" onclick="ADMIN.quitarNuevoGuardia(this)">&times;</button></span>';
    var input = document.querySelector('.nuevo-guardia-search');
    if (input) { input.value = ''; input.focus(); }
    var results = $('nuevoGuardiaResults');
    if (results) results.style.display = 'none';
    scheduleAutoSave();
  };

  ADMIN.quitarNuevoGuardia = function (btn) {
    btn.parentElement.remove();
    scheduleAutoSave();
  };

  ADMIN.guardarNuevoHorario = async function (servicioId) {
    var inicio = $('nuevoHorario').querySelector('.nuevo-inicio').value || null;
    var fin = $('nuevoHorario').querySelector('.nuevo-fin').value || null;
    var diaChecks = $('nuevoHorario').querySelectorAll('.nuevo-dia:checked');
    var dias = Array.from(diaChecks).map(function (c) { return parseInt(c.value); });
    if (!dias.length) { showToast('Seleccioná al menos un día.', 'error'); return; }
    var tags = document.querySelectorAll('#nuevoGuardiaTags .guardia-tag');
    var guardia_ids = Array.from(tags).map(function (t) { return parseInt(t.dataset.id); });
    if (!guardia_ids.length) { showToast('Agregá al menos un guardia.', 'error'); return; }
    var diasStr = dias.sort(function(x,y){return x-y;}).join(',');
    try {
      var res = await fetch('/api/admin/locales/' + servicioId + '/horarios/batch', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ grupos: [{ guardia_ids: guardia_ids, horario_inicio: inicio, horario_fin: fin, dias: diasStr }] })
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
    var fotoReq = $('svEditFotoReq') ? $('svEditFotoReq').checked : true;
    try {
      var res = await fetch('/api/admin/locales/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre, latitud: _svLat, longitud: _svLng, foto_obligatoria: fotoReq }) });
      if (!res.ok) { showToast('Error.', 'error'); return; }

      var grupos = [];
      var items = document.querySelectorAll('#horariosContainer .horario-item');
      items.forEach(function (item) {
        var hInicio = item.querySelector('.horario-inicio').value || null;
        var hFin = item.querySelector('.horario-fin').value || null;
        var diaChecks = item.querySelectorAll('.horario-dia:checked');
        var dias = Array.from(diaChecks).map(function (c) { return parseInt(c.value); });
        if (!dias.length) return;
        var tags = item.querySelectorAll('.guardia-tag');
        var guardia_ids = Array.from(tags).map(function (t) { return parseInt(t.dataset.id); });
        if (!guardia_ids.length) return;
        grupos.push({ guardia_ids: guardia_ids, horario_inicio: hInicio, horario_fin: hFin, dias: dias.sort(function(x,y){return x-y;}).join(',') });
      });

      var nTags = document.querySelectorAll('#nuevoGuardiaTags .guardia-tag');
      if (nTags.length) {
        var nInicio = $('nuevoHorario').querySelector('.nuevo-inicio').value || null;
        var nFin = $('nuevoHorario').querySelector('.nuevo-fin').value || null;
        var nDiaChecks = $('nuevoHorario').querySelectorAll('.nuevo-dia:checked');
        var nDias = Array.from(nDiaChecks).map(function (c) { return parseInt(c.value); });
        if (nDias.length) {
          grupos.push({ guardia_ids: Array.from(nTags).map(function (t) { return parseInt(t.dataset.id); }), horario_inicio: nInicio, horario_fin: nFin, dias: nDias.sort(function(x,y){return x-y;}).join(',') });
        }
      }

      if (grupos.length) {
        var batchRes = await fetch('/api/admin/locales/' + id + '/horarios/batch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ grupos: grupos }) });
        if (!batchRes.ok) { showToast('Error al guardar horarios.', 'error'); return; }
      }
      showToast('Servicio actualizado.', 'success');
      closeModal();
      cargarServicios();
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

  /* ---- Auto-save for edit service modal ---- */
  function scheduleAutoSave() {
    if (_editServicioId === null) return;
    clearTimeout(_autoSaveTimer);
    _autoSaveTimer = setTimeout(function () {
      _saveServicioData(_editServicioId, false);
    }, 1500);
  }

  function initAutoSaveListeners() {
    var modal = $('modalContent');
    if (!modal) return;
    modal.addEventListener('change', function (e) {
      if (e.target && e.target.matches && e.target.matches('.horario-inicio, .horario-fin, .horario-dia, .nuevo-inicio, .nuevo-fin, .nuevo-dia, #svEditFotoReq')) {
        scheduleAutoSave();
      }
    });
    modal.addEventListener('input', function (e) {
      if (e.target && e.target.matches && e.target.matches('#svEditNombre')) {
        scheduleAutoSave();
      }
    });
  }

  async function _saveServicioData(id, closeSave) {
    if (_editServicioId !== null) clearTimeout(_autoSaveTimer);
    _autoSaveTimer = null;
    var modalEl = $('svEditNombre');
    if (!modalEl) { _editServicioId = null; return; }
    var nombre = modalEl.value.trim();
    if (!nombre) { if (closeSave) { _editServicioId = id; showToast('El nombre es obligatorio.', 'error'); } return; }
    if (!_svLat || !_svLng) { if (closeSave) { _editServicioId = id; showToast('La ubicación del servicio es obligatoria.', 'error'); } return; }
    var fotoReq = $('svEditFotoReq') ? $('svEditFotoReq').checked : true;
    try {
      var res = await fetch('/api/admin/locales/' + id, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre: nombre, latitud: _svLat, longitud: _svLng, foto_obligatoria: fotoReq })
      });
      if (!res.ok) { showToast('Error al guardar.', 'error'); return; }

      var grupos = [];
      var items = document.querySelectorAll('#horariosContainer .horario-item');
      items.forEach(function (item) {
        var hInicio = item.querySelector('.horario-inicio').value || null;
        var hFin = item.querySelector('.horario-fin').value || null;
        var diaChecks = item.querySelectorAll('.horario-dia:checked');
        var dias = Array.from(diaChecks).map(function (c) { return parseInt(c.value); });
        if (!dias.length) return;
        var tags = item.querySelectorAll('.guardia-tag');
        var guardia_ids = Array.from(tags).map(function (t) { return parseInt(t.dataset.id); });
        if (!guardia_ids.length) return;
        grupos.push({ guardia_ids: guardia_ids, horario_inicio: hInicio, horario_fin: hFin, dias: dias.sort(function(x,y){return x-y;}).join(',') });
      });

      var nTags = document.querySelectorAll('#nuevoGuardiaTags .guardia-tag');
      if (nTags.length) {
        var nInicio = ($('nuevoHorario').querySelector('.nuevo-inicio') || {}).value || null;
        var nFin = ($('nuevoHorario').querySelector('.nuevo-fin') || {}).value || null;
        var nDiaChecks = $('nuevoHorario').querySelectorAll('.nuevo-dia:checked');
        var nDias = Array.from(nDiaChecks).map(function (c) { return parseInt(c.value); });
        if (nDias.length) {
          grupos.push({ guardia_ids: Array.from(nTags).map(function (t) { return parseInt(t.dataset.id); }), horario_inicio: nInicio, horario_fin: nFin, dias: nDias.sort(function(x,y){return x-y;}).join(',') });
        }
      }

      if (grupos.length) {
        var batchRes = await fetch('/api/admin/locales/' + id + '/horarios/batch', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ grupos: grupos })
        });
        if (!batchRes.ok) { showToast('Error al guardar horarios.', 'error'); return; }
      }

      if (closeSave) {
        if (_editServicioId !== null) { clearTimeout(_autoSaveTimer); _autoSaveTimer = null; _editServicioId = null; }
        cargarServicios();
      }
    } catch (e) { showToast('Error de conexión.', 'error'); }
  }

  /* ---- initMapPicker (Leaflet + Esri + Nominatim autocomplete) ---- */
  function initMapPicker(containerId, searchInputId, coordsParaId, lat, lng) {
    if (_svMap) { _svMap.remove(); _svMap = null; _svMarker = null; }
    var container = document.getElementById(containerId);
    if (!container) return;
    _svLat = lat || null; _svLng = lng || null;
    var center = [lat || -32.8897, lng || -68.8440];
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