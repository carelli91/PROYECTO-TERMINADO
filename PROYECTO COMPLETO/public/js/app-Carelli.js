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
  var btnSubmit    = $('btnSubmit');
  var btnLogout    = $('btnLogout');
  var toast        = $('toast');
  var locationSec  = $('locationSection');
  var cameraSec    = $('cameraSection');
  var confirmOverlay = $('confirmOverlay');
  var confirmContent = $('confirmContent');
  var horarioSection = $('horarioSection');
  var horarioOptions = $('horarioOptions');
  var tipoInfo     = $('tipoInfo');
  var tipoInfoText = $('tipoInfoText');
  var tipoInfoDetail = $('tipoInfoDetail');
  var tipoInfoIcon = $('tipoInfoIcon');
  var servicioSection = $('servicioSection');
  var registroCard = $('registroCard');
  var themeToggle  = $('themeToggle');

  var map, marker;
  var _tipoActual = null;
  var _fotoRequerida = true;
  var selectedHorarioId = null;
  var selectedHorarioRef = null;
  var selectedHorarioLabel = null;
  var _activeHorarioId = null;
  var currentLat = null, currentLng = null;
  var mediaStream = null;
  var capturedDataURL = null;
  var cameraOpen = false;
  var locationObtained = false;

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
          servicio.appendChild(opt);
        });
      } else {
        servicio.innerHTML = '<option value="">— Sin servicios asignados —</option>';
      }
    } catch (e) {}
  }

  /* ---- Leaflet Map ---- */

  function initMap() {
    var el = document.getElementById('map');
    if (!el) return;
    map = L.map(el, { zoomControl: true, attributionControl: false }).setView([-32.8897, -68.8440], 14);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Esri' }).addTo(map);
  }

  /* ---- Location ---- */

  function getLocation() {
    if (!navigator.geolocation) {
      showToast('La geolocalización no está disponible en este navegador.', 'error');
      return;
    }
    if (!map) {
      showToast('El mapa no está listo. Recargá la página.', 'error');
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

        map.invalidateSize();
        map.setView(posLatLng, 17, { animate: true });

        btnLocation.disabled = false;
        btnLocation.textContent = 'Actualizar Ubicación';
        showToast('Ubicación obtenida correctamente.', 'success');
      },
      function (err) {
        btnLocation.disabled = false;
        btnLocation.textContent = 'Obtener Ubicación Actual';
        coordsInfo.textContent = 'No se pudo obtener la ubicación. Verificá que el GPS esté activado.';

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

  /* ---- Auto-detect ingreso/egreso ---- */

  async function detectarTipo() {
    try {
      var res = await fetch('/api/mi-activo');
      var data = await res.json();

      if (data.activo) {
        _tipoActual = 'egreso';
        _activeHorarioId = data.activo.horario_id;
        var ts = new Date(data.activo.timestamp.replace(' ', 'T') + '-03:00');
        var hora = ts.toLocaleString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
        var fecha = ts.toLocaleDateString('es-AR');

        tipoInfo.className = 'tipo-info tipo-info--egreso';
        tipoInfoIcon.textContent = '✓';
        tipoInfoText.innerHTML = 'Vas a registrar un <strong>EGRESO</strong>';
        tipoInfoDetail.innerHTML =
          '<div style="margin-top:0.4rem;border-top:1px solid rgba(46,125,50,0.3);padding-top:0.4rem;">' +
          '<strong style="color:var(--text-primary);">' + escHtml(data.activo.servicio) + '</strong><br>' +
          '<span style="font-size:0.75rem;">Ingreso: ' + fecha + ' ' + hora + '</span></div>';

        servicioSection.classList.add('hidden');
        horarioSection.classList.add('hidden');
        registroCard.classList.add('hidden');
        servicio.value = data.activo.servicio;
        servicio.disabled = true;
        btnSubmit.textContent = 'Registrar Egreso';
        if (servicio.value) checkFotoRequerida(servicio.value);
      } else {
        _tipoActual = 'ingreso';

        tipoInfo.className = 'tipo-info tipo-info--egreso';
        tipoInfoIcon.textContent = '●';
        tipoInfoText.innerHTML = 'Vas a registrar un <strong>INGRESO</strong>';
        tipoInfoDetail.innerHTML = 'Seleccioná el servicio y turno correspondiente.';

        registroCard.classList.remove('hidden');
        servicioSection.classList.remove('hidden');
        servicio.disabled = false;
        _fotoRequerida = true;
        cameraSec.classList.remove('hidden');
        btnSubmit.textContent = 'Registrar Ingreso';
      }
    } catch (e) {
      _tipoActual = 'ingreso';
      tipoInfo.className = 'tipo-info tipo-info--egreso';
      tipoInfoIcon.textContent = '●';
      tipoInfoText.innerHTML = 'Vas a registrar un <strong>INGRESO</strong>';
      tipoInfoDetail.textContent = '';
      servicioSection.classList.remove('hidden');
    }
  }

  servicio.addEventListener('change', function () {
    if (_tipoActual === 'ingreso' && servicio.value) {
      loadHorarios(servicio.value);
      checkFotoRequerida(servicio.value);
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
        var seen = {};
        data.horarios = data.horarios.filter(function (h) {
          var key = h.horario_inicio + '|' + h.horario_fin + '|' + h.dia_inicio + '|' + h.dia_fin;
          if (seen[key]) return false;
          seen[key] = true;
          return true;
        });
        function formatDiasStr(ds) { if (!ds) return ''; var dd = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb']; var a = ds.split(',').map(Number).sort(function(x,y){return x-y;}); if (a.length<2) return a.length ? dd[a[0]] : ''; var c = true; for (var i=1;i<a.length;i++) if(a[i]!==a[i-1]+1){c=false;break;} return c ? dd[a[0]]+' a '+dd[a[a.length-1]] : a.map(function(n){return dd[n];}).join(', '); }
        horarioOptions.innerHTML = data.horarios.map(function (h) {
          var diasStr = formatDiasStr(h.dias);
          return '<label class="horario-option" data-horario-id="' + h.id + '" data-ref-inicio="' + h.horario_inicio + '" data-ref-fin="' + h.horario_fin + '">' +
            '<input type="radio" name="horario" value="' + h.id + '">' +
            '<span class="horario-time">' + h.horario_inicio + ' — ' + h.horario_fin + '</span>' +
            '<span class="horario-days">' + diasStr + '</span></label>';
        }).join('');
        horarioSection.classList.remove('hidden');
      } else {
        horarioOptions.innerHTML = '<p style="color:#999;font-size:0.85rem;">No hay turnos disponibles para hoy.</p>';
        horarioSection.classList.remove('hidden');
      }
    } catch (e) { horarioSection.classList.add('hidden'); }
  }

  async function checkFotoRequerida(svcNombre) {
    try {
      var res = await fetch('/api/locales');
      var data = await res.json();
      var local = data.locales.find(function (l) { return l.nombre === svcNombre; });
      _fotoRequerida = local ? (local.foto_obligatoria !== 0) : true;
      if (_fotoRequerida) cameraSec.classList.remove('hidden');
      else cameraSec.classList.add('hidden');
    } catch (e) { _fotoRequerida = true; }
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
    var svc   = servicio.value;
    var tp    = _tipoActual;
    var hasPhoto = capturedDataURL !== null;
    var hasLocation = locationObtained;

    if (!name)  { showToast('Completá el nombre del guardia.', 'error'); return; }
    if (!doc)   { showToast('Completá el DNI del guardia.', 'error'); return; }
    if (!svc)    { showToast('Seleccioná el servicio correspondiente.', 'error'); return; }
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
      btnSubmit.textContent = _tipoActual === 'ingreso' ? 'Registrar Ingreso' : 'Registrar Egreso';
    } catch (e) {
      showToast('Error al verificar horario.', 'error');
      btnSubmit.disabled = false;
      btnSubmit.textContent = _tipoActual === 'ingreso' ? 'Registrar Ingreso' : 'Registrar Egreso';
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
        foto: capturedDataURL,
        servicio: svc,
        tipo: tp
      };
      if (horarioId) body.horario_id = horarioId;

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
    } catch (e) {
      showToast('Error de conexión con el servidor.', 'error');
      btnSubmit.disabled = false;
      btnSubmit.textContent = 'Registrar ' + (_tipoActual === 'ingreso' ? 'Ingreso' : 'Egreso');
    }
  };

  function resetForm() {
    if (marker) { map.removeLayer(marker); marker = null; }
    map.setView([-32.8897, -68.8440], 14);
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
    selectedHorarioId = null;
    selectedHorarioRef = null;
    selectedHorarioLabel = null;
    horarioSection.classList.add('hidden');
    locationSec.classList.remove('hidden');
    cameraSec.classList.remove('hidden');
    _fotoRequerida = true;
    servicio.value = '';
    servicio.disabled = false;
    servicioSection.classList.remove('hidden');
    detectarTipo();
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

  /* ---- Init ---- */

  function initTheme() {
    var saved = localStorage.getItem('west-theme');
    var input = themeToggle.querySelector('input');
    var text = $('themeText');
    if (saved === 'light') {
      document.body.classList.add('light-mode');
      input.checked = true;
      if (text) text.textContent = 'Claro';
    }
    input.addEventListener('change', function () {
      if (this.checked) {
        document.body.classList.add('light-mode');
        localStorage.setItem('west-theme', 'light');
        if (text) text.textContent = 'Claro';
      } else {
        document.body.classList.remove('light-mode');
        localStorage.setItem('west-theme', 'dark');
        if (text) text.textContent = 'Oscuro';
      }
    });
  }

  document.addEventListener('DOMContentLoaded', async function () {
    await checkAuth();
    await loadLocales();
    await detectarTipo();
    initMap();
    initTheme();
  });
})();
