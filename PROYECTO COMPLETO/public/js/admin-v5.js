(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var toast = $('toast');
  var toastTimer = null;
  var _svLat = null, _svLng = null, _svMap = null, _svMarker = null;
  var _servicioEditId = null;
  var _svEditRequiereFoto = false;

  function debounce(fn, ms) {
    var timer = null;
    return function () {
      var ctx = this, args = arguments;
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(ctx, args); }, ms || 250);
    };
  }
  var _svLat = null, _svLng = null, _svMap = null, _svMarker = null;
  var _servicioEditId = null;
  var _svEditRequiereFoto = false;

  function formatDias(dia_inicio, dia_fin) {
    var nombres = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
    if (dia_inicio === dia_fin) return nombres[dia_inicio];
    if (dia_fin - dia_inicio === 6) return 'Todos los días';
    if (dia_fin > dia_inicio && dia_fin - dia_inicio + 1 === (dia_fin - dia_inicio + 1)) {
      return nombres[dia_inicio] + ' a ' + nombres[dia_fin];
    }
    var parts = [];
    for (var i = dia_inicio; i <= dia_fin; i++) parts.push(nombres[i]);
    return parts.join(', ');
  }

  function formatDiasList(dias) {
    var nombres = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
    if (!dias.length) return '';
    if (dias.length === 7) return 'Todos los días';
    var ranges = daysToRanges(dias);
    if (ranges.length === 1) {
      return ranges[0][0] === ranges[0][1] ? nombres[ranges[0][0]] : nombres[ranges[0][0]] + ' a ' + nombres[ranges[0][1]];
    }
    return dias.slice().sort(function (a, b) { return a - b; }).map(function (d) { return nombres[d]; }).join(', ');
  }

  function daysToRanges(dias) {
    if (!dias.length) return [];
    var sorted = dias.slice().sort(function (a, b) { return a - b; });
    var ranges = [];
    var start = sorted[0], prev = sorted[0];
    for (var i = 1; i < sorted.length; i++) {
      if (sorted[i] === prev + 1) { prev = sorted[i]; }
      else { ranges.push([start, prev]); start = sorted[i]; prev = sorted[i]; }
    }
    ranges.push([start, prev]);
    return ranges;
  }

  function showToast(msg, type) {
    toast.textContent = msg;
    toast.className = 'toast';
    if (type) toast.classList.add('toast--' + type);
    toast.classList.add('toast--visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.classList.remove('toast--visible'); }, 4000);
  }

  function confirmCustom(msg, htmlContent) {
    return new Promise(function (resolve) {
      var body = htmlContent || esc(msg);
      var html = '<div class="confirm-overlay" style="position:fixed;inset:0;background:rgba(0,0,0,0.6);z-index:2000;display:flex;align-items:center;justify-content:center;padding:1rem;animation:fadeIn 0.15s ease;">' +
        '<div style="background:#1a1a1a;border-radius:12px;padding:2rem;max-width:380px;width:100%;text-align:center;">' +
        body +
        '<div style="display:flex;gap:0.75rem;margin-top:1.5rem;"><button class="btn btn--sm" style="flex:1;" id="confirmOk">Sí</button>' +
        '<button class="btn btn--sm btn--outline" style="flex:1;" id="confirmCancel">Cancelar</button></div></div></div>';
      var el = document.createElement('div');
      el.innerHTML = html;
      document.body.appendChild(el);
      el.querySelector('#confirmOk').addEventListener('click', function () { document.body.removeChild(el); resolve(true); });
      el.querySelector('#confirmCancel').addEventListener('click', function () { document.body.removeChild(el); resolve(false); });
    });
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
        if (tab.dataset.tab === 'registros') { cargarActivos(); cargarRegistrosResumen(); }
        if (tab.dataset.tab === 'servicios') { $('searchServicios').value = ''; cargarServicios(); }
        if (tab.dataset.tab === 'calendario') { cargarCalendarioServicios(); }
      });
    });
  }

  /* ---- Modal ---- */
  var overlay = $('modalOverlay');
  var modalContent = $('modalContent');

  function openModal(html) { modalContent.innerHTML = html; overlay.classList.add('modal-overlay--visible'); }
  function closeModal() { overlay.classList.remove('modal-overlay--visible'); }
  async function closeModalAndSave() {
    if (_servicioEditId) {
      var id = _servicioEditId;
      _servicioEditId = null;
      var ok = await ADMIN.guardarServicio(id);
      if (ok) showToast('Cambios guardados.', 'success');
    }
    closeModal();
  }
  overlay.addEventListener('click', function (e) { if (e.target === overlay) closeModalAndSave(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && overlay.classList.contains('modal-overlay--visible')) { e.preventDefault(); closeModalAndSave(); } });
  window.ADMIN = {};
  ADMIN.cerrarModal = closeModalAndSave;

  /* ==================================
     USUARIOS
     ================================== */

  $('btnAddUser').addEventListener('click', function () {
    openModal(
      '<button class="modal-close" onclick="ADMIN.cerrarModal()">&times;</button>' +
      '<div class="modal-header"><h2>Crear Usuario</h2><p class="modal-desc">El usuario y la contraseña se generan automáticamente.</p></div>' +
      '<div class="modal-body">' +
        '<div class="form-group"><label>Nombre completo</label><input type="text" id="newNombre" class="input" placeholder="Ej: Juan Pérez"></div>' +
        '<div class="form-group"><label>DNI</label><input type="text" id="newDni" class="input" placeholder="Ej: 40.123.456"></div>' +
        '<div class="form-group"><label>Rol</label><div class="select-wrap"><select id="newRol" class="input"><option value="guardia">Guardia</option><option value="admin">Admin</option></select></div></div>' +
        '<div class="creds-preview">' +
          '<div class="creds-box"><span class="creds-label">Usuario</span><span class="creds-value" id="newUsernamePreview">—</span></div>' +
          '<div class="creds-box"><span class="creds-label">Contraseña</span><span class="creds-value creds-value--pw" id="newPasswordPreview">—</span></div>' +
        '</div>' +
      '</div>' +
      '<div class="modal-footer"><button class="btn btn--full btn--primary" onclick="ADMIN.crearUsuario()">Crear Usuario</button></div>'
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
    var rol = $('newRol').value;
    if (!nombre || !dni) { showToast('Nombre y DNI obligatorios.', 'error'); return; }
    var creds = generarCredenciales(nombre, dni);
    try {
      var res = await fetch('/api/admin/usuarios', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: creds.username, password: creds.password, nombre, dni, rol })
      });
      var data = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          creds.username = creds.username + Math.floor(Math.random() * 100);
          res = await fetch('/api/admin/usuarios', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: creds.username, password: creds.password, nombre, dni, rol })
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
    var html = '';
    filtered.forEach(function (u) {
      var isAdmin = u.rol === 'admin';
      var esWest = u.username === 'westcompany';
      var serviciosHtml = '';
      if (u.servicios && u.servicios.length) {
        serviciosHtml = u.servicios.map(function (s) {
          return '<span class="usuario-card-servicio">' + esc(s.nombre) + '</span>';
        }).join('');
      } else {
        serviciosHtml = '<span style="color:#555;font-size:0.7rem;">' + (esWest ? '—' : 'Sin servicios') + '</span>';
      }
      html += '<div class="usuario-card">';
      html += '<div class="usuario-card-main">';
      html += '<div class="usuario-card-info">';
      html += '<div class="usuario-card-nombre">' + esc(u.nombre) + '</div>';
      html += '<div class="usuario-card-dni">DNI ' + esc(u.dni) + '</div>';
      html += '</div>';
      html += '<div class="usuario-card-rol">' + esc(u.rol) + '</div>';
      if (!esWest) {
        html += '<div class="usuario-card-actions">';
        html += '<button class="btn-icon" onclick="ADMIN.editarUsuario(' + u.id + ')" title="Editar">✎</button>';
        if (!isAdmin) {
          html += '<button class="btn-icon" title="Compartir credenciales" onclick="ADMIN.compartirCredenciales(' + u.id + ')">&#x1F4E4;</button>';
          html += '<button class="btn-icon btn-icon--red" onclick="ADMIN.eliminarUsuario(' + u.id + ')" title="Eliminar">✕</button>';
        }
        html += '</div>';
      } else {
        html += '<div class="usuario-card-actions" style="color:#555;font-size:0.7rem;">—</div>';
      }
      html += '</div>';
      if (!esWest) html += '<div class="usuario-card-servicios">' + serviciosHtml + '</div>';
      html += '</div>';
    });
    div.innerHTML = html;
  }

  ADMIN.editarUsuario = async function (id) {
    try {
      var res = await fetch('/api/admin/usuarios');
      var data = await res.json();
      var u = data.usuarios.find(function (x) { return x.id === id; });
      if (!u) return;
      if (u.username === 'westcompany') { showToast('El administrador principal no se puede editar.', 'error'); return; }

      var creds = generarCredenciales(u.nombre, u.dni);

      var svcHtml = '';
      if (u.rol === 'guardia') {
        if (u.servicios && u.servicios.length) {
          svcHtml = '<div style="background:#111;border-radius:8px;padding:0.75rem;margin-bottom:1rem;">' +
            '<div style="color:#888;font-size:0.65rem;text-transform:uppercase;letter-spacing:0.1em;margin-bottom:0.5rem;">Servicios asignados</div>' +
            '<div style="display:flex;flex-wrap:wrap;gap:0.4rem;">';
          u.servicios.forEach(function (s) {
            svcHtml += '<span style="background:rgba(46,125,50,0.15);color:#4caf50;padding:0.3rem 0.6rem;border-radius:4px;font-size:0.8rem;font-weight:500;">' + esc(s.nombre) + '</span>';
          });
          svcHtml += '</div></div>';
        } else {
          svcHtml = '<div style="background:#111;border-radius:8px;padding:0.75rem;margin-bottom:1rem;color:#888;font-size:0.8rem;">Sin servicios asignados</div>';
        }
      }

      openModal(
        '<button class="modal-close" onclick="ADMIN.cerrarModal()">&times;</button>' +
        '<h2>Editar Usuario</h2>' +
        '<div id="editInfoUser" style="margin-bottom:1rem;padding:0.6rem 0.8rem;background:#111;border-radius:6px;font-size:0.85rem;">' +
          '<span style="color:#888;">Usuario:</span> <span id="editUsernameVal" style="color:#fff;font-weight:500;">' + esc(u.username) + '</span>' +
        '</div>' +
        '<div id="editInfoPass" style="margin-bottom:1rem;padding:0.6rem 0.8rem;background:#111;border-radius:6px;font-size:0.85rem;">' +
          '<span style="color:#888;">Contraseña:</span> <span id="editPasswordVal" style="color:#ff9800;font-weight:500;font-family:monospace;">' + esc(creds.password) + '</span>' +
        '</div>' +
        svcHtml +
        '<div class="form-group"><label>Nombre</label><input type="text" id="editNombre" value="' + escAttr(u.nombre) + '" class="input" onchange="ADMIN.guardarUsuario(' + id + ')"></div>' +
        '<div class="form-group"><label>DNI</label><input type="text" id="editDni" value="' + escAttr(u.dni) + '" class="input" onchange="ADMIN.guardarUsuario(' + id + ')"></div>' +
        '<div class="form-group"><label>Rol</label><select id="editRol" class="input" onchange="ADMIN.guardarUsuario(' + id + ')"><option value="guardia"' + (u.rol==='guardia'?' selected':'') + '>Guardia</option><option value="admin"' + (u.rol==='admin'?' selected':'') + '>Admin</option></select></div>'
      );
    } catch (e) { showToast('Error.', 'error'); }
  };

  ADMIN.guardarUsuario = async function (id) {
    var nombreEl = $('editNombre'), dniEl = $('editDni'), rolEl = $('editRol');
    if (!nombreEl || !dniEl || !rolEl) return;
    var body = { nombre: nombreEl.value.trim(), dni: dniEl.value.trim(), rol: rolEl.value };
    var creds = generarCredenciales(body.nombre, body.dni);
    body.username = creds.username;
    try {
      var res = await fetch('/api/admin/usuarios/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      var data = await res.json();
      if (!res.ok) { showToast(data.error || 'Error', 'error'); return; }
      var userEl = $('editUsernameVal');
      if (userEl) userEl.textContent = creds.username;
      var passEl = $('editPasswordVal');
      if (passEl) passEl.textContent = creds.password;
      cargarUsuarios();
    } catch (e) { showToast('Error de conexión.', 'error'); }
  };

  ADMIN.eliminarUsuario = async function (id) {
    var ok = await confirmCustom('¿Eliminar este usuario definitivamente?');
    if (!ok) return;
    try {
      var res = await fetch('/api/admin/usuarios/' + id, { method: 'DELETE' });
      if (!res.ok) { showToast('Error al eliminar.', 'error'); return; }
      showToast('Usuario eliminado.', 'success'); cargarUsuarios();
    } catch (e) { showToast('Error de conexión.', 'error'); }
  };

  ADMIN.compartirCredenciales = function (id) {
    var u = _usuariosData.find(function (x) { return x.id === id; });
    if (!u) return;
    var creds = generarCredenciales(u.nombre, u.dni);
    var msg = 'Estas son tus credenciales para poder acceder a la plataforma de registros de West Security Company. Con ellas podras acceder a tu cuenta y registrar el ingreso y egreso de tus servicios asignados, no las compartas con nadie.\n\nUsuario: ' + u.username + '\nContraseña: ' + creds.password + '\nNombre: ' + u.nombre + '\nDNI: ' + u.dni;
    if (navigator.share) {
      navigator.share({ title: 'Credenciales West Security', text: msg }).catch(function () {});
    } else {
      navigator.clipboard.writeText(msg).then(function () {
        showToast('Mensaje copiado al portapapeles.', 'success');
      }).catch(function () {
        showToast('No se pudo copiar.', 'error');
      });
    }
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
  var _selectionMode = false;
  var _selectedIds = {};

  function toggleSelectionMode() {
    _selectionMode = !_selectionMode;
    if (!_selectionMode) _selectedIds = {};
    $('btnSeleccionarRegistros').style.display = _selectionMode ? 'none' : '';
    $('btnCancelarSeleccion').style.display = _selectionMode ? '' : 'none';
    $('btnEliminarSeleccionados').style.display = _selectionMode ? '' : 'none';
    document.body.classList.toggle('selection-mode', _selectionMode);
    updateEliminarBtn();
    renderRegistros();
  }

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
        '<div class="active-card-actions"><button class="btn btn--sm" style="border-color:#e53935;color:#e53935;" onclick="ADMIN.completarActivo(' + a.id + ')">Finalizar</button></div></div>' +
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
    var filtroServicio = ($('filtroRegServicio').value || '').toLowerCase().trim();
    var filtroGuardia = ($('filtroRegGuardia').value || '').toLowerCase().trim();

    var filtered = _registrosData;
    if (filtroServicio) filtered = filtered.filter(function (r) {
      return (r.servicio || '').toLowerCase().indexOf(filtroServicio) !== -1;
    });
    if (filtroGuardia) filtered = filtered.filter(function (r) {
      return (r.nombre || '').toLowerCase().indexOf(filtroGuardia) !== -1;
    });
    if (!filtered.length) { div.innerHTML = '<div class="empty-state">' + ((filtroServicio || filtroGuardia) ? 'Sin resultados.' : 'No hay registros.') + '</div>'; return; }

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
      grupos[f].forEach(function (r) {
        var ts = r.timestamp ? new Date(r.timestamp.replace(' ', 'T') + '-03:00') : new Date();
        var hora = ts.toLocaleString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
        var estadoLabel = r.completo ? 'Completo' : 'En curso';
        var checked = _selectedIds[r.id] ? ' checked' : '';
        var selId = 'sel-' + r.id;
        html += '<div class="registro-card' + (_selectionMode ? '' : ' registro-card--clickable') + '"' + (_selectionMode ? '' : ' onclick="ADMIN.verRegistro(' + r.id + ')"') + '>';
        if (_selectionMode) html += '<input type="checkbox" id="' + selId + '" data-reg-id="' + r.id + '"' + checked + ' class="registro-card-check">';
        html += '<div class="registro-card-body">';
        html += '<div class="registro-card-info">';
        html += '<div class="registro-card-nombre">' + esc(r.nombre) + '</div>';
        html += '<div class="registro-card-servicio">' + esc(r.servicio) + '</div>';
        html += '</div>';
        html += '<div class="registro-card-right">';
        html += '<span class="estado-badge ' + (r.completo ? '' : 'estado-badge--warn') + '">' + estadoLabel + '</span>';
        html += '<div class="registro-card-hora">' + hora + '</div>';
        if (!_selectionMode) html += '<button class="btn-icon">Ver</button>';
        html += '</div>';
        html += '</div>';
        html += '</div>';
      });
    });

    div.innerHTML = html;

    if (_selectionMode) {
      div.querySelectorAll('input[type="checkbox"][data-reg-id]').forEach(function (cb) {
        cb.addEventListener('change', function () {
          var id = parseInt(this.dataset.regId);
          if (this.checked) _selectedIds[id] = true;
          else delete _selectedIds[id];
          updateEliminarBtn();
        });
      });
    }
  }

  function updateEliminarBtn() {
    var count = Object.keys(_selectedIds).length;
    var btn = $('btnEliminarSeleccionados');
    if (_selectionMode && count) {
      btn.style.display = '';
      btn.textContent = 'Eliminar ' + count + ' registro' + (count > 1 ? 's' : '');
    } else if (_selectionMode) {
      btn.style.display = 'none';
    }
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
      html += '<div class="field"><label>Estado</label><div class="value">' + (r.admin_completado ? '<span class="estado-badge estado-badge--manual">Finalizado por admin</span>' : (completo ? '<span class="estado-badge estado-badge--complete">Completo</span>' : '<span class="estado-badge estado-badge--active">En curso</span>')) + '</div></div>';
      html += '<div class="field"><label>Ingreso programado</label><div class="value">' + (r.ingreso_horario_ref ? esc(r.ingreso_horario_ref) : '<span style="color:#555;">—</span>') + '</div></div>';
      html += '<div class="field"><label>Egreso programado</label><div class="value">' + (r.egreso_horario_ref ? esc(r.egreso_horario_ref) : '<span style="color:#555;">—</span>') + '</div></div>';
      html += '</div>';

      html += '<hr style="border:none;border-top:1px solid #333;margin:1.25rem 0;">';

      html += '<div class="detail-grid">';
      html += '<div class="field"><label>Ingreso registrado</label><div class="value">' + (ing ? ing.fecha + ' ' + ing.hora : '—') + '</div></div>';
      html += '<div class="field"><label>Egreso registrado</label><div class="value">' + (egr ? egr.fecha + ' ' + egr.hora : '—') + '</div></div>';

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

    var html = '';
    filtered.forEach(function (l) {
      html += '<div class="servicio-card">';
      html += '<div class="servicio-card-header">';
      html += '<div class="servicio-card-nombre">' + esc(l.nombre) + '</div>';
      html += '<div class="servicio-card-actions">';
      html += '<button class="btn-icon" onclick="ADMIN.editarServicio(' + l.id + ')" title="Editar">✎</button>';
      html += '<button class="btn-icon" onclick="irACalendario(' + l.id + ', \'' + escAttr(l.nombre) + '\')" title="Ver calendario">📅</button>';
      html += '<button class="btn-icon btn-icon--red" onclick="ADMIN.eliminarServicio(' + l.id + ')" title="Eliminar">✕</button>';
      html += '</div></div>';

      if (l.requiere_foto) html += '<div class="servicio-card-badge">📷 Requiere foto</div>';

      var horarios = l.horarios || [];
      if (horarios.length) {
        var groups = {};
        var groupOrder = [];
        horarios.forEach(function (h) {
          var timeKey = (h.horario_inicio || '') + '|' + (h.horario_fin || '');
          if (!groups[timeKey]) { groups[timeKey] = { inicio: h.horario_inicio, fin: h.horario_fin, guardias: [], dias: [] }; groupOrder.push(timeKey); }
          if (h.guardia_nombre && groups[timeKey].guardias.indexOf(h.guardia_nombre) === -1) groups[timeKey].guardias.push(h.guardia_nombre);
          for (var d = h.dia_inicio; d <= h.dia_fin; d++) {
            if (groups[timeKey].dias.indexOf(d) === -1) groups[timeKey].dias.push(d);
          }
        });
        groupOrder.forEach(function (key) {
          var g = groups[key];
          var names = g.guardias.length > 1 ? g.guardias.join(' y ') : (g.guardias[0] || 'Sin asignar');
          var sortedDias = g.dias.sort(function (a, b) { return a - b; });
          html += '<div class="servicio-card-horario">';
          html += '<div class="servicio-card-h-time">' + (g.inicio||'??') + ' — ' + (g.fin||'??') + '</div>';
          html += '<div class="servicio-card-h-dias">' + formatDiasList(sortedDias) + '</div>';
          html += '<div class="servicio-card-h-guardia">' + esc(names) + '</div>';
          html += '</div>';
        });
      } else {
        html += '<div class="servicio-card-horario" style="color:#555;">Sin horarios asignados</div>';
      }

      html += '</div>';
    });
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
      _svLat = l.latitud || null;
      _svLng = l.longitud || null;

      var horariosHtml = '';
      var hGroups = {};
      var hGroupOrder = [];
      horarios.forEach(function (h) {
        var key = (h.horario_inicio || '') + '|' + (h.horario_fin || '');
        if (!hGroups[key]) { hGroups[key] = { ids: [], guardias: [], dias: [], horario_inicio: h.horario_inicio, horario_fin: h.horario_fin }; hGroupOrder.push(key); }
        hGroups[key].ids.push(h.id);
        for (var d = h.dia_inicio; d <= h.dia_fin; d++) {
          if (hGroups[key].dias.indexOf(d) === -1) hGroups[key].dias.push(d);
        }
        var exists = hGroups[key].guardias.some(function (g) { return g.id === h.guardia_id; });
        if (!exists && h.guardia_id) hGroups[key].guardias.push({ id: h.guardia_id, nombre: h.guardia_nombre || '' });
      });
      hGroupOrder.forEach(function (key, idx) {
        var g = hGroups[key];
        var idsStr = g.ids.length > 0 ? g.ids.join(',') : '';
        var hObj = { id: g.ids[0] || null, _ids: idsStr ? g.ids : null, _dias: g.dias, _guardias: g.guardias, guardia_id: (g.guardias[0] || {}).id || null, horario_inicio: g.horario_inicio, horario_fin: g.horario_fin, dia_inicio: Math.min.apply(null, g.dias), dia_fin: Math.max.apply(null, g.dias) };
        horariosHtml += renderHorarioForm(hObj, idx, guardias);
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
        '<div class="toggle-row"><span class="toggle-label">Requiere foto de verificación</span><label class="toggle-switch"><input type="checkbox" id="svEditRequiereFoto"' + (l.requiere_foto ? ' checked' : '') + '><span class="toggle-slider"></span></label></div>' +
        '<hr style="border:none;border-top:1px solid #333;margin:1rem 0;">' +
        '<div style="margin-bottom:0.75rem;"><span style="font-weight:500;color:#ccc;font-size:0.85rem;">Horarios por guardia</span></div>' +
        '<div id="horariosContainer">' + horariosHtml + '</div>' +
        '<div id="nuevoHorario"></div>' +
        '<button class="btn btn--sm btn--full" style="margin-top:0.75rem;" onclick="ADMIN.addHorarioForm(' + id + ')">+ Agregar horario</button>'
      );
      _servicioEditId = id;
      _svEditRequiereFoto = !!l.requiere_foto;
      var _fotoChk = $('svEditRequiereFoto');
      if (_fotoChk) _fotoChk.addEventListener('change', function () { _svEditRequiereFoto = this.checked; });
      setTimeout(function () {
        initMapPicker('svEditMap', 'svEditSearch', 'svEditCoords', l.latitud, l.longitud);
      }, 350);
    } catch (e) { showToast('Error.', 'error'); }
  };

  function renderHorarioForm(h, idx, guardias) {
    var diasList = h._dias || [];
    var diasNombres = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
    var assignedGuardias = h._guardias || guardias.filter(function (g) { return h.guardia_id === g.id; });
    var assignedNames = assignedGuardias.map(function (g) { return g.nombre; }).join(', ') || 'Sin asignar';
    var idsAttr = h._ids ? h._ids.join(',') : (h.id || '');
    var html = '<div class="horario-item" data-idx="' + idx + '" data-horario-id="' + idsAttr + '">' +
      '<div class="form-group" style="margin-bottom:0.5rem;">' +
        '<label>Guardia(s)</label>' +
        '<div class="guard-search-wrap">' +
          '<input type="text" class="guard-search-input" placeholder="Buscar guardia por nombre…" data-guardias=\'' + escAttr(JSON.stringify(guardias)) + '\'>' +
          '<div class="guard-search-dropdown"></div>' +
        '</div>' +
        '<div class="guard-tags">' +
          assignedGuardias.map(function (g) { return '<span class="guard-tag" data-guardia-id="' + g.id + '">' + esc(g.nombre) + ' <button class="tag-remove" onclick="this.parentElement.remove()">&times;</button></span>'; }).join('') +
        '</div>' +
      '</div>' +
      '<div class="form-row" style="margin-bottom:0.5rem;"><div class="form-group"><label>Desde</label><input type="time" class="input horario-inicio" value="' + (h.horario_inicio || '') + '"></div>' +
      '<div class="form-group"><label>Hasta</label><input type="time" class="input horario-fin" value="' + (h.horario_fin || '') + '"></div></div>' +
      '<div class="form-group"><label>Días</label><div class="dia-select">';
    if (diasList.length) {
      for (var d = 0; d <= 6; d++) {
        var checked = diasList.indexOf(d) !== -1;
        html += '<label' + (checked ? ' class="dia-active"' : '') + '><input type="checkbox" class="horario-dia" value="' + d + '"' + (checked ? ' checked' : '') + '> ' + diasNombres[d] + '</label>';
      }
    } else {
      html += '<label' + (h.dia_inicio <= 0 ? ' class="dia-active"' : '') + '><input type="checkbox" class="horario-dia-i" value="0"' + (h.dia_inicio <= 0 ? ' checked' : '') + '> Dom</label>' +
      diasNombres.slice(1).map(function (d, i) {
        var realIdx = i + 1;
        var checked = h.dia_inicio !== undefined && h.dia_fin !== undefined ?
          (realIdx >= h.dia_inicio && realIdx <= h.dia_fin) : false;
        return '<label' + (checked ? ' class="dia-active"' : '') + '><input type="checkbox" class="horario-dia" value="' + realIdx + '"' + (checked ? ' checked' : '') + '> ' + d + '</label>';
      }).join('');
    }
    html += '</div></div>' +
      '<button class="btn btn--sm btn--outline" style="margin-top:0.25rem;" onclick="ADMIN.eliminarHorario(\'' + idsAttr + '\')">Eliminar este horario</button></div>';
    var tmp = document.createElement('div');
    tmp.innerHTML = html;
    var labelEls = tmp.querySelectorAll('.dia-select label');
    labelEls.forEach(function (lbl) {
      var cb = lbl.querySelector('input[type="checkbox"]');
      cb.addEventListener('change', function () {
        lbl.classList.toggle('dia-active', cb.checked);
      });
    });
    setTimeout(function () {
      var realLabels = document.querySelectorAll('.horario-item[data-idx="' + idx + '"] .dia-select label');
      realLabels.forEach(function (lbl) {
        var cb = lbl.querySelector('input[type="checkbox"]');
        cb.addEventListener('change', function () {
          lbl.classList.toggle('dia-active', cb.checked);
        });
      });
      initGuardSearch(document.querySelector('.horario-item[data-idx="' + idx + '"] .guard-search-wrap'));
    }, 50);
    return html;
  }

  function initGuardSearch(wrap) {
    if (!wrap) return;
    var input = wrap.querySelector('.guard-search-input');
    var dropdown = wrap.querySelector('.guard-search-dropdown');
    var tagsContainer = wrap.parentElement.querySelector('.guard-tags');
    var allGuardias = JSON.parse(input.dataset.guardias || '[]');

    function getSelectedIds() {
      return Array.from(tagsContainer.querySelectorAll('.guard-tag')).map(function (t) { return parseInt(t.dataset.guardiaId); });
    }

    function renderDropdown(filter) {
      var selected = getSelectedIds();
      var filtered = allGuardias.filter(function (g) {
        if (selected.indexOf(g.id) !== -1) return false;
        if (!filter) return true;
        return g.nombre.toLowerCase().indexOf(filter) !== -1 || (g.dni || '').indexOf(filter) !== -1;
      });
      if (!filtered.length) {
        dropdown.classList.remove('open');
        return;
      }
      dropdown.innerHTML = filtered.map(function (g) {
        return '<div class="guard-search-option" data-id="' + g.id + '" data-name="' + escAttr(g.nombre) + '">' +
          '<span>' + esc(g.nombre) + '</span><span class="dni-tag">' + esc(g.dni || '') + '</span></div>';
      }).join('');
      dropdown.classList.add('open');
      dropdown.querySelectorAll('.guard-search-option').forEach(function (opt) {
        opt.addEventListener('click', function () {
          var id = parseInt(opt.dataset.id);
          var name = opt.dataset.name;
          if (!tagsContainer.querySelector('[data-guardia-id="' + id + '"]')) {
            var tag = document.createElement('span');
            tag.className = 'guard-tag';
            tag.dataset.guardiaId = id;
            tag.innerHTML = esc(name) + ' <button class="tag-remove" onclick="this.parentElement.remove()">&times;</button>';
            tagsContainer.appendChild(tag);
          }
          input.value = '';
          dropdown.classList.remove('open');
        });
      });
    }

    input.addEventListener('focus', function () { renderDropdown(input.value.trim().toLowerCase()); });
    input.addEventListener('input', function () { renderDropdown(input.value.trim().toLowerCase()); });
    document.addEventListener('click', function (e) {
      if (!wrap.contains(e.target)) dropdown.classList.remove('open');
    });
  }

  ADMIN.addHorarioForm = function (servicioId) {
    var existing = $('nuevoHorario');
    if (existing && existing.querySelector('.nuevo-guard-tags') && existing.querySelectorAll('.nuevo-guard-tags .guard-tag').length && existing.querySelectorAll('.nuevo-dia:checked').length) {
      ADMIN.guardarNuevoHorario(servicioId);
    }
    var container = $('nuevoHorario');
    var idx = Date.now();
    var guardias = [];
    fetch('/api/guardias').then(function (r) { return r.json(); }).then(function (d) {
      guardias = d.guardias || [];
      var searchId = 'nuevoGuardSearch_' + idx;
      container.innerHTML = '<div class="horario-item" style="border:1px solid #8B0000;">' +
        '<div style="color:#8B0000;font-size:0.75rem;margin-bottom:0.5rem;">NUEVO HORARIO</div>' +
        '<div class="form-group" style="margin-bottom:0.5rem;">' +
          '<label>Guardia(s)</label>' +
          '<div class="guard-search-wrap" id="' + searchId + '">' +
            '<input type="text" class="guard-search-input" placeholder="Buscar guardia por nombre…" data-guardias=\'' + escAttr(JSON.stringify(guardias)) + '\'>' +
            '<div class="guard-search-dropdown"></div>' +
          '</div>' +
          '<div class="guard-tags nuevo-guard-tags"></div>' +
        '</div>' +
        '<div class="form-row" style="margin-bottom:0.5rem;"><div class="form-group"><label>Desde</label><input type="time" class="input nuevo-inicio"></div>' +
        '<div class="form-group"><label>Hasta</label><input type="time" class="input nuevo-fin"></div></div>' +
        '<div class="form-group"><label>Días</label><div class="dia-select">' +
        ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'].map(function (d, i) { return '<label class="nuevo-dia-label"><input type="checkbox" class="nuevo-dia" value="' + i + '"' + (i===0||i===6?'':'') + '> ' + d + '</label>'; }).join('') +
        '</div></div>' +
        '<button class="btn btn--sm btn--outline" onclick="ADMIN.cancelarNuevoHorario()">Cancelar</button></div>';
      var nuevoLabels = container.querySelectorAll('.nuevo-dia-label');
      nuevoLabels.forEach(function (lbl) {
        var cb = lbl.querySelector('input[type="checkbox"]');
        lbl.classList.toggle('dia-active', cb.checked);
        cb.addEventListener('change', function () {
          lbl.classList.toggle('dia-active', cb.checked);
        });
      });
      initGuardSearch(document.getElementById(searchId));
    });
  };

  ADMIN.guardarNuevoHorario = function (servicioId) {
    var container = $('nuevoHorario');
    var tags = container.querySelectorAll('.nuevo-guard-tags .guard-tag');
    var guardiaIds = Array.from(tags).map(function (t) { return parseInt(t.dataset.guardiaId); });
    var inicio = container.querySelector('.nuevo-inicio').value || null;
    var fin = container.querySelector('.nuevo-fin').value || null;
    var checks = container.querySelectorAll('.nuevo-dia:checked');
    var dias = Array.from(checks).map(function (c) { return parseInt(c.value); });
    if (!dias.length || !guardiaIds.length) return;

    var idx = Date.now();
    var guardias = [];
    try {
      var input = container.querySelector('.guard-search-input');
      if (input) guardias = JSON.parse(input.dataset.guardias || '[]');
    } catch (e) {}

    var h = { id: null, guardia_id: guardiaIds[0] || null, dia_inicio: Math.min.apply(null, dias), dia_fin: Math.max.apply(null, dias), horario_inicio: inicio, horario_fin: fin };
    var html = renderHorarioForm(h, idx, guardias);
    var temp = document.createElement('div');
    temp.innerHTML = html;
    var item = temp.firstElementChild;
    if (item) {
      item.setAttribute('data-temp', '1');
      var tagContainer = item.querySelector('.guard-tags');
      if (tagContainer) {
        tagContainer.innerHTML = '';
        guardiaIds.forEach(function (gid) {
          var guardia = guardias.find(function (g) { return g.id === gid; });
          if (guardia) {
            var tg = document.createElement('span');
            tg.className = 'guard-tag';
            tg.dataset.guardiaId = gid;
            tg.innerHTML = esc(guardia.nombre) + ' <button class="tag-remove" onclick="this.parentElement.remove()">&times;</button>';
            tagContainer.appendChild(tg);
          }
        });
      }
      var diaSelect = item.querySelector('.dia-select');
      if (diaSelect) {
        diaSelect.querySelectorAll('input[type="checkbox"]').forEach(function (cb) { cb.checked = false; cb.parentElement.classList.remove('dia-active'); });
        dias.forEach(function (d) {
          var cb = diaSelect.querySelector('input[value="' + d + '"]');
          if (cb) { cb.checked = true; cb.parentElement.classList.add('dia-active'); }
        });
      }
      var delBtn = item.querySelector('.btn--outline');
      if (delBtn) delBtn.parentElement.removeChild(delBtn);
      var closeBtn = document.createElement('button');
      closeBtn.className = 'btn btn--sm btn--outline';
      closeBtn.style.marginTop = '0.25rem';
      closeBtn.textContent = 'Eliminar';
      closeBtn.onclick = function () { item.parentElement.removeChild(item); };
      item.appendChild(closeBtn);
      $('horariosContainer').appendChild(item);
      initGuardSearch(item.querySelector('.guard-search-wrap'));
    }

    container.innerHTML = '';
  };

  ADMIN.cancelarNuevoHorario = function () {
    $('nuevoHorario').innerHTML = '';
  };

  ADMIN.guardarServicio = async function (id) {
    var nombre = $('svEditNombre').value.trim();
    if (!nombre) { showToast('El nombre es obligatorio.', 'error'); return false; }

    try {
      var res = await fetch('/api/admin/locales/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre, latitud: _svLat, longitud: _svLng, requiere_foto: _svEditRequiereFoto }) });
      if (!res.ok) { showToast('Error.', 'error'); return false; }

      var items = document.querySelectorAll('#horariosContainer .horario-item[data-idx]');
      var grupos = [];
      items.forEach(function (item) {
        var hInicio = item.querySelector('.horario-inicio').value || null;
        var hFin = item.querySelector('.horario-fin').value || null;
        var checksI = item.querySelectorAll('.horario-dia-i:checked');
        var checksD = item.querySelectorAll('.horario-dia:checked');
        var allChecks = Array.from(checksI).concat(Array.from(checksD));
        var hDias = allChecks.map(function (c) { return parseInt(c.value); });
        if (!hDias.length) return;
        var tagEls = item.querySelectorAll('.guard-tags .guard-tag');
        var guardiaIds = Array.from(tagEls).map(function (t) { return parseInt(t.dataset.guardiaId); }).filter(function (x) { return !isNaN(x); });
        if (!guardiaIds.length) return;
        var ranges = daysToRanges(hDias);
        ranges.forEach(function (r) {
          grupos.push({ guardia_ids: guardiaIds.slice(), horario_inicio: hInicio, horario_fin: hFin, dia_inicio: r[0], dia_fin: r[1] });
        });
      });

      var nuevo = $('nuevoHorario');
      if (nuevo && nuevo.querySelector('.nuevo-guard-tags')) {
        var nTags = nuevo.querySelectorAll('.nuevo-guard-tags .guard-tag');
        var nGuardiaIds = Array.from(nTags).map(function (t) { return parseInt(t.dataset.guardiaId); }).filter(function (x) { return !isNaN(x); });
        var nInicio = nuevo.querySelector('.nuevo-inicio').value || null;
        var nFin = nuevo.querySelector('.nuevo-fin').value || null;
        var nChecks = nuevo.querySelectorAll('.nuevo-dia:checked');
        var nDias = Array.from(nChecks).map(function (c) { return parseInt(c.value); });
        if (nDias.length && nGuardiaIds.length) {
          var nRanges = daysToRanges(nDias);
          nRanges.forEach(function (r) {
            grupos.push({ guardia_ids: nGuardiaIds.slice(), horario_inicio: nInicio, horario_fin: nFin, dia_inicio: r[0], dia_fin: r[1] });
          });
        }
      }

      if (grupos.length) {
        await fetch('/api/admin/locales/' + id + '/horarios/batch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ grupos: grupos }) });
      }

      cargarServicios();
      return true;
    } catch (e) { console.error(e); return false; }
  };

  ADMIN.eliminarServicio = async function (id) {
    var ok = await confirmCustom('¿Eliminar este servicio definitivamente?');
    if (!ok) return;
    try {
      var res = await fetch('/api/admin/locales/' + id, { method: 'DELETE' });
      if (!res.ok) { showToast('Error.', 'error'); return; }
      showToast('Servicio eliminado.', 'success'); cargarServicios();
    } catch (e) { showToast('Error de conexión.', 'error'); }
  };

  ADMIN.eliminarHorario = async function (idsStr) {
    if (!idsStr) return;
    var ids = idsStr.split(',').map(function (x) { return parseInt(x); }).filter(function (x) { return !isNaN(x); });
    if (!ids.length) return;
    var ok = await confirmCustom('¿Eliminar este horario?');
    if (!ok) return;
    var servicioId = _servicioEditId;
    try {
      var allOk = true;
      for (var i = 0; i < ids.length; i++) {
        var res = await fetch('/api/admin/horarios/' + ids[i], { method: 'DELETE' });
        if (!res.ok) allOk = false;
      }
      if (!allOk) { showToast('Error.', 'error'); return; }
      showToast('Horario eliminado.', 'success');
      cargarServicios();
      if (servicioId) ADMIN.editarServicio(servicioId);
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

  /* ---- Batch actions ---- */

  ADMIN.completarActivo = async function (id) {
    try {
      var detRes = await fetch('/api/admin/registros/' + id);
      var detData = await detRes.json();
      if (!detData.registro) { showToast('No encontrado.', 'error'); return; }
      var r = detData.registro;

      var ref = r.egreso_horario_ref;
      var diffHtml = '';
      if (ref) {
        var now = new Date();
        var totalMin = now.getHours() * 60 + now.getMinutes();
        var parts = ref.split(':').map(Number);
        var refMin = parts[0] * 60 + parts[1];
        var diff = totalMin - refMin;
        var abs = Math.abs(diff);
        var label = diff < 0 ? 'antes' : 'despu\u00e9s';
        var cls = diff < 0 ? '#ff9800' : '#ef5350';
        diffHtml = '<p style="color:#ccc;font-size:0.85rem;margin-top:0.75rem;">Salida programada: ' + esc(ref) +
          '<br><span style="color:' + cls + ';font-weight:500;">' + abs + ' min (' + label + ')</span></p>';
      }

      var ok = await confirmCustom('', '<p style="color:#ccc;font-size:0.95rem;margin-bottom:0;">¿Finalizar este servicio activo manualmente?</p>' + diffHtml);
      if (!ok) return;

      var res = await fetch('/api/admin/registros/' + id + '/completar', { method: 'POST' });
      var data = await res.json();
      if (!res.ok) { showToast(data.error || 'Error.', 'error'); return; }
      showToast(data.message, 'success');
      cargarActivos();
      cargarRegistrosResumen();
      if ($('calServicio') && $('calServicio').value) cargarCalendario();
    } catch (e) { showToast('Error de conexión.', 'error'); }
  };

  ADMIN.eliminarSeleccionados = async function () {
    var ids = Object.keys(_selectedIds).map(Number);
    if (!ids.length) return;
    var ok = await confirmCustom('¿Eliminar ' + ids.length + ' registro(s)? Esta acción no se puede deshacer.');
    if (!ok) return;
    try {
      var res = await fetch('/api/admin/registros/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: ids })
      });
      var data = await res.json();
      if (!res.ok) { showToast(data.error || 'Error.', 'error'); return; }
      showToast(data.message, 'success');
      toggleSelectionMode();
      cargarRegistrosResumen();
      if ($('calServicio') && $('calServicio').value) cargarCalendario();
    } catch (e) { showToast('Error de conexión.', 'error'); }
  };

  /* ===== CALENDARIO ===== */

  var _calServicioId = null;
  var _calMes = new Date().getMonth() + 1;
  var _calAnio = new Date().getFullYear();
  var _calData = null;
  var _calFiltroGuardia = '';

  var _calLocales = [];

  function cargarCalendarioServicios() {
    fetch('/api/admin/locales').then(function (r) { return r.json(); }).then(function (data) {
      var sel = $('calServicio');
      if (!sel) return;
      var oldVal = sel.value;
      sel.innerHTML = '<option value="">Seleccionar servicio…</option>';
      var inp = $('calServicioBuscar');
      _calLocales = data.locales || [];
      _calLocales.forEach(function (l) {
        var opt = document.createElement('option');
        opt.value = l.id; opt.textContent = l.nombre;
        if (String(l.id) === oldVal) opt.selected = true;
        sel.appendChild(opt);
      });
      if (oldVal) {
        var match = _calLocales.find(function (l) { return String(l.id) === oldVal; });
        if (inp && match) inp.value = match.nombre;
      }
      if (sel.value) cargarCalendario();
    });
  }

  function filtrarServicios() {
    var inp = $('calServicioBuscar');
    var sug = $('calServicioSug');
    if (!inp || !sug) return;
    var q = inp.value.toLowerCase().trim();
    sug.innerHTML = '';
    if (!q) { sug.style.display = 'none'; return; }
    var matches = _calLocales.filter(function (l) { return l.nombre.toLowerCase().indexOf(q) !== -1; });
    if (!matches.length) { sug.style.display = 'none'; return; }
    sug.style.display = 'block';
    matches.forEach(function (l) {
      var d = document.createElement('div');
      d.className = 'cal-sug-item';
      d.textContent = l.nombre;
      d.onclick = function () { seleccionarServicioCal(l.id, l.nombre); };
      sug.appendChild(d);
    });
  }

  function seleccionarServicioCal(id, nombre) {
    var sel = $('calServicio');
    var inp = $('calServicioBuscar');
    var sug = $('calServicioSug');
    if (sel) sel.value = id;
    if (inp) inp.value = nombre;
    if (sug) sug.style.display = 'none';
    _calMes = new Date().getMonth() + 1;
    _calAnio = new Date().getFullYear();
    cargarCalendario();
  }

  function cambiarMes(delta) {
    _calMes += delta;
    if (_calMes > 12) { _calMes = 1; _calAnio++; }
    if (_calMes < 1) { _calMes = 12; _calAnio--; }
    cargarCalendario();
  }

  function cargarCalendario() {
    var sel = $('calServicio');
    if (!sel || !sel.value) { $('calendarioContainer').innerHTML = '<div class="empty-state">Seleccioná un servicio para ver el calendario.</div>'; return; }
    _calServicioId = parseInt(sel.value);
    fetch('/api/admin/calendario/' + _calServicioId + '?anio=' + _calAnio + '&mes=' + _calMes + '&_=' + Date.now())
      .then(function (r) { return r.json(); })
      .then(function (data) { _calData = data; _calFiltroGuardia = ''; renderCalendario(data); })
      .catch(function () { $('calendarioContainer').innerHTML = '<div class="empty-state">Error al cargar calendario.</div>'; });
  }

  function renderCalendario(data) {
    var meses = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
    function min2str(m) { var h = Math.floor(m / 60); var mm = m % 60; return h + ':' + String(mm).padStart(2,'0'); }

    var hoy = new Date();
    var hoyDia = hoy.getDate(), hoyMes = hoy.getMonth() + 1, hoyAnio = hoy.getFullYear();
    var esMesActual = (data.mes === hoyMes && data.anio === hoyAnio);
    var semanaActualIdx = -1;

    var html = '';

    // navegacion de mes
    html += '<div class="cal-header">';
    html += '<div class="cal-mes-nav"><button onclick="cambiarMes(-1)">&larr;</button></div>';
    html += '<span class="cal-mes">' + meses[data.mes - 1] + ' ' + data.anio + '</span>';
    html += '<div class="cal-mes-nav"><button onclick="cambiarMes(1)">&rarr;</button></div>';
    html += '</div>';

    // nombre del servicio
    html += '<div class="cal-name">' + esc(data.servicio.nombre) + '</div>';

    // filtro por guardia
    html += '<div class="cal-filtro"><div style="position:relative;"><input id="calFiltroGuardia" class="input" placeholder="Filtrar por guardia…" value="' + escAttr(_calFiltroGuardia) + '" style="width:180px;" autocomplete="off"><div id="sugCalGuardia" class="cal-sug"></div></div><button class="btn btn--sm btn--outline" onclick="limpiarFiltroGuardia()" style="margin-left:0.5rem;">Borrar filtros</button></div>';

    // valores editables
    html += '<div class="cal-valores">';
    html += '<div class="form-group"><label>Valor hs sueldo ($)</label><input type="number" id="calValorSueldo" class="input" step="0.01" min="0" value="' + data.valores.valor_hs_sueldo + '"></div>';
    html += '<div class="form-group"><label>Valor hs servicio ($)</label><input type="number" id="calValorServicio" class="input" step="0.01" min="0" value="' + data.valores.valor_hs_servicio + '"></div>';
    html += '</div>';

    // grilla de semanas y dias
    html += '<div class="cal-grid">';
    ['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'].forEach(function (d) { html += '<div class="cal-dow">' + d + '</div>'; });
    data.semanas.forEach(function (semana, si) {
      semana.dias.forEach(function (dia) {
        var cls = 'cal-day' + (dia.esDelMes ? ' cal-day--has' : ' cal-day--other');
        var esHoy = esMesActual && dia.numero === hoyDia;
        if (esHoy) { cls += ' cal-day--today'; semanaActualIdx = si; }
        html += '<div class="' + cls + '">';
        html += '<div class="cal-day-num">' + (dia.numero || '') + '</div>';
        (dia.registros || []).forEach(function (r) {
          html += '<div class="cal-block" onclick="ADMIN.verRegistro(' + r.id + ')" title="Ver detalle"><strong>' + esc(r.nombre) + '</strong>';
          html += '<span class="cal-hora">' + r.horaInicio + (r.horaFin ? ' - ' + r.horaFin : '') + '</span>';
          html += '</div>';
        });
        html += '</div>';
      });
    });
    html += '</div>';

    // tablas de horas
    html += '<div class="cal-tables">';

    // ---- Horas a Cobrar ----
    html += '<div class="cal-table-wrap"><h3 class="cal-table-title">Horas Semanales <span class="cal-h3-sub">Facturar al Cliente</span></h3>';
    html += '<table class="cal-tabla cal-tabla--cobrar"><thead><tr><th class="cal-th-sem">Semana</th><th class="cal-th-hs">Horas</th><th class="cal-th-monto">Monto a Cobrar</th></tr></thead><tbody>';
    var totalCobrarMin = 0;
    data.semanas.forEach(function (semana, i) {
      totalCobrarMin += semana.cobrarTotalMin;
      var monto = (semana.cobrarTotalMin / 60 * data.valores.valor_hs_servicio);
      var rowCls = (esMesActual && i === semanaActualIdx) ? ' cal-week--today' : '';
      html += '<tr class="cal-row' + rowCls + '"><td class="cal-semana">Semana <span class="cal-week-num">' + (i + 1) + '</span></td><td class="cal-hhmm">' + min2str(semana.cobrarTotalMin) + '</td><td class="cal-monto">$ ' + monto.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '</td></tr>';
    });
    var montoTotal = (totalCobrarMin / 60 * data.valores.valor_hs_servicio);
    html += '<tr class="cal-total-row"><td class="cal-semana">Total Mensual</td><td class="cal-hhmm">' + min2str(totalCobrarMin) + '</td><td class="cal-monto">$ ' + montoTotal.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '</td></tr>';
    html += '</tbody></table></div>';

    // ---- Horas a Pagar ----
    html += '<div class="cal-table-wrap"><h3 class="cal-table-title">Horas Semanales <span class="cal-h3-sub">Liquidar a Guardias</span></h3>';
    html += '<div class="cal-scroll-x"><table class="cal-tabla cal-tabla--pagar"><thead><tr><th class="cal-th-sem">Semana</th>';
    data.guardiasDelMes.forEach(function (g) {
      html += '<th><div class="cal-g-name">' + esc(g.nombre) + '</div><div class="cal-g-sub">hs / monto</div></th>';
    });
    html += '</tr></thead><tbody>';
    var totalesGuardia = {};
    data.guardiasDelMes.forEach(function (g) { totalesGuardia[g.nombre] = 0; });
    data.semanas.forEach(function (semana, i) {
      var rowCls = (esMesActual && i === semanaActualIdx) ? ' cal-week--today' : '';
      html += '<tr class="cal-row' + rowCls + '"><td class="cal-semana">Semana <span class="cal-week-num">' + (i + 1) + '</span></td>';
      data.guardiasDelMes.forEach(function (g) {
        var min = (semana.guardias[g.nombre] || {}).totalMin || 0;
        totalesGuardia[g.nombre] += min;
        if (min > 0) {
          var monto = (min / 60 * data.valores.valor_hs_sueldo);
          html += '<td><div class="cal-g-hs">' + min2str(min) + '</div><div class="cal-g-$$">$ ' + monto.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '</div></td>';
        } else {
          html += '<td class="cal-g-empty">—</td>';
        }
      });
      html += '</tr>';
    });
    // fila total
    html += '<tr class="cal-total-row"><td class="cal-semana">Total Mensual</td>';
    data.guardiasDelMes.forEach(function (g) {
      var min = totalesGuardia[g.nombre];
      if (min > 0) {
        var monto = (min / 60 * data.valores.valor_hs_sueldo);
        html += '<td><div class="cal-g-hs">' + min2str(min) + '</div><div class="cal-g-$$">$ ' + monto.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '</div></td>';
      } else {
        html += '<td class="cal-g-empty">—</td>';
      }
    });
    html += '</tr></tbody></table></div></div>';

    html += '</div>';

    $('calendarioContainer').innerHTML = html;

    // attach change handlers for valores
    $('calValorSueldo').addEventListener('change', guardarValores);
    $('calValorServicio').addEventListener('change', guardarValores);

    configurarSugerencia('calFiltroGuardia', 'sugCalGuardia', function () { return (_calData ? _calData.guardiasDelMes || [] : []).map(function (g) { return g.nombre; }); }, function (val) { _calFiltroGuardia = val; _filtroCalTimer = setTimeout(function () { if (!_calData) return; var q = val.toLowerCase().trim(); if (!q) { renderCalendario(_calData); return; } var data = JSON.parse(JSON.stringify(_calData)); data.semanas.forEach(function (s) { s.dias.forEach(function (d) { d.registros = (d.registros || []).filter(function (r) { return r.nombre.toLowerCase().indexOf(q) !== -1; }); }); s.cobrarTotalMin = 0; s.guardias = {}; s.dias.forEach(function (d) { (d.registros || []).forEach(function (r) { if (r.diffMin > 0) { s.cobrarTotalMin += r.diffMin; if (!s.guardias[r.nombre]) s.guardias[r.nombre] = { nombre: r.nombre, totalMin: 0 }; s.guardias[r.nombre].totalMin += r.diffMin; } }); }); }); renderCalendario(data); }, 300); });
  }

  function guardarValores() {
    var vs = parseFloat($('calValorSueldo').value) || 0;
    var vsServ = parseFloat($('calValorServicio').value) || 0;
    fetch('/api/admin/calendario/' + _calServicioId + '/valores', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ anio: _calAnio, mes: _calMes, valor_hs_sueldo: vs, valor_hs_servicio: vsServ })
    }).then(function (r) { return r.json(); }).then(function (data) {
      if (data.success) { /* re-render to show updated amounts */ cargarCalendario(); }
    }).catch(function () {});
  }

  function configurarSugerencia(inputId, sugId, fnItems, onSelect) {
    var inp = $(inputId), sug = $(sugId);
    if (!inp || !sug) return;
    inp.addEventListener('input', function () {
      var q = inp.value.toLowerCase().trim();
      sug.innerHTML = '';
      if (!q) { sug.style.display = 'none'; return; }
      var items = fnItems();
      var matches = items.filter(function (item) { return item.toLowerCase().indexOf(q) !== -1; });
      if (!matches.length) { sug.style.display = 'none'; return; }
      sug.style.display = 'block';
      matches.forEach(function (item) {
        var d = document.createElement('div');
        d.className = 'cal-sug-item';
        d.textContent = item;
        d.onclick = function () { inp.value = item; sug.style.display = 'none'; if (onSelect) onSelect(item); else inp.dispatchEvent(new Event('input')); sug.style.display = 'none'; };
        sug.appendChild(d);
      });
    });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter' && onSelect) onSelect(inp.value); });
    inp.addEventListener('blur', function () { setTimeout(function () { sug.style.display = 'none'; }, 200); });
  }

  window.irACalendario = function (id, nombre) {
    document.querySelectorAll('.admin-tab').forEach(function (t) { t.classList.remove('admin-tab--active'); });
    document.querySelectorAll('.admin-section').forEach(function (s) { s.classList.remove('admin-section--visible'); });
    var calTab = document.querySelector('.admin-tab[data-tab="calendario"]');
    if (calTab) calTab.classList.add('admin-tab--active');
    var calSec = $('section-calendario');
    if (calSec) calSec.classList.add('admin-section--visible');
    _calFiltroGuardia = '';
    _calMes = new Date().getMonth() + 1;
    _calAnio = new Date().getFullYear();
    cargarCalendarioServicios();
    // after servicios loaded, select the target service
    var checkLoaded = setInterval(function () {
      var sel = $('calServicio');
      var inp = $('calServicioBuscar');
      if (sel && sel.options.length > 1) {
        clearInterval(checkLoaded);
        sel.value = id;
        if (inp) inp.value = nombre;
        cargarCalendario();
      }
    }, 50);
    setTimeout(function () { clearInterval(checkLoaded); }, 5000);
  };
  window.limpiarFiltroGuardia = function () { _calFiltroGuardia = ''; if ($('calFiltroGuardia')) $('calFiltroGuardia').value = ''; if (_calData) renderCalendario(_calData); };
  window.cambiarMes = cambiarMes;
  var _filtroCalTimer = null;
  window.aplicarFiltroGuardia = function (texto) {
    _calFiltroGuardia = texto;
    if (_filtroCalTimer) clearTimeout(_filtroCalTimer);
    _filtroCalTimer = setTimeout(function () {
      if (!_calData) return;
      var q = texto.toLowerCase().trim();
      if (!q) { renderCalendario(_calData); return; }
      var data = JSON.parse(JSON.stringify(_calData));
      data.semanas.forEach(function (s) {
        s.dias.forEach(function (d) {
          d.registros = (d.registros || []).filter(function (r) { return r.nombre.toLowerCase().indexOf(q) !== -1; });
        });
        s.cobrarTotalMin = 0;
        s.guardias = {};
        s.dias.forEach(function (d) {
          (d.registros || []).forEach(function (r) {
            if (r.diffMin > 0) {
              s.cobrarTotalMin += r.diffMin;
              if (!s.guardias[r.nombre]) s.guardias[r.nombre] = { nombre: r.nombre, totalMin: 0 };
              s.guardias[r.nombre].totalMin += r.diffMin;
            }
          });
        });
      });
      renderCalendario(data);
    }, 300);
  };

  /* ---- Init ---- */
  document.addEventListener('DOMContentLoaded', async function () {
    await checkAuth();
    initTabs();

    $('searchUsuarios').addEventListener('input', debounce(renderUsuarios));
    $('searchActivos').addEventListener('input', debounce(renderActivos));
    var fs = $('filtroRegServicio'); if (fs) { fs.addEventListener('input', debounce(renderRegistros, 150)); configurarSugerencia('filtroRegServicio', 'sugRegServicio', function () { var s = {}; (_registrosData || []).forEach(function (r) { if (r.servicio) s[r.servicio] = true; }); return Object.keys(s).sort(); }); }
    var fg = $('filtroRegGuardia'); if (fg) { fg.addEventListener('input', debounce(renderRegistros, 150)); configurarSugerencia('filtroRegGuardia', 'sugRegGuardia', function () { var s = {}; (_registrosData || []).forEach(function (r) { if (r.nombre) s[r.nombre] = true; }); return Object.keys(s).sort(); }); }
    $('searchServicios').addEventListener('input', debounce(renderServicios));

    cargarUsuarios();
    $('btnLogout').addEventListener('click', logout);

    var limpiarReg = $('btnLimpiarFiltrosReg');
    if (limpiarReg) limpiarReg.addEventListener('click', function () { $('filtroRegServicio').value = ''; $('filtroRegGuardia').value = ''; renderRegistros(); });


    var selBtn = $('btnSeleccionarRegistros');
    var cancelBtn = $('btnCancelarSeleccion');
    var elimBtn = $('btnEliminarSeleccionados');
    if (selBtn) selBtn.addEventListener('click', toggleSelectionMode);
    if (cancelBtn) cancelBtn.addEventListener('click', toggleSelectionMode);
    if (elimBtn) elimBtn.addEventListener('click', ADMIN.eliminarSeleccionados);

    var calSel = $('calServicio');
    if (calSel) calSel.addEventListener('change', function () { _calMes = new Date().getMonth() + 1; _calAnio = new Date().getFullYear(); cargarCalendario(); });
    var calBuscar = $('calServicioBuscar');
    if (calBuscar) calBuscar.addEventListener('input', debounce(filtrarServicios, 150));
    if (calBuscar) calBuscar.addEventListener('blur', function () { setTimeout(function () { var s = $('calServicioSug'); if (s) s.style.display = 'none'; }, 200); });
  });
})();