/* Mushbox Printcam widget
   Usage:  <div id="mushbox-printcam"></div>
           <script src="/printcam-widget.js" defer></script>
   Add data-hide-when-idle to the div to hide it entirely unless a print is running
   (used on index.html). Wrap it in an element with data-printcam-wrap to hide a label too. Without it, it shows an idle/offline card (printcam.html).

   The relay blurs this same window server-side. When status.blurMask.polygon is
   present it is the exact region for this frame. Otherwise the widget falls
   back to a bed-height lerp. The client blur stays as a second layer, and the
   info card sits in that region. Open ?maskdebug=1 to outline it. */
(function () {
  'use strict';
  var API = 'https://printcam.themushbox.com';
  var STATUS_MS = 10000, FRAME_MS = 2000;
  var root = document.getElementById('mushbox-printcam');
  if (!root) return;
  var hideIdle = root.hasAttribute('data-hide-when-idle');

  /* Right-side window mask. Coordinates are fractions of the 16:9 camera frame
     (0,0 = top-left, 1,1 = bottom-right). Each polygon is the region that gets
     covered: the printer's right window, where Bill's room is visible. That
     region now holds a live info panel over a blur of the same frame.

     Geometry this is based on (fixed P2S chamber cam, upper front-left):
     - Window: roughly the right 20–25% of the frame, top to bottom-right.
     - Build plate: center-left / lower-center. Front-right corner reaches the
       right strip near the bottom, about 70–80% across and 80–90% down.
     - As layers increase the bed drops, so the plate and print move down and
       slightly back, and the print grows upward from the plate.

     status.blurMask.polygon is authoritative when the v2 relay sends it.
     Fallback for an older relay: lerp startPoly (bed up, small top-right
     corner) to endPoly (bed down, full right window).
     t = 1 if state is not RUNNING/PAUSE or layer < 1;
     otherwise t = sqrt(min(1, layer * layerMm / bedTravelMm)). */
  var ROOM_MASK = {
    blurPx: 24,
    layerMm: 0.2,
    bedTravelMm: 256,
    debug: /(?:^|[?&])maskdebug=1(?:&|$)/.test(location.search),
    /* Bed up at print start: small top-right corner of the window. */
    startPoly: [
      [0.835, 0],
      [1, 0],
      [1, 0.45],
      [0.92, 0.33],
      [0.835, 0.25]
    ],
    /* Bed down: full right-side window. */
    endPoly: [
      [0.78, 0],
      [1, 0],
      [1, 1],
      [0.81, 1],
      [0.785, 0.97]
    ]
  };
  ROOM_MASK.idlePoly = ROOM_MASK.endPoly;

  var css = '' +
    '.mpc{--mpc-bg:#060D24;--mpc-card:#0E1B42;--mpc-line:#1B2C5E;--mpc-text:#D7E3FF;--mpc-dim:#8FA3CC;' +
    '--mpc-amber:#4DB8FF;--mpc-live:#ff3b4e;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;' +
    'color:var(--mpc-text);background:var(--mpc-card);border:1px solid var(--mpc-line);border-radius:16px;' +
    'overflow:hidden;max-width:960px;margin:0 auto}' +
    '.mpc-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 18px;border-bottom:1px solid var(--mpc-line)}' +
    '.mpc-title{font-weight:700;font-size:1.05rem;letter-spacing:.01em;margin:0}' +
    '.mpc-badge{display:inline-flex;align-items:center;gap:6px;font-size:.75rem;font-weight:700;text-transform:uppercase;' +
    'letter-spacing:.08em;padding:4px 10px;border-radius:999px;background:var(--mpc-line);color:var(--mpc-dim)}' +
    '.mpc-badge i{width:8px;height:8px;border-radius:50%;background:currentColor;display:block}' +
    '.mpc[data-s=live] .mpc-badge{background:rgba(229,72,77,.15);color:var(--mpc-live)}' +
    '.mpc[data-s=live] .mpc-badge i{animation:mpcPulse 1.4s ease-in-out infinite}' +
    '.mpc[data-s=paused] .mpc-badge{background:rgba(245,165,36,.15);color:#f5a524}' +
    '@keyframes mpcPulse{50%{opacity:.25}}' +
    '.mpc-view{position:relative;aspect-ratio:16/9;background:var(--mpc-bg);display:flex;align-items:center;justify-content:center;overflow:hidden}' +
    '.mpc-view img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:none}' +
    '.mpc-view img.on{display:block}' +
    /* Blurred clone + info card share the moving clip-path so the plate/print stay sharp.
       clip-path + CSS filter is more reliable on mobile Safari than backdrop-filter. */
    '.mpc-room{position:absolute;inset:0;display:none;pointer-events:none;z-index:2;overflow:hidden}' +
    '.mpc-room.on{display:block}' +
    '.mpc-room img{display:none;filter:blur(' + ROOM_MASK.blurPx + 'px);-webkit-filter:blur(' + ROOM_MASK.blurPx + 'px);' +
    'transform:scale(1.08);transform-origin:center center}' +
    '.mpc-room img[src]{display:block}' +
    '.mpc-panel{position:absolute;top:0;left:78%;width:22%;height:100%;box-sizing:border-box;' +
    'display:flex;flex-direction:column;justify-content:flex-start;gap:.28em;' +
    'padding:.55em .5em .6em;background:rgba(6,13,36,.93);color:var(--mpc-text);' +
    'border-left:1px solid rgba(27,44,94,.9);overflow:hidden}' +
    '.mpc-panel[hidden]{display:none}' +
    '.mpc-p-state{align-self:flex-start;font-size:.68em;font-weight:700;letter-spacing:.06em;' +
    'text-transform:uppercase;padding:.15em .45em;border-radius:999px;background:rgba(229,72,77,.18);color:var(--mpc-live)}' +
    '.mpc[data-s=paused] .mpc-p-state{background:rgba(245,165,36,.18);color:#f5a524}' +
    '.mpc-p-job{font-weight:700;line-height:1.15;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}' +
    '.mpc-p-pct{font-weight:700;font-variant-numeric:tabular-nums;color:var(--mpc-amber);line-height:1}' +
    '.mpc-p-pct span{font-size:1.28em}' +
    '.mpc-p-bar{height:.4em;min-height:4px;border-radius:999px;background:var(--mpc-line);overflow:hidden}' +
    '.mpc-p-bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#1E6FFF,#4DB8FF)}' +
    '.mpc-p-row{color:var(--mpc-dim);line-height:1.2}' +
    '.mpc-p-row strong{color:var(--mpc-text);font-variant-numeric:tabular-nums;font-weight:700}' +
    '.mpc-p-full{display:inline}' +
    '.mpc-p-short{display:none}' +
    '.mpc-panel[data-size=sm] .mpc-p-full,.mpc-panel[data-size=xs] .mpc-p-full{display:none}' +
    '.mpc-panel[data-size=sm] .mpc-p-short,.mpc-panel[data-size=xs] .mpc-p-short{display:inline}' +
    '.mpc-panel[data-size=sm] .mpc-p-job,.mpc-panel[data-size=xs] .mpc-p-job{display:none}' +
    '.mpc-panel[data-size=sm] .mpc-p-temps,.mpc-panel[data-size=xs] .mpc-p-temps{display:none}' +
    '.mpc-panel[data-size=xs] .mpc-p-left{display:none}' +
    '.mpc-panel[data-size=sm],.mpc-panel[data-size=xs],.mpc-panel[data-size=corner]{padding:.4em .35em;gap:.22em}' +
    '.mpc-panel[data-size=corner] .mpc-p-state,.mpc-panel[data-size=corner] .mpc-p-job,' +
    '.mpc-panel[data-size=corner] .mpc-p-bar,.mpc-panel[data-size=corner] .mpc-p-temps,' +
    '.mpc-panel[data-size=corner] .mpc-p-full{display:none}' +
    '.mpc-panel[data-size=corner] .mpc-p-short{display:inline}' +
    '.mpc-panel[data-size=corner][data-tight=1] .mpc-p-layer{display:none}' +
    '.mpc-mask-debug{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:3;display:none}' +
    '.mpc-mask-debug.on{display:block}' +
    '.mpc-msg{position:relative;z-index:4;text-align:center;padding:24px;color:var(--mpc-dim);max-width:34ch;line-height:1.45}' +
    '.mpc-msg b{display:block;color:var(--mpc-text);font-size:1.1rem;margin-bottom:6px}' +
    '.mpc-shroom{font-size:2.4rem;display:block;margin-bottom:8px}' +
    '.mpc-info{padding:14px 18px 18px}' +
    '.mpc-job{font-weight:600;margin:0 0 10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.mpc-bar{height:8px;border-radius:999px;background:var(--mpc-line);overflow:hidden}' +
    '.mpc-bar span{display:block;height:100%;width:0;background:linear-gradient(90deg,#1E6FFF,#4DB8FF);transition:width .8s ease}' +
    '.mpc-stats{display:flex;flex-wrap:wrap;gap:6px 18px;margin-top:10px;font-size:.88rem;color:var(--mpc-dim)}' +
    '.mpc-stats strong{color:var(--mpc-text);font-variant-numeric:tabular-nums}' +
    '.mpc[data-s=idle] .mpc-info,.mpc[data-s=offline] .mpc-info{display:none}';

  if (!document.getElementById('mpc-style')) {
    var st = document.createElement('style');
    st.id = 'mpc-style'; st.textContent = css;
    document.head.appendChild(st);
  }

  root.innerHTML =
    '<section class="mpc" data-s="idle" aria-live="polite">' +
      '<div class="mpc-head"><h2 class="mpc-title">Live from the Mushbox print bed</h2>' +
      '<span class="mpc-badge"><i></i><span class="mpc-badge-t">Idle</span></span></div>' +
      '<div class="mpc-view"><img alt="Live view of the 3D printer making Mushbox parts">' +
        '<div class="mpc-room"><img alt="">' +
          '<div class="mpc-panel">' +
            '<div class="mpc-p-state"></div>' +
            '<div class="mpc-p-job"></div>' +
            '<div class="mpc-p-pct"><span></span>%</div>' +
            '<div class="mpc-p-bar"><i></i></div>' +
            '<div class="mpc-p-row mpc-p-layer"><span class="mpc-p-full"></span><span class="mpc-p-short"></span></div>' +
            '<div class="mpc-p-row mpc-p-left"><span class="mpc-p-full"></span><span class="mpc-p-short"></span></div>' +
            '<div class="mpc-p-row mpc-p-temps"><span class="mpc-p-full"></span><span class="mpc-p-short"></span></div>' +
          '</div></div>' +
        '<svg class="mpc-mask-debug" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">' +
          '<polygon fill="rgba(255,59,78,.16)" stroke="#ff3b4e" stroke-width="0.006"></polygon>' +
        '</svg>' +
        '<div class="mpc-msg"></div></div>' +
      '<div class="mpc-info"><p class="mpc-job"></p><div class="mpc-bar"><span></span></div>' +
        '<div class="mpc-stats"></div></div>' +
    '</section>';

  var box = root.querySelector('.mpc'),
      view = root.querySelector('.mpc-view'),
      img = root.querySelector('.mpc-view > img'),
      room = root.querySelector('.mpc-room'),
      blurImg = room.querySelector('img'),
      panel = root.querySelector('.mpc-panel'),
      pState = root.querySelector('.mpc-p-state'),
      pJob = root.querySelector('.mpc-p-job'),
      pPct = root.querySelector('.mpc-p-pct span'),
      pBar = root.querySelector('.mpc-p-bar i'),
      pLayerFull = root.querySelector('.mpc-p-layer .mpc-p-full'),
      pLayerShort = root.querySelector('.mpc-p-layer .mpc-p-short'),
      pLeftFull = root.querySelector('.mpc-p-left .mpc-p-full'),
      pLeftShort = root.querySelector('.mpc-p-left .mpc-p-short'),
      pTempsFull = root.querySelector('.mpc-p-temps .mpc-p-full'),
      pTempsShort = root.querySelector('.mpc-p-temps .mpc-p-short'),
      debugSvg = root.querySelector('.mpc-mask-debug'),
      debugPoly = debugSvg.querySelector('polygon'),
      msg = root.querySelector('.mpc-msg'),
      badge = root.querySelector('.mpc-badge-t'),
      job = root.querySelector('.mpc-job'),
      bar = root.querySelector('.mpc-bar span'),
      stats = root.querySelector('.mpc-stats');

  var current = null, frameTimer = null, loading = false, currentPoly = ROOM_MASK.idlePoly;
  var wrap = root.closest('[data-printcam-wrap]') || root;
  function setHidden(h) { wrap.hidden = h; }

  function fmtMin(m) {
    if (m == null) return '—';
    var h = Math.floor(m / 60), r = m % 60;
    return h ? h + 'h ' + r + 'm' : r + 'm';
  }
  function cleanJob(j) { return j ? j.replace(/\.(gcode\.)?3mf$/i, '').replace(/[_-]+/g, ' ') : 'Mushbox parts'; }
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }

  function lerpPoly(a, b, t) {
    var n = Math.min(a.length, b.length), out = [], i;
    for (i = 0; i < n; i++) {
      out.push([
        a[i][0] + (b[i][0] - a[i][0]) * t,
        a[i][1] + (b[i][1] - a[i][1]) * t
      ]);
    }
    return out;
  }

  function validPoly(poly) {
    if (!poly || poly.length < 3) return null;
    var out = [], i, x, y;
    for (i = 0; i < poly.length; i++) {
      if (!poly[i] || poly[i].length < 2) return null;
      x = +poly[i][0];
      y = +poly[i][1];
      if (!isFinite(x) || !isFinite(y)) return null;
      out.push([clamp(x, 0, 1), clamp(y, 0, 1)]);
    }
    return out;
  }

  /* Old relay fallback. t=1 uses the full end window. */
  function fallbackT(s) {
    var state = s && s.state;
    var layer = +(s && s.layer);
    if (state !== 'RUNNING' && state !== 'PAUSE') return 1;
    if (!(layer >= 1)) return 1;
    return Math.sqrt(Math.min(1, (layer * ROOM_MASK.layerMm) / ROOM_MASK.bedTravelMm));
  }

  function maskPoly(mode, s) {
    var fromStatus = s && s.blurMask && validPoly(s.blurMask.polygon);
    if (fromStatus) return fromStatus;
    if (mode === 'live' || mode === 'paused') {
      return lerpPoly(ROOM_MASK.startPoly, ROOM_MASK.endPoly, fallbackT(s));
    }
    return ROOM_MASK.idlePoly;
  }

  function polyBox(poly) {
    var minX = 1, minY = 1, maxX = 0, maxY = 0, i;
    for (i = 0; i < poly.length; i++) {
      if (poly[i][0] < minX) minX = poly[i][0];
      if (poly[i][1] < minY) minY = poly[i][1];
      if (poly[i][0] > maxX) maxX = poly[i][0];
      if (poly[i][1] > maxY) maxY = poly[i][1];
    }
    return { minX: minX, minY: minY, maxX: maxX, maxY: maxY };
  }

  function pointInPoly(x, y, poly) {
    var inside = false, i, j, xi, yi, xj, yj;
    for (i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      xi = poly[i][0]; yi = poly[i][1];
      xj = poly[j][0]; yj = poly[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-12) + xi)) {
        inside = !inside;
      }
    }
    return inside;
  }

  /* Largest top band of the bounding box that stays inside the polygon, so
     card text is not clipped by a slanted corner. */
  function usableBox(poly) {
    var box = polyBox(poly);
    var top = box.minY, bottom = box.maxY, left = box.minX, right = box.maxX;
    var steps = 40, samples = 12, i, s, y, x, hits, lastGood = top;
    for (i = 1; i <= steps; i++) {
      y = top + (bottom - top) * (i / steps);
      hits = 0;
      for (s = 0; s < samples; s++) {
        x = left + (right - left) * ((s + 0.5) / samples);
        if (pointInPoly(x, y, poly)) hits++;
      }
      if (hits / samples >= 0.8) lastGood = y;
      else break;
    }
    return { minX: left, minY: top, maxX: right, maxY: Math.max(top + 0.02, lastGood) };
  }

  function clipValue(poly) {
    return 'polygon(' + poly.map(function (p) {
      return (p[0] * 100).toFixed(2) + '% ' + (p[1] * 100).toFixed(2) + '%';
    }).join(', ') + ')';
  }

  /* Anchor the card in the polygon box. Small boxes get a compact card;
     boxes too small for text keep only the blurred backdrop. */
  function layoutPanel() {
    var rect = view.getBoundingClientRect();
    var box = usableBox(currentPoly);
    var width = Math.max(0, rect.width * (box.maxX - box.minX));
    var height = Math.max(0, rect.height * (box.maxY - box.minY));
    panel.style.left = (box.minX * 100).toFixed(2) + '%';
    panel.style.top = (box.minY * 100).toFixed(2) + '%';
    panel.style.width = ((box.maxX - box.minX) * 100).toFixed(2) + '%';
    panel.style.height = ((box.maxY - box.minY) * 100).toFixed(2) + '%';
    if (width < 48 || height < 34) {
      panel.hidden = true;
      panel.setAttribute('data-size', 'none');
      panel.removeAttribute('data-tight');
      return;
    }
    panel.hidden = false;
    var size = (width < 140 || height < 150) ? 'corner'
      : width < 160 ? 'sm'
      : width < 190 ? 'md' : 'lg';
    panel.setAttribute('data-size', size);
    if (size === 'corner' && height < 58) panel.setAttribute('data-tight', '1');
    else panel.removeAttribute('data-tight');
    panel.style.fontSize = Math.max(10, Math.min(14, Math.min(width * 0.105, height * 0.14))).toFixed(1) + 'px';
  }

  function fillPanel(mode, s) {
    var pct = s.percent || 0;
    var state = s.state || (mode === 'paused' ? 'PAUSE' : 'RUNNING');
    pState.textContent = state;
    pJob.textContent = cleanJob(s.job);
    pPct.textContent = pct;
    pBar.style.width = pct + '%';
    var layer = s.layer || 0;
    pLayerFull.innerHTML = s.totalLayers
      ? 'Layer <strong>' + layer + '/' + s.totalLayers + '</strong>'
      : 'Layer <strong>' + layer + '</strong>';
    pLayerShort.innerHTML = s.totalLayers
      ? '<strong>' + layer + '/' + s.totalLayers + '</strong>'
      : '<strong>L' + layer + '</strong>';
    pLeftFull.innerHTML = '<strong>' + fmtMin(s.remainingMin) + '</strong> left';
    pLeftShort.innerHTML = '<strong>' + fmtMin(s.remainingMin) + '</strong>';
    var tempsFull = [], tempsShort = [];
    if (s.nozzleC != null) {
      tempsFull.push('Nozzle <strong>' + s.nozzleC + '°C</strong>');
      tempsShort.push('Noz <strong>' + s.nozzleC + '°</strong>');
    }
    if (s.bedC != null) {
      tempsFull.push('Bed <strong>' + s.bedC + '°C</strong>');
      tempsShort.push('Bed <strong>' + s.bedC + '°</strong>');
    }
    pTempsFull.innerHTML = tempsFull.join('<br>');
    pTempsShort.innerHTML = tempsShort.join('<br>');
  }

  function applyMask(mode, s) {
    currentPoly = maskPoly(mode, s);
    var clip = clipValue(currentPoly);
    room.style.clipPath = clip;
    room.style.webkitClipPath = clip;
    debugPoly.setAttribute('points', currentPoly.map(function (p) { return p[0] + ',' + p[1]; }).join(' '));
    if (ROOM_MASK.debug && (mode === 'live' || mode === 'paused')) debugSvg.classList.add('on');
    else debugSvg.classList.remove('on');
    layoutPanel();
  }

  function showFrame(src) {
    img.src = src;
    blurImg.src = src;
    img.classList.add('on');
    room.classList.add('on');
    if (ROOM_MASK.debug) debugSvg.classList.add('on');
    layoutPanel();
  }

  function hideFrame() {
    img.classList.remove('on');
    room.classList.remove('on');
    debugSvg.classList.remove('on');
    blurImg.removeAttribute('src');
  }

  function setMode(mode, s) {
    box.setAttribute('data-s', mode);
    setHidden(hideIdle && (mode === 'idle' || mode === 'offline'));
    applyMask(mode, s);
    if (mode === 'live' || mode === 'paused') {
      badge.textContent = mode === 'paused' ? 'Paused' : (s.state === 'PREPARE' ? 'Warming up' : 'Live');
      job.textContent = cleanJob(s.job);
      var pct = s.percent || 0;
      bar.style.width = pct + '%';
      var parts = ['<span><strong>' + pct + '%</strong> done</span>',
                   '<span><strong>' + fmtMin(s.remainingMin) + '</strong> left</span>'];
      if (s.totalLayers) parts.push('<span>Layer <strong>' + (s.layer || 0) + '/' + s.totalLayers + '</strong></span>');
      if (s.nozzleC != null) parts.push('<span>Nozzle <strong>' + s.nozzleC + '°C</strong></span>');
      if (s.bedC != null) parts.push('<span>Bed <strong>' + s.bedC + '°C</strong></span>');
      stats.innerHTML = parts.join('');
      fillPanel(mode, s);
      room.classList.add('on');
      if (!img.classList.contains('on')) {
        msg.innerHTML = '<span class="mpc-shroom">🍄</span><b>Connecting to the camera…</b>';
      }
      startFrames();
    } else {
      stopFrames();
      hideFrame();
      if (mode === 'offline') {
        badge.textContent = 'Offline';
        msg.innerHTML = '<span class="mpc-shroom">🍄</span><b>Print cam is offline</b>Check back soon.';
      } else {
        badge.textContent = 'Idle';
        msg.innerHTML = '<span class="mpc-shroom">🍄</span><b>The printer is resting</b>' +
          'When Mushbox parts are printing, you can watch them come off the bed live right here.';
      }
    }
  }

  function loadFrame() {
    if (loading || document.hidden) return;
    loading = true;
    var next = new Image();
    next.onload = function () { showFrame(next.src); msg.innerHTML = ''; loading = false; };
    next.onerror = function () { loading = false; };
    next.src = API + '/frame.jpg?t=' + Date.now();
  }
  function startFrames() { if (!frameTimer) { loadFrame(); frameTimer = setInterval(loadFrame, FRAME_MS); } }
  function stopFrames() { clearInterval(frameTimer); frameTimer = null; }

  function poll() {
    fetch(API + '/status.json', { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw 0; return r.json(); })
      .then(function (s) {
        current = s;
        if (!s.online) setMode('offline', s);
        else if (s.printing) setMode(s.state === 'PAUSE' ? 'paused' : 'live', s);
        else setMode('idle', s);
      })
      .catch(function () { setMode('offline', current || {}); });
  }

  if (window.ResizeObserver) new ResizeObserver(layoutPanel).observe(view);
  else window.addEventListener('resize', layoutPanel);

  document.addEventListener('visibilitychange', function () { if (!document.hidden) { poll(); } });
  applyMask('idle', {});
  setMode('idle', {});
  setHidden(hideIdle);
  poll();
  setInterval(poll, STATUS_MS);
})();
