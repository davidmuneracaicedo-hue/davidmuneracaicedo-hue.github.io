/* =========================================================
   AgroLink · app.js  (fix completo: alimento se detiene bien)
   - LEDs persistentes por zona + cancelación de timers
   - Manual / Horario / Temperatura
   - feed:on = persistente, feed:stop = apaga inmediato, dose = pulso corto
   ========================================================= */
(function() {
    /* ---------------- Helpers ---------------- */
    function $(s, r) { return (r || document).querySelector(s); }

    function $$(s, r) { return [].slice.call((r || document).querySelectorAll(s)); }

    /* ---------------- Estado ----------------- */
    var state = {
        temps: { galpon: 27, riego: 28 },
        targets: { galpon: 27, riego: 28 },
        base: { galpon: 27, riego: 28 },
        variation: 2,
        speed: 5,
        ciclos: 0,
        mem: { fanOn: false, riegoOn: false },
        zoneTimers: {}, // <zone> -> timeout para acciones puntuales (dose / apertura corta)
        activeZones: {} // <zone> -> boolean (si quieres llevar memoria adicional)
    };

    /* ================== UI global ================== */
    var toastEl = $('#toast');

    function toast(msg) {
        if (!toastEl) return;
        toastEl.textContent = msg;
        toastEl.classList.add('show');
        clearTimeout(toastEl._h);
        toastEl._h = setTimeout(function() { toastEl.classList.remove('show'); }, 1800);
    }

    // Ripple en botones
    function ripple(e) {
        var b = e.currentTarget,
            r = document.createElement('span');
        r.className = 'rpl';
        var rect = b.getBoundingClientRect(),
            d = Math.max(rect.width, rect.height);
        r.style.width = r.style.height = d + 'px';
        r.style.left = (e.clientX - rect.left - d / 2) + 'px';
        r.style.top = (e.clientY - rect.top - d / 2) + 'px';
        b.appendChild(r);
        setTimeout(function() { r.remove(); }, 600);
    }
    $$('.btn').forEach(function(b) { b.addEventListener('click', ripple); });

    // Aparición con scroll
    var io = new IntersectionObserver(function(es) {
        es.forEach(function(e) { if (e.isIntersecting) e.target.classList.add('vis'); });
    }, { threshold: .12 });
    $$('[data-animate]').forEach(function(el) { io.observe(el); });

    // Bottom sheet ajustes
    var sheet = $('#sheetSettings'),
        btnSettings = $('#btnSettings'),
        closeSettings = $('#closeSettings');
    if (btnSettings && sheet) btnSettings.onclick = function() { sheet.classList.add('show'); };
    if (closeSettings && sheet) closeSettings.onclick = function() { sheet.classList.remove('show'); };

    // Overlay de acción
    var overlay = $('#actionOverlay'),
        actionTitle = $('#actionTitle'),
        actionSub = $('#actionSub');

    function showAction(title, sub) {
        if (!overlay) return;
        if (actionTitle) actionTitle.textContent = title || 'Ejecutando…';
        if (actionSub) actionSub.textContent = sub || 'Simulación en curso';
        overlay.classList.add('show');
        setTimeout(function() { overlay.classList.remove('show'); }, 900);
    }

    /* ================== Chips de modo ================== */
    function placeHL(row) {
        var chips = $$('.chip', row);
        if (!chips.length) return;
        var active = chips.find(function(c) { return c.classList.contains('active'); }) || chips[0];
        var hl = $('.chip-hl', row);
        if (!hl || !active) return;
        var rc = active.getBoundingClientRect(),
            rr = row.getBoundingClientRect();
        hl.style.width = rc.width + 'px';
        hl.style.transform = 'translateX(' + (rc.left - rr.left) + 'px)';
    }

    function setMode(group, val) {
        var row = $('.chip-row[data-group="' + group + '"]');
        if (!row) return;
        $$('.chip', row).forEach(function(c) { c.classList.toggle('active', c.dataset.value === val); });
        placeHL(row);
        try { localStorage.setItem('agro:mode:' + group, val); } catch (e) {}
        var base = group.replace('-mode', '');
        ['manual', 'schedule', 'temp'].forEach(function(m) {
            var p = $('#' + base + '-' + m);
            if (p) p.hidden = (m !== val);
        });
    }

    function loadMode(group, fb) {
        var s = null;
        try { s = localStorage.getItem('agro:mode:' + group); } catch (e) {}
        setMode(group, s || fb);
    }
    $$('.chip-row').forEach(function(row) {
        var chips = $$('.chip', row);
        if (chips[0]) chips[0].classList.add('active');
        placeHL(row);
        row.addEventListener('click', function(e) {
            var chip = e.target.closest ? e.target.closest('.chip') : null;
            if (!chip) return;
            setMode(row.dataset.group, chip.dataset.value);
        });
    });
    ['vacas-feed-mode', 'vacas-water-mode', 'cerdos-feed-mode', 'cerdos-water-mode', 'galpon-feed-mode', 'galpon-water-mode', 'galpon-fan-mode', 'riego-mode']
    .forEach(function(g) { loadMode(g, 'manual'); });
    window.addEventListener('resize', function() { $$('.chip-row').forEach(placeHL); });

    /* =========== Persistencia de inputs =========== */
    [
        'vacas-feed-time', 'vacas-feed-qty', 'vacas-water-time', 'vacas-water-min',
        'cerdos-feed-time', 'cerdos-feed-qty', 'cerdos-water-time', 'cerdos-water-min',
        'galpon-feed-time', 'galpon-feed-qty', 'galpon-water-time', 'galpon-water-min',
        'galpon-fan-on', 'galpon-fan-off', 'galpon-fan-th', 'galpon-fan-hys',
        'riego-on', 'riego-min', 'riego-th', 'riego-hys'
    ].forEach(function(id) {
        var el = document.getElementById(id);
        if (!el) return;
        var key = 'agro:val:' + id;
        try { var v = localStorage.getItem(key); if (v !== null) el.value = v; } catch (e) {}
        el.addEventListener('input', function() { try { localStorage.setItem(key, el.value); } catch (e) {} });
    });

    /* ================== Timeline ================== */
    var logList = $('#logList'),
        mCiclos = $('#m-ciclos');
    var clearBtn = $('#clearLog');
    if (clearBtn) clearBtn.onclick = function() { if (logList) logList.innerHTML = '';
        state.ciclos = 0; if (mCiclos) mCiclos.textContent = '0'; };

    function log(action, detail) {
        if (!logList) return;
        var li = document.createElement('li');
        li.innerHTML = '<span class="dot"></span><div><div class="txt"><strong>' + action +
            '</strong> <span>' + (detail || '') + '</span></div><div class="time">' +
            new Date().toLocaleTimeString() + '</div></div>';
        logList.prepend(li);
        state.ciclos++;
        if (mCiclos) mCiclos.textContent = state.ciclos;
    }

    /* ============== LEDs y estado de áreas ============== */
    function setZoneLED(zone, on) {
        var led = $('.led[data-zone="' + zone + '"]');
        if (!led) return;
        led.classList.toggle('is-on', !!on);
    }

    function keepZoneOn(zone, ms) {
        clearTimeout(state.zoneTimers[zone]);
        setZoneLED(zone, true);
        state.zoneTimers[zone] = setTimeout(function() { setZoneLED(zone, false); }, ms);
    }

    function setAreaDot(area, on) {
        var dot = document.querySelector('.status-dot[data-device="' + area + '"]');
        if (dot) dot.classList.toggle('on', !!on);
    }

    /* ============== Acciones simuladas (FIX incluído) ============== */
    function sendAction(area, device, action, affects) {
        var title = area.toUpperCase() + ' · ' + device;
        var sub =
            action === 'on' ? 'Encendido' :
            action === 'off' ? 'Apagado' :
            action === 'feed:on' ? 'Alimentando' :
            action === 'feed:stop' ? 'Detenido' :
            action === 'dose' ? 'Dosificando' :
            action;
        showAction(title, sub);

        var zone = affects || (area + ':' + device);

        // Si se cambia a estado persistente o se detiene, limpiamos timers previos
        if (action === 'feed:on' || action === 'feed:stop' || action === 'on' || action === 'off' || action === 'water:off') {
            if (state.zoneTimers[zone]) { clearTimeout(state.zoneTimers[zone]);
                delete state.zoneTimers[zone]; }
        }

        if (action === 'dose') {
            // Pulso breve (programado): mantener LED unos segundos
            keepZoneOn(zone, 4000);
            setAreaDot(area, true);
            setTimeout(function() { setAreaDot(area, false); }, 4000);
        } else if (action === 'feed:on') {
            // Alimentación manual -> persistente hasta feed:stop
            setZoneLED(zone, true);
            setAreaDot(area, true);
        } else if (action === 'feed:stop') {
            // Detener alimento -> apaga YA
            setZoneLED(zone, false);
            setAreaDot(area, false);
        } else if (action === 'on') {
            // Otras cargas persistentes: agua/ventilador/riego
            setZoneLED(zone, true);
            setAreaDot(area, true);
        } else if (action === 'off' || action === 'water:off') {
            setZoneLED(zone, false);
            setAreaDot(area, false);
        }

        log(title, JSON.stringify({ action: action }));
        toast('Acción simulada');
    }

    // Enlazar botones a sendAction
    $$('[data-action]').forEach(function(btn) {
        btn.addEventListener('click', function() {
            var p = (btn.dataset.action || '').split(':');
            if (p.length < 3) return;
            sendAction(p[0], p[1], p[2], btn.dataset.affects);
        });
    });

    /* ============== Gauges y tablero ============== */
    var CIRC = 2 * Math.PI * 52;

    function setGauge(el, v, min, max) {
        if (!el) return;
        min = min == null ? 0 : min;
        max = max == null ? 50 : max;
        var p = Math.max(min, Math.min(max, v));
        el.style.strokeDashoffset = String(CIRC - CIRC * ((p - min) / (max - min)));
    }

    function updateDash() {
        var mtg = $('#m-temp-galpon'),
            mtr = $('#m-temp-riego'),
            g1 = $('#gauge-fan'),
            g2 = $('#gauge-riego');
        var t1 = $('#galpon-fan-temp-sim'),
            t2 = $('#riego-temp-sim');
        if (mtg) mtg.textContent = state.temps.galpon.toFixed(1) + ' °C';
        if (mtr) mtr.textContent = state.temps.riego.toFixed(1) + ' °C';
        setGauge(g1, state.temps.galpon);
        setGauge(g2, state.temps.riego);
        if (t1) t1.textContent = state.temps.galpon.toFixed(1) + ' °C';
        if (t2) t2.textContent = state.temps.riego.toFixed(1) + ' °C';
    }

    /* ============== Temperaturas “naturales” ============== */
    var last = performance.now(),
        nextPick = { galpon: 0, riego: 0 };

    function pickTarget(key, now) {
        var amp = state.variation,
            base = state.base[key],
            rnd = (Math.random() * 2 - 1) * amp * 0.9;
        state.targets[key] = base + rnd;
        var speedFactor = (11 - state.speed) / 10; // mayor speed => cambios más frecuentes
        nextPick[key] = now + (3000 + Math.random() * 4000) * speedFactor;
    }
    pickTarget('galpon', last);
    pickTarget('riego', last);

    function tick() {
        var now = performance.now(),
            dt = Math.max(0.001, (now - last) / 1000);
        last = now;
        if (now >= nextPick.galpon) pickTarget('galpon', now);
        if (now >= nextPick.riego) pickTarget('riego', now);

        var k = 0.7 * (state.speed / 10); // rapidez de seguimiento
        ['galpon', 'riego'].forEach(function(kName) {
            var cur = state.temps[kName],
                tgt = state.targets[kName];
            state.temps[kName] = cur + (tgt - cur) * k * dt;
        });

        updateDash();
        applyTempLogic();
        requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);

    // Botones de +1°C
    var b1 = $('#btn-sim-fan-temp');
    if (b1) b1.addEventListener('click', function() { state.temps.galpon += 1;
        state.targets.galpon = state.temps.galpon;
        updateDash();
        applyTempLogic(); });
    var b2 = $('#btn-sim-riego-temp');
    if (b2) b2.addEventListener('click', function() { state.temps.riego += 1;
        state.targets.riego = state.temps.riego;
        updateDash();
        applyTempLogic(); });

    // Ajustes (sheet)
    var baseG = $('#sim-base-galpon'),
        baseR = $('#sim-base-riego'),
        varEl = $('#sim-variation'),
        speedEl = $('#sim-speed');
    if (baseG) baseG.addEventListener('input', function() { state.base.galpon = parseFloat(baseG.value || '27') || 27; });
    if (baseR) baseR.addEventListener('input', function() { state.base.riego = parseFloat(baseR.value || '28') || 28; });
    if (varEl) varEl.addEventListener('input', function() { state.variation = parseFloat(varEl.value || '2') || 2; });
    if (speedEl) speedEl.addEventListener('input', function() { state.speed = parseFloat(speedEl.value || '5') || 5; });

    /* ============== Automáticos (temperatura/horario) ============== */
    function applyTempLogic() {
        // Ventilador del galpón por temperatura
        var modeFan = null;
        try { modeFan = localStorage.getItem('agro:mode:galpon-fan-mode'); } catch (e) {}
        if (modeFan === 'temp') {
            var thEl = $('#galpon-fan-th'),
                hyEl = $('#galpon-fan-hys');
            var th = thEl ? parseFloat(thEl.value || '0') : 0,
                hys = hyEl ? parseFloat(hyEl.value || '0') : 0,
                t = state.temps.galpon;
            if (!isNaN(th)) {
                if (!state.mem.fanOn && t >= th) { state.mem.fanOn = true;
                    sendAction('galpon', 'fan', 'on', 'galpon:fan'); }
                if (state.mem.fanOn && t <= th - hys) { state.mem.fanOn = false;
                    sendAction('galpon', 'fan', 'off', 'galpon:fan'); }
            }
        }
        // Riego por temperatura
        var modeR = null;
        try { modeR = localStorage.getItem('agro:mode:riego-mode'); } catch (e) {}
        if (modeR === 'temp') {
            var th2El = $('#riego-th'),
                hy2El = $('#riego-hys');
            var th2 = th2El ? parseFloat(th2El.value || '0') : 0,
                hys2 = hy2El ? parseFloat(hy2El.value || '0') : 0,
                t2 = state.temps.riego;
            if (!isNaN(th2)) {
                if (!state.mem.riegoOn && t2 >= th2) { state.mem.riegoOn = true;
                    sendAction('riego', 'main', 'on', 'riego:main'); }
                if (state.mem.riegoOn && t2 <= th2 - hys2) { state.mem.riegoOn = false;
                    sendAction('riego', 'main', 'off', 'riego:main'); }
            }
        }
    }

    function hhmmNow() { var d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }

    function at(id) { var el = document.getElementById(id); return !!el && (el.value || '') === hhmmNow(); }

    // Programación por horario (comprobación cada 30s)
    setInterval(function() {
        // Vacas
        var mvf = null;
        try { mvf = localStorage.getItem('agro:mode:vacas-feed-mode'); } catch (e) {}
        if (mvf === 'schedule' && at('vacas-feed-time')) {
            var q1 = $('#vacas-feed-qty');
            var qty = q1 ? parseFloat(q1.value || '0') : 0;
            sendAction('vacas', 'feed', 'dose', 'vacas:feed');
            log('Vacas · alimento', 'kg=' + qty);
        }
        var mvw = null;
        try { mvw = localStorage.getItem('agro:mode:vacas-water-mode'); } catch (e) {}
        if (mvw === 'schedule' && at('vacas-water-time')) {
            var m1 = $('#vacas-water-min');
            var min = m1 ? parseInt(m1.value || '0', 10) : 0;
            sendAction('vacas', 'water', 'on', 'vacas:water');
            log('Vacas · agua', 'min=' + min);
            setTimeout(function() { sendAction('vacas', 'water', 'off', 'vacas:water'); }, 3000);
        }
        // Cerdos
        var mcf = null;
        try { mcf = localStorage.getItem('agro:mode:cerdos-feed-mode'); } catch (e) {}
        if (mcf === 'schedule' && at('cerdos-feed-time')) {
            var q2 = $('#cerdos-feed-qty');
            var qty2 = q2 ? parseFloat(q2.value || '0') : 0;
            sendAction('cerdos', 'feed', 'dose', 'cerdos:feed');
            log('Cerdos · alimento', 'kg=' + qty2);
        }
        var mcw = null;
        try { mcw = localStorage.getItem('agro:mode:cerdos-water-mode'); } catch (e) {}
        if (mcw === 'schedule' && at('cerdos-water-time')) {
            var m2 = $('#cerdos-water-min');
            var min2 = m2 ? parseInt(m2.value || '0', 10) : 0;
            sendAction('cerdos', 'water', 'on', 'cerdos:water');
            log('Cerdos · agua', 'min=' + min2);
            setTimeout(function() { sendAction('cerdos', 'water', 'off', 'cerdos:water'); }, 3000);
        }
        // Galpón
        var mgf = null;
        try { mgf = localStorage.getItem('agro:mode:galpon-feed-mode'); } catch (e) {}
        if (mgf === 'schedule' && at('galpon-feed-time')) {
            var q3 = $('#galpon-feed-qty');
            var qty3 = q3 ? parseFloat(q3.value || '0') : 0;
            sendAction('galpon', 'feed', 'dose', 'galpon:feed');
            log('Galpón · alimento', 'kg=' + qty3);
        }
        var mgw = null;
        try { mgw = localStorage.getItem('agro:mode:galpon-water-mode'); } catch (e) {}
        if (mgw === 'schedule' && at('galpon-water-time')) {
            var m3 = $('#galpon-water-min');
            var min3 = m3 ? parseInt(m3.value || '0', 10) : 0;
            sendAction('galpon', 'water', 'on', 'galpon:water');
            log('Galpón · agua', 'min=' + min3);
            setTimeout(function() { sendAction('galpon', 'water', 'off', 'galpon:water'); }, 3000);
        }
        var mgfan = null;
        try { mgfan = localStorage.getItem('agro:mode:galpon-fan-mode'); } catch (e) {}
        if (mgfan === 'schedule') {
            if (at('galpon-fan-on')) sendAction('galpon', 'fan', 'on', 'galpon:fan');
            if (at('galpon-fan-off')) sendAction('galpon', 'fan', 'off', 'galpon:fan');
        }
        // Riego
        var mr = null;
        try { mr = localStorage.getItem('agro:mode:riego-mode'); } catch (e) {}
        if (mr === 'schedule' && at('riego-on')) {
            var m4 = $('#riego-min');
            var min4 = m4 ? parseInt(m4.value || '0', 10) : 0;
            sendAction('riego', 'main', 'on', 'riego:main');
            log('Riego · programa', 'min=' + min4);
            setTimeout(function() { sendAction('riego', 'main', 'off', 'riego:main'); }, 3000);
        }
    }, 30000);

})();