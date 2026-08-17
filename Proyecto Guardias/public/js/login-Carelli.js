(function () {
  var form = document.getElementById('loginForm');
  var username = document.getElementById('username');
  var password = document.getElementById('password');
  var btn = document.getElementById('btnLogin');

  fetch('/api/me').then(function (r) {
    if (r.ok) return r.json();
    throw new Error();
  }).then(function (data) {
    if (data.user.rol === 'admin') window.location.href = 'admin/index.html';
    else window.location.href = 'index.html';
  }).catch(function () {});

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    var user = username.value.trim();
    var pass = password.value.trim();

    if (!user || !pass) { showError('Completá todos los campos.'); return; }

    btn.disabled = true;
    btn.textContent = 'Ingresando…';

    try {
      var res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: user, password: pass })
      });
      var data = await res.json();

      if (!res.ok) {
        showError(data.error || 'Error al iniciar sesión.');
        btn.disabled = false;
        btn.textContent = 'Ingresar';
        return;
      }

      if (data.rol === 'admin') {
        window.location.href = 'admin/index.html';
      } else {
        window.location.href = 'index.html';
      }
    } catch (err) {
      showError('Error de conexión con el servidor.');
      btn.disabled = false;
      btn.textContent = 'Ingresar';
    }
  });

  function showError(msg) {
    var el = document.querySelector('.auth-error');
    if (!el) {
      el = document.createElement('p');
      el.className = 'auth-error';
      el.style.cssText = 'color:#cc0000;font-size:0.85rem;text-align:center;font-weight:400;';
      form.insertBefore(el, btn);
    }
    el.textContent = msg;
    clearTimeout(el._timer);
    el._timer = setTimeout(function () { if (el.parentNode) el.remove(); }, 4000);
  }
})();
