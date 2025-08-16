/* =========================================================
   login.js · AgroLink (pantalla de inicio de sesión)
   - Validación ligera (email + mínimo 6 chars de password)
   - Spinner y bloqueo de botón durante “autenticación” simulada
   - “Recordarme” guarda el correo
   - Demo auto-rellena y entra
   - Mostrar/Ocultar contraseña
   - Modal de "Olvidé mi contraseña" (simulado)
   - Redirección a index.html tras login
   ========================================================= */

(function() {
    /* ----------------------- Config ----------------------- */
    var REDIRECT_URL = "index.html"; // página principal
    var TOKEN_KEY = "agro:token";
    var USER_KEY = "agro:user";
    var REMEMBER_KEY = "agro:remember";
    var REDIRECT_DELAY_MS = 300; // leve delay para UX
    var FAKE_AUTH_MS = 1200; // “tiempo” de login

    /* --------------------- Shortcuts ---------------------- */
    function $(sel, root) { return (root || document).querySelector(sel); }

    function show(el) { el && el.removeAttribute('hidden'); }

    function hide(el) { el && el.setAttribute('hidden', ''); }

    function byId(id) { return document.getElementById(id); }

    /* ------------------ UI References --------------------- */
    var form = byId('authForm');
    var emailEl = byId('email');
    var passEl = byId('password');
    var remember = byId('remember');
    var btnLogin = byId('btnLogin');
    var btnDemo = byId('demoBtn');
    var alertBox = byId('authAlert');
    var yearEl = byId('year');
    var togglePwd = byId('togglePwd');
    var dlg = byId('forgotDlg');
    var closeDlg = byId('closeDlg');
    var fakeForgot = byId('fakeForgot');

    /* ------------------ Utilities ------------------------- */
    function emailValido(v) {
        // Simple y suficiente para demo (no exhaustivo)
        return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || '').trim());
    }

    function setLoading(isLoading) {
        if (!btnLogin) return;
        btnLogin.classList.toggle('loading', !!isLoading);
        btnLogin.disabled = !!isLoading;
        emailEl && (emailEl.disabled = !!isLoading);
        passEl && (passEl.disabled = !!isLoading);
        remember && (remember.disabled = !!isLoading);
    }

    function setError(msg) {
        if (!alertBox) return;
        alertBox.textContent = msg || '';
        if (msg) { show(alertBox); } else { hide(alertBox); }
    }

    function saveSession(email) {
        try {
            localStorage.setItem(TOKEN_KEY, 'demo-token-' + Date.now());
            localStorage.setItem(USER_KEY, JSON.stringify({ email: email, ts: Date.now() }));
        } catch (e) {}
    }

    function clearSession() {
        try {
            localStorage.removeItem(TOKEN_KEY);
            localStorage.removeItem(USER_KEY);
        } catch (e) {}
    }

    function loadRememberedEmail() {
        try {
            var rem = localStorage.getItem(REMEMBER_KEY);
            if (!rem) return;
            var data = JSON.parse(rem);
            if (data && data.email) {
                emailEl && (emailEl.value = data.email);
                remember && (remember.checked = true);
            }
        } catch (e) {}
    }

    function storeRememberedEmail(email) {
        try {
            if (remember && remember.checked) {
                localStorage.setItem(REMEMBER_KEY, JSON.stringify({ email: (email || '').trim() }));
            } else {
                localStorage.removeItem(REMEMBER_KEY);
            }
        } catch (e) {}
    }

    function redirect() {
        // Respetamos navegadores antiguos que podrían bloquear location.assign tras setTimeout
        window.location.assign(REDIRECT_URL);
    }

    function alreadyLogged() {
        try {
            return !!localStorage.getItem(TOKEN_KEY);
        } catch (e) {
            return false;
        }
    }

    /* ------------------ Behaviors ------------------------- */

    // Año en footer
    if (yearEl) { yearEl.textContent = new Date().getFullYear(); }

    // Animación de aparición (coincide con CSS [data-animate])
    (function animateOnLoad() {
        var io = new IntersectionObserver(function(entries) {
            entries.forEach(function(e) {
                if (e.isIntersecting) e.target.classList.add('vis');
            });
        }, { threshold: .12 });
        document.querySelectorAll('[data-animate]').forEach(function(n) { io.observe(n); });
    })();

    // Si ya hay sesión, redirigimos directo (opcional para demo)
    if (alreadyLogged()) {
        setTimeout(redirect, REDIRECT_DELAY_MS);
        return; // no configures más listeners si vas a redirigir
    }

    // Cargamos correo recordado, si existe
    loadRememberedEmail();

    // Mostrar/ocultar contraseña
    if (togglePwd && passEl) {
        togglePwd.addEventListener('click', function() {
            var type = passEl.getAttribute('type') === 'password' ? 'text' : 'password';
            passEl.setAttribute('type', type);
            // Cambiar icono simple
            togglePwd.textContent = type === 'password' ? '👁️' : '🙈';
            passEl.focus();
        });
    }

    // “¿Olvidaste tu contraseña?” (demo)
    if (fakeForgot) {
        fakeForgot.addEventListener('click', function(ev) {
            ev.preventDefault();
            if (dlg && typeof dlg.showModal === 'function') {
                dlg.showModal();
            } else {
                alert('Esto es una simulación: usa cualquier correo y una contraseña de 6+ caracteres.');
            }
        });
    }
    if (closeDlg && dlg) {
        closeDlg.addEventListener('click', function() { dlg.close(); });
    }

    // Botón “Entrar con demo”
    if (btnDemo) {
        btnDemo.addEventListener('click', function() {
            if (emailEl) emailEl.value = 'demo@agrolink.app';
            if (passEl) passEl.value = 'agro1234';
            // Disparamos el submit
            form && form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
        });
    }

    // Validación + flujo de login
    if (form) {
        form.addEventListener('submit', function(ev) {
            ev.preventDefault();
            setError('');

            var email = (emailEl && emailEl.value || '').trim();
            var pwd = (passEl && passEl.value || '');

            if (!emailValido(email)) {
                setError('Ingresa un correo válido.');
                (emailEl && emailEl.focus());
                return;
            }
            if (!pwd || pwd.length < 6) {
                setError('La contraseña debe tener al menos 6 caracteres.');
                (passEl && passEl.focus());
                return;
            }

            // Simular autenticación
            setLoading(true);
            setTimeout(function() {
                // Éxito simulado
                saveSession(email);
                storeRememberedEmail(email);
                setLoading(false);
                // Pequeño delay para que se vea el estado final del botón
                setTimeout(redirect, REDIRECT_DELAY_MS);
            }, FAKE_AUTH_MS);
        });
    }

    // Mejor UX con Enter desde inputs
    [emailEl, passEl].forEach(function(el) {
        if (!el) return;
        el.addEventListener('keypress', function(e) {
            if (e.key === 'Enter') {
                form && form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            }
        });
    });

    // Limpieza de sesión si se llega con query ?logout (útil en pruebas)
    try {
        if (window.location.search && /logout=1/.test(window.location.search)) {
            clearSession();
            localStorage.removeItem(REMEMBER_KEY);
        }
    } catch (e) {}
})();