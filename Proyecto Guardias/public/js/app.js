(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  var nombre       = $('nombre');
  var dni          = $('dni');
  var btnLocation  = $('btnLocation');
  var coordsInfo   = $('coordsInfo');
  var btnCamera    = $('btnCamera');
  var btnCapture   = $('btnCapture');
  var btnRetake    = $('btnRetake');
  var video        = $('video');
  var photoPreview = $('photoPreview');
  var placeholder  = $('cameraPlaceholder');
  var servicio     = $('servicio');
  var servicioGroup = $('servicioGroup');
  var btnSubmit    = $('btnSubmit');
  var btnLogout    = $('btnLogout');
  var toast        = $('toast');
  var locationSec  = $('locationSection');
  var cameraSec    = $('cameraSection');
  var registroTipoInfo = $('registroTipoInfo');
  var themeSwitch  = $('themeSwitch');
  var confirmOverlay = $('confirmOverlay');
  var confirmContent = $('confirmContent');
  var horarioSection = $('horarioSection');
  var horarioOptions = $('horarioOptions');
  var registroCard   = $('registroCard');

  var map, marker;
  var selectedHorarioId = null;
  var selectedHorarioRef = null;
  var selectedHorarioLabel = null;
  var _activeHorarioId = null;
  var currentLat = null, currentLng = null;
  var mediaStream = null;
  var capturedDataURL = null;
  var cameraOpen = false;
  var locationObtained = false;

  /* ---- Offline queue ---- */

  var OFFLINE_KEY = 'west_offline_queue';
  var onlineStatus = navigator.onLine;

  function getOfflineQueue() {
    try { return JSON.parse(localStorage.getItem(OFFLINE_KEY)) || []; } catch (e) { return []; }
  }

  function saveOfflineQueue(queue) {
    localStorage.setItem(OFFLINE_KEY, JSON.stringify(queue));
  }

  function addToOfflineQueue(data) {
    var q = getOfflineQueue();
    q.push({ data: data, timestamp: new Date().toISOString() });
    saveOfflineQueue(q);
    updateOfflineBadge();
  }

  function removeFromOfflineQueue(index) {
    var q = getOfflineQueue();
    q.splice(index, 1);
    saveOfflineQueue(q);
    updateOfflineBadge();
  }

  function updateOfflineBadge() {
    var badge = $('offlineBadge');
    var q = getOfflineQueue();
    if (!navigator.onLine || q.length > 0) {
      if (!badge) {
        badge = document.createElement('div');
        badge.id = 'offlineBadge';
        document.body.appendChild(badge);
      }
      if (!navigator.onLine) {
        badge.textContent = 'Sin conexión' + (q.length ? ' (' + q.length + ' pendiente' + (q.length > 1 ? 's' : '') + ')' : '');
        badge.className = 'offline-badge offline-badge--offline';
      } else {
        badge.textContent = q.length + ' registro' + (q.length > 1 ? 's' : '') + ' pendiente' + (q.length > 1 ? 's' : '') + ' de sincronización';
        badge.className = 'offline-badge offline-badge--pending';
        badge.style.cursor = 'pointer';
        badge.title = 'Haz clic para sincronizar';
        badge.onclick = syncOfflineQueue;
      }
    } else {
      if (badge) badge.remove();
    }
  }

  async function syncOfflineQueue() {
    var q = getOfflineQueue();
    if (!q.length) { updateOfflineBadge(); return; }
    var ok = 0, fail = 0;
    for (var i = q.length - 1; i >= 0; i--) {
      try {
        var res = await fetch('/api/guardias', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(q[i].data)
        });
        if (res.ok) { removeFromOfflineQueue(i); ok++; }
        else { fail++; }
      } catch (e) { fail++; }
    }
    if (ok > 0) showToast(ok + ' registro' + (ok > 1 ? 's' : '') + ' sincronizado' + (ok > 1 ? 's' : '') + '.', 'success');
    if (fail > 0) showToast(fail + ' no pudieron sincronizar.', 'error');
    updateOfflineBadge();
  }

  window.addEventListener('online', function () {
    onlineStatus = true;
    updateOfflineBadge();
    syncOfflineQueue();
  });
  window.addEventListener('offline', function () {
    onlineStatus = false;
    updateOfflineBadge();
  });

  /* ---- Auth check ---- */

  async function checkAuth() {
    try {
      var res = await fetch('/api/me');
      if (!res.ok) {
        window.location.href = 'login.html';
        return;
      }
      var data = await res.json();
      nombre.value = data.user.nombre;
      dni.value = data.user.dni;
    } catch (e) {
      window.location.href = 'login.html';
    }
  }

  /* ---- Toast ---- */

  var toastTimer = null;

  function showToast(msg, type) {
    toast.textContent = msg;
    toast.className = 'toast';
    if (type) toast.classList.add('toast--' + type);
    toast.classList.add('toast--visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toast.classList.remove('toast--visible');
    }, 4000);
  }

  /* ---- Logout ---- */

  async function logout() {
    try {
      await fetch('/api/logout', { method: 'POST' });
    } catch (e) {}
    window.location.href = 'login.html';
  }

  var _fotoRequerida = true;
  var _tipoActual = 'ingreso';
  var _activeServicioNombre = null;

  /* ---- Load assigned services ---- */

  async function loadLocales() {
    try {
      var res = await fetch('/api/mis-servicios');
      var data = await res.json();
      if (data.locales && data.locales.length) {
        servicio.innerHTML = '<option value="">— Seleccionar —</option>';
        data.locales.forEach(function (l) {
          var opt = document.createElement('option');
          opt.value = l.nombre;
          opt.textContent = l.nombre;
          opt.dataset.requiereFoto = l.requiere_foto ? '1' : '0';
          servicio.appendChild(opt);
        });
      } else {
        servicio.innerHTML = '<option value="">— Sin servicios asignados —</option>';
      }
    } catch (e) {}
  }

  function updateFotoRequerida() {
    var opt = servicio.options[servicio.selectedIndex];
    _fotoRequerida = opt && opt.dataset && opt.dataset.requiereFoto === '1';
    if (_fotoRequerida) cameraSec.classList.remove('hidden');
    else { cameraSec.classList.add('hidden'); capturedDataURL = null; if (cameraOpen) closeCamera(); }
  }

  /* ---- Leaflet Map ---- */

  function initMap() {
    var el = document.getElementById('map');
    if (!el) return;
    map = L.map(el, { zoomControl: true, attributionControl: false }).setView([-32.88971, -68.844638], 13);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Esri' }).addTo(map);
  }

  /* ---- Location ---- */

  function getLocation() {
    if (!navigator.geolocation) {
      showToast('La geolocalización no está disponible en este navegador.', 'error');
      return;
    }

    btnLocation.disabled = true;
    btnLocation.innerHTML = '<span class="loading-spinner"></span> Obteniendo ubicación…';

    navigator.geolocation.getCurrentPosition(
      function (pos) {
        currentLat = pos.coords.latitude;
        currentLng = pos.coords.longitude;
        locationObtained = true;

        coordsInfo.textContent =
          'Lat: ' + currentLat.toFixed(6) + '  ·  Lng: ' + currentLng.toFixed(6);

        var posLatLng = [currentLat, currentLng];

        if (marker) {
          marker.setLatLng(posLatLng);
        } else {
          marker = L.marker(posLatLng, { title: 'Ubicaci\u00f3n actual' }).addTo(map);
        }

        map.setView(posLatLng, 16);

        btnLocation.disabled = false;
        btnLocation.textContent = 'Actualizar Ubicación';
        showToast('Ubicación obtenida correctamente.', 'success');
      },
      function (err) {
        btnLocation.disabled = false;
        btnLocation.textContent = 'Obtener Ubicación Actual';

        var msg = 'No se pudo obtener la ubicación.';
        if (err.code === 1) msg = 'Permiso de ubicación denegado. Activá el GPS y aceptá el permiso.';
        else if (err.code === 2) msg = 'Señal de GPS no disponible. Intentá de nuevo en exteriores.';
        else if (err.code === 3) msg = 'La solicitud de ubicación expiró. Intentá de nuevo.';
        showToast(msg, 'error');
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }

  /* ---- Camera ---- */

  function openCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast('La cámara no está disponible en este navegador.', 'error');
      return;
    }

    btnCamera.disabled = true;
    btnCamera.textContent = 'Iniciando…';

    navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 960 } },
      audio: false
    })
    .then(function (stream) {
      mediaStream = stream;
      cameraOpen = true;
      video.srcObject = stream;
      video.style.display = 'block';
      placeholder.style.display = 'none';
      if (photoPreview.style.display !== 'none' && photoPreview.style.display !== '') {
        photoPreview.style.display = 'none';
      }

      btnCamera.textContent = 'Cerrar Cámara';
      btnCamera.disabled = false;
      btnCamera.classList.add('btn--outline');
      btnCapture.style.display = 'inline-flex';
      btnRetake.style.display = 'none';
      showToast('Cámara activada. Tomá tu foto de prueba.', 'success');
    })
    .catch(function (err) {
      btnCamera.textContent = 'Abrir Cámara';
      btnCamera.disabled = false;
      var msg = 'No se pudo acceder a la cámara.';
      if (err.name === 'NotAllowedError') msg = 'Permiso de cámara denegado. Aceptá el permiso para continuar.';
      else if (err.name === 'NotFoundError') msg = 'No se encontró ninguna cámara en este dispositivo.';
      showToast(msg, 'error');
    });
  }

  function capturePhoto() {
    if (!cameraOpen || !mediaStream) {
      showToast('Primero abrí la cámara.', 'error');
      return;
    }

    var canvas = document.createElement('canvas');
    var w = video.videoWidth || 1280;
    var h = video.videoHeight || 960;
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, w, h);
    capturedDataURL = canvas.toDataURL('image/jpeg', 0.92);

    video.style.display = 'none';
    photoPreview.src = capturedDataURL;
    photoPreview.style.display = 'block';
    placeholder.style.display = 'none';

    btnCapture.style.display = 'none';
    btnRetake.style.display = 'inline-flex';
    showToast('Foto capturada correctamente.', 'success');
  }

  function retakePhoto() {
    capturedDataURL = null;
    photoPreview.style.display = 'none';
    photoPreview.src = '';
    video.style.display = 'block';
    btnRetake.style.display = 'none';
    btnCapture.style.display = 'inline-flex';
  }

  function closeCamera() {
    if (mediaStream) {
      mediaStream.getTracks().forEach(function (t) { t.stop(); });
      mediaStream = null;
    }
    cameraOpen = false;
    video.srcObject = null;
    video.style.display = 'none';
    btnCamera.textContent = 'Abrir Cámara';
    btnCamera.classList.remove('btn--outline');
    btnCapture.style.display = 'none';
    btnRetake.style.display = 'none';

    if (capturedDataURL && photoPreview.style.display !== 'none') {
      placeholder.style.display = 'none';
    } else if (!capturedDataURL) {
      placeholder.style.display = 'block';
      photoPreview.style.display = 'none';
    }
  }

  function toggleCamera() {
    if (cameraOpen) closeCamera();
    else openCamera();
  }

  /* ---- Auto-detect tipo based on active service ---- */

  async function checkActiveService() {
    try {
      var res = await fetch('/api/mi-activo');
      var data = await res.json();
      if (data.activo) {
        _tipoActual = 'egreso';
        _activeHorarioId = data.activo.horario_id;
        _activeServicioNombre = data.activo.servicio;
        var ts = new Date(data.activo.timestamp.replace(' ', 'T') + '-03:00');
        var hora = ts.toLocaleString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
        var fecha = ts.toLocaleDateString('es-AR');
        registroTipoInfo.className = 'active-service-info';
        registroTipoInfo.innerHTML =
          '<div class="svc-label">&#x25CF; En curso</div>' +
          '<div class="svc-name">' + escHtml(_activeServicioNombre) + '</div>' +
          '<div class="svc-time">Ingreso: ' + fecha + ' ' + hora + '</div>' +
          '<div class="svc-time" style="margin-top:6px;font-weight:500;">Va a registrar un Egreso</div>';
        servicio.value = _activeServicioNombre;
        registroCard.classList.add('hidden');
        btnSubmit.textContent = 'Registrar Egreso';
      } else {
        _tipoActual = 'ingreso';
        _activeServicioNombre = null;
        servicio.value = '';
        registroCard.classList.remove('hidden');
        servicioGroup.classList.remove('hidden');
        horarioSection.classList.add('hidden');
        registroTipoInfo.className = 'active-service-info';
        registroTipoInfo.innerHTML =
          '<div class="svc-label">&#x25CF; Nuevo registro</div>' +
          '<div class="svc-name" style="font-size:0.9rem;color:#999;">Va a registrar un Ingreso</div>';
        btnSubmit.textContent = 'Registrar Ingreso';
      }
      updateFotoRequerida();
    } catch (e) {
      registroTipoInfo.innerHTML = '<p style="color:#999;">Error al verificar servicio activo.</p>';
    }
  }

  servicio.addEventListener('change', function () {
    updateFotoRequerida();
    if (_tipoActual === 'ingreso' && servicio.value) {
      loadHorarios(servicio.value);
    } else {
      horarioSection.classList.add('hidden');
    }
  });

  async function loadHorarios(svcNombre) {
    selectedHorarioId = null;
    selectedHorarioRef = null;
    selectedHorarioLabel = null;
    try {
      var res = await fetch('/api/servicio/' + encodeURIComponent(svcNombre) + '/horarios');
      var data = await res.json();
      if (data.horarios && data.horarios.length) {
        var dias = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
        horarioOptions.innerHTML = data.horarios.map(function (h) {
          var lleno = h.registrados >= h.capacidad;
          var cupo = h.registrados + '/' + h.capacidad;
          var diasNombres = [];
          for (var di = h.dia_inicio; di <= h.dia_fin; di++) diasNombres.push(dias[di]);
          var diasStr = diasNombres.join(', ');
          return '<label class="horario-option' + (lleno ? ' horario-option--lleno' : '') + '" data-horario-id="' + h.id + '" data-ref-inicio="' + h.horario_inicio + '" data-ref-fin="' + h.horario_fin + '">' +
            '<input type="radio" name="horario" value="' + h.id + '"' + (lleno ? ' disabled' : '') + '>' +
            '<span class="horario-time">' + h.horario_inicio + ' — ' + h.horario_fin + '</span>' +
            '<span class="horario-days">' + diasStr + '</span>' +
            '<span class="horario-cupo">' + cupo + (lleno ? ' Completo' : ' disponibles') + '</span></label>';
        }).join('');
        horarioSection.classList.remove('hidden');
      } else {
        horarioOptions.innerHTML = '<p style="color:#999;font-size:0.85rem;">No hay turnos disponibles para hoy.</p>';
        horarioSection.classList.remove('hidden');
      }
    } catch (e) { horarioSection.classList.add('hidden'); }
  }

  horarioOptions.addEventListener('change', function (e) {
    if (e.target.name === 'horario' && e.target.checked) {
      var lbl = e.target.closest('.horario-option');
      if (!lbl) return;
      selectedHorarioId = parseInt(lbl.dataset.horarioId);
      selectedHorarioRef = _tipoActual === 'ingreso' ? lbl.dataset.refInicio : lbl.dataset.refFin;
      selectedHorarioLabel = lbl.dataset.refInicio + ' — ' + lbl.dataset.refFin;
    }
  });

  /* ---- Confirmation modal ---- */

  function escHtml(s) {
    if (!s) return '';
    return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  function openConfirmModal(html) {
    confirmContent.innerHTML = html;
    confirmOverlay.classList.add('modal-overlay--visible');
  }

  function closeConfirmModal() {
    confirmOverlay.classList.remove('modal-overlay--visible');
  }

  confirmOverlay.addEventListener('click', function (e) {
    if (e.target === confirmOverlay) closeConfirmModal();
  });

  function formatDiff(diffMinutos) {
    if (diffMinutos === null || diffMinutos === undefined) return { text: '—', cls: '' };
    var abs = Math.abs(diffMinutos);
    var prefix = diffMinutos > 0 ? '+' : '-';
    var label = diffMinutos < 0 ? 'antes' : 'despu\u00e9s';
    var cls = diffMinutos > 0 ? 'confirm-diff--err' : 'confirm-diff--warn';
    return { text: prefix + abs + ' min (' + label + ')', cls: cls };
  }

  async function handleSubmit() {
    var name  = nombre.value.trim();
    var doc   = dni.value.trim();
    var svc   = _tipoActual === 'egreso' ? _activeServicioNombre : servicio.value;
    var tp    = _tipoActual;
    var hasPhoto = capturedDataURL !== null;
    var hasLocation = locationObtained;

    if (!name)  { showToast('Completá el nombre del guardia.', 'error'); return; }
    if (!doc)   { showToast('Completá el DNI del guardia.', 'error'); return; }
    if (tp === 'ingreso' && !svc) { showToast('Seleccioná el servicio correspondiente.', 'error'); return; }
    if (tp === 'ingreso' && !selectedHorarioId) { showToast('Seleccioná el turno al que ingresás.', 'error'); return; }
    if (!hasLocation) { showToast('Primero obtené tu ubicación actual.', 'error'); return; }
    if (_fotoRequerida && !hasPhoto) { showToast('Primero tomá la foto de prueba.', 'error'); return; }

    btnSubmit.disabled = true;
    btnSubmit.textContent = 'Verificando…';

    try {
      var hid = tp === 'ingreso' ? selectedHorarioId : _activeHorarioId;
      var horarioRes = await fetch('/api/verificar-horario?servicio=' + encodeURIComponent(svc) + '&tipo=' + tp + (hid ? '&horario_id=' + hid : ''));
      var horarioData = await horarioRes.json();
      var hh = horarioData.horario;

      var now = new Date();
      var nowFull = now.toLocaleString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
      var nowDate = now.toLocaleDateString('es-AR');

      var diff = hh ? hh.diff : null;
      if (diff === null || diff === undefined) {
        var ref = tp === 'ingreso' ? selectedHorarioRef : (hh ? hh.fin : null);
        if (ref) {
          var parts = ref.split(':').map(Number);
          if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
            diff = now.getHours() * 60 + now.getMinutes() - (parts[0] * 60 + parts[1]);
          }
        }
      }
      var diffInfo = formatDiff(diff);
      var refLabel = hh ? hh.inicio + ' — ' + hh.fin : null;

      if (tp === 'ingreso' && diff < -90) {
        btnSubmit.disabled = false;
        btnSubmit.textContent = 'Registrar Ingreso';
        showToast('Faltan más de 90 minutos para el inicio del turno (' + (hh ? hh.inicio : '') + ').', 'error');
        return;
      }

      confirmContent.innerHTML =
        '<button class="modal-close" onclick="APP.confirmarCerrar()">&times;</button>' +
        '<h2>Confirmar ' + (tp === 'ingreso' ? 'Ingreso' : 'Egreso') + '</h2>' +
        '<table class="confirm-table">' +
        '<tr><td>Tipo</td><td>' + (tp === 'ingreso' ? 'Ingreso' : 'Egreso') + '</td></tr>' +
        '<tr><td>Servicio</td><td>' + escHtml(svc) + '</td></tr>' +
        '<tr><td>Fecha</td><td>' + nowDate + '</td></tr>' +
        '<tr><td>Hora actual</td><td>' + nowFull + '</td></tr>' +
        (refLabel ? '<tr><td>Turno</td><td>' + escHtml(refLabel) + '</td></tr>' : '') +
        (diff !== null && diff !== undefined ? '<tr><td>Diferencia</td><td><span class="confirm-diff ' + diffInfo.cls + '">' + diffInfo.text + '</span></td></tr>' : '') +
        '</table>' +
        '<div class="confirm-actions">' +
        '<button class="btn btn--outline" onclick="APP.confirmarCerrar()">Cancelar</button>' +
        '<button class="btn" onclick="APP.confirmarEnviar(\'' + escHtml(name) + '\',\'' + escHtml(doc) + '\',\'' + escHtml(svc) + '\',\'' + tp + '\',' + (selectedHorarioId || 0) + ')">Confirmar</button>' +
        '</div>';

      confirmOverlay.classList.add('modal-overlay--visible');
      btnSubmit.disabled = false;
      btnSubmit.textContent = 'Registrar ' + (_tipoActual === 'ingreso' ? 'Ingreso' : 'Egreso');
    } catch (e) {
      showToast('Error al verificar horario.', 'error');
      btnSubmit.disabled = false;
      btnSubmit.textContent = 'Registrar ' + (_tipoActual === 'ingreso' ? 'Ingreso' : 'Egreso');
    }
  }

  window.APP = {};
  APP.confirmarCerrar = closeConfirmModal;

  APP.confirmarEnviar = async function (name, doc, svc, tp, horarioId) {
    closeConfirmModal();
    btnSubmit.disabled = true;
    btnSubmit.textContent = 'Guardando…';
    try {
      var body = {
        nombre: name,
        dni: doc,
        latitud: currentLat,
        longitud: currentLng,
        foto: _fotoRequerida ? capturedDataURL : null,
        servicio: svc,
        tipo: tp
      };
      if (horarioId) body.horario_id = horarioId;

      if (!navigator.onLine) {
        addToOfflineQueue(body);
        showToast('Sin conexión. El registro se guardó y se sincronizará automáticamente.', 'success');
        resetForm();
        btnSubmit.disabled = false;
        btnSubmit.textContent = 'Registrar ' + (_tipoActual === 'ingreso' ? 'Ingreso' : 'Egreso');
        return;
      }

      var res = await fetch('/api/guardias', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });

      var data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Error al guardar el registro.', 'error');
        btnSubmit.disabled = false;
        btnSubmit.textContent = 'Registrar ' + (_tipoActual === 'ingreso' ? 'Ingreso' : 'Egreso');
        return;
      }

      showToast('Registro completado con éxito.', 'success');
      resetForm();
      btnSubmit.disabled = false;
      btnSubmit.textContent = 'Registrar ' + (_tipoActual === 'ingreso' ? 'Ingreso' : 'Egreso');
    } catch (e) {
      // if offline, queue it
      if (!navigator.onLine) {
        addToOfflineQueue(body);
        showToast('Sin conexión. El registro se guardó y se sincronizará automáticamente.', 'success');
        resetForm();
      } else {
        showToast('Error de conexión con el servidor.', 'error');
      }
      btnSubmit.disabled = false;
      btnSubmit.textContent = 'Registrar ' + (_tipoActual === 'ingreso' ? 'Ingreso' : 'Egreso');
    }
  };

  function resetForm() {
    if (marker) { map.removeLayer(marker); marker = null; }
    map.setView([-32.88971, -68.844638], 13);
    currentLat = null;
    currentLng = null;
    locationObtained = false;
    coordsInfo.textContent = 'Presioná el botón para obtener tu ubicación actual.';
    btnLocation.textContent = 'Obtener Ubicación Actual';

    closeCamera();
    capturedDataURL = null;
    photoPreview.src = '';
    photoPreview.style.display = 'none';
    placeholder.style.display = 'block';
    servicio.value = '';
    servicio.disabled = false;
    selectedHorarioId = null;
    selectedHorarioRef = null;
    selectedHorarioLabel = null;
    horarioSection.classList.add('hidden');
    locationSec.classList.remove('hidden');
    cameraSec.classList.remove('hidden');
    checkActiveService();
  }

  /* ---- Cleanup ---- */

  function cleanup() {
    if (mediaStream) {
      mediaStream.getTracks().forEach(function (t) { t.stop(); });
    }
  }

  window.addEventListener('beforeunload', cleanup);
  window.addEventListener('pagehide', cleanup);

  /* ---- Events ---- */

  btnLocation.addEventListener('click', getLocation);
  btnCamera.addEventListener('click', toggleCamera);
  btnCapture.addEventListener('click', capturePhoto);
  btnRetake.addEventListener('click', retakePhoto);
  btnSubmit.addEventListener('click', handleSubmit);
  btnLogout.addEventListener('click', logout);

  /* ---- Theme toggle ---- */

  var savedTheme = localStorage.getItem('theme') || 'dark';
  if (savedTheme === 'light') { document.documentElement.setAttribute('data-theme', 'light'); themeSwitch.checked = true; }
  themeSwitch.addEventListener('change', function () {
    if (this.checked) { document.documentElement.setAttribute('data-theme', 'light'); localStorage.setItem('theme', 'light'); }
    else { document.documentElement.removeAttribute('data-theme'); localStorage.setItem('theme', 'dark'); }
  });

  /* ---- Notificaciones ---- */

  async function cargarNotificaciones() {
    try {
      var res = await fetch('/api/notificaciones');
      var data = await res.json();
      if (!data.notificaciones || !data.notificaciones.length) return;
      var html = '<div class="notif-list">';
      data.notificaciones.forEach(function (n) {
        html += '<div class="notif-item"><span class="notif-msg">' + n.mensaje + '</span><span class="notif-date">' + n.created_at + '</span></div>';
      });
      html += '</div>';
      var overlay = document.createElement('div');
      overlay.className = 'modal-overlay';
      overlay.style.display = 'flex';
      overlay.innerHTML =
        '<div class="modal" style="max-width:420px;">' +
        '<button class="modal-close" onclick="this.closest(\'.modal-overlay\').remove()">&times;</button>' +
        '<h2 style="margin-bottom:0.5rem;">Notificaciones</h2>' +
        '<p style="color:#888;font-size:0.85rem;margin-bottom:1rem;">Tienes ' + data.notificaciones.length + ' notificaci' + (data.notificaciones.length === 1 ? 'ón' : 'ones') + ' nuevas</p>' +
        html +
        '<button class="btn btn--full cerrar-notif-btn" style="margin-top:1rem;">Cerrar</button>' +
        '</div>';
      document.body.appendChild(overlay);
      overlay.querySelector('.cerrar-notif-btn').addEventListener('click', function () { overlay.remove(); });
      overlay.addEventListener('click', function (e) { if (e.target === overlay) overlay.remove(); });
      // mark as read
      await fetch('/api/notificaciones/leidas', { method: 'POST' });
    } catch (e) {}
  }

  /* ---- Init ---- */

  document.addEventListener('DOMContentLoaded', async function () {
    await checkAuth();
    await loadLocales();
    await checkActiveService();
    initMap();
    cargarNotificaciones();
  });
})();
