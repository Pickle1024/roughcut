export const FILE_RESPONSE_HEADERS: Record<string, string> = {
  "Content-Security-Policy":
    "sandbox allow-scripts; default-src 'none'; img-src data:; media-src data:; font-src data:; style-src 'unsafe-inline' data:; script-src 'unsafe-inline' data:",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex",
};

export function injectOverlay(html: string): string {
  return html.includes("</body>")
    ? html.replace("</body>", `${OVERLAY_SCRIPT}\n</body>`)
    : html + OVERLAY_SCRIPT;
}

export const OVERLAY_SCRIPT = `<script>
(function () {
  'use strict';
  var BLOCK = 'p,h1,h2,h3,h4,h5,h6,li,dt,dd,td,th,img,figure,figcaption,blockquote,pre,table';
  var HIGHLIGHT_MS = 1600;
  var mode = false;
  var styleEl = document.createElement('style');
  styleEl.textContent = '.roughcut-mode, .roughcut-mode * { cursor: crosshair !important; }';
  document.head.appendChild(styleEl);

  function send(msg) {
    try { parent.postMessage(Object.assign({ source: 'roughcut' }, msg), '*'); } catch (e) {}
  }

  function tagNth(el) {
    var n = 1, s = el;
    while ((s = s.previousElementSibling)) { if (s.nodeName === el.nodeName) n++; }
    return n;
  }

  function pathFor(el) {
    var parts = [];
    var node = el;
    while (node && node.nodeType === 1 && node.nodeName.toLowerCase() !== 'body') {
      if (node.id) { parts.unshift('#' + node.id); return parts.join(' > '); }
      parts.unshift(node.nodeName.toLowerCase() + ':nth-of-type(' + tagNth(node) + ')');
      node = node.parentElement;
    }
    if (!parts.length) parts.push('body');
    return parts.join(' > ');
  }

  function docRect(el) {
    var r = el.getBoundingClientRect();
    return {
      left: r.left + window.scrollX,
      top: r.top + window.scrollY,
      width: r.width,
      height: r.height
    };
  }

  function highlight(el) {
    el.scrollIntoView({ block: 'center' });
    el.style.outline = '3px solid #f59e0b';
    el.style.outlineOffset = '2px';
    setTimeout(function () { el.style.outline = ''; el.style.outlineOffset = ''; }, HIGHLIGHT_MS);
  }

  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a') : null;
    if (a) e.preventDefault();
    if (!mode) return;
    var el = (e.target && e.target.closest) ? e.target.closest(BLOCK) : null;
    if (!el) el = document.body;
    var r = el.getBoundingClientRect();
    var text = el.innerText || el.alt || '';
    send({
      type: 'pick',
      payload: {
        path: pathFor(el),
        text: String(text).replace(/\\s+/g, ' ').trim().slice(0, 200),
        xPct: r.width ? ((e.clientX - r.left) / r.width) * 100 : 50,
        yPct: r.height ? ((e.clientY - r.top) / r.height) * 100 : 50,
        rect: docRect(el)
      }
    });
  }, true);

  window.addEventListener('message', function (ev) {
    var d = ev.data || {};
    if (!d || d.source !== 'roughcut') return;
    if (d.type === 'mode' && typeof d.on === 'boolean') {
      mode = d.on;
      document.body.classList.toggle('roughcut-mode', mode);
      return;
    }
    if (d.type === 'jump' && typeof d.path === 'string') {
      var el = null;
      try { el = document.querySelector(d.path); } catch (err) {}
      if (el) highlight(el);
    } else if (d.type === 'locate' && Object.prototype.toString.call(d.paths) === '[object Array]') {
      var rects = [];
      for (var i = 0; i < d.paths.length; i++) {
        var p = d.paths[i];
        var found = null;
        if (typeof p === 'string') {
          try { found = document.querySelector(p); } catch (err) {}
        }
        rects.push({ path: p, rect: found ? docRect(found) : null });
      }
      send({ type: 'rects', rects: rects });
    }
  });

  function reportHeight() {
    send({ type: 'height', height: document.documentElement.scrollHeight });
  }
  if (window.ResizeObserver) {
    new ResizeObserver(reportHeight).observe(document.body);
  }
  window.addEventListener('load', reportHeight);
  reportHeight();
  send({ type: 'ready' });
})();
</script>`;
