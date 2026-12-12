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
  var HIGHLIGHT_MS = 1600;
  var mode = false;
  var hoverImg = null;
  var hideTimer = null;
  var styleEl = document.createElement('style');
  styleEl.textContent = [
    '.roughcut-comment-btn {',
    '  position: absolute; z-index: 2147483647; padding: 4px 10px;',
    '  font: 600 12px system-ui, -apple-system, "Segoe UI", sans-serif; color: #111827;',
    '  background: #f59e0b; border: 2px solid #fff; border-radius: 999px;',
    '  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35); cursor: pointer; }',
    '.roughcut-comment-btn:hover { background: #d97706; }'
  ].join('\\n');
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

  function pickFor(el, xPct, yPct) {
    var r = el.getBoundingClientRect();
    var text = el.innerText || el.alt || '';
    send({
      type: 'pick',
      payload: {
        path: pathFor(el),
        text: String(text).replace(/\\s+/g, ' ').trim().slice(0, 200),
        xPct: r.width ? xPct : 50,
        yPct: r.height ? yPct : 50,
        rect: docRect(el)
      }
    });
  }

  var pickBtn = document.createElement('button');
  pickBtn.type = 'button';
  pickBtn.className = 'roughcut-comment-btn';
  pickBtn.textContent = 'Comment';
  pickBtn.style.display = 'none';
  pickBtn.addEventListener('mousedown', function (e) { e.preventDefault(); });
  pickBtn.addEventListener('mouseenter', function () { if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; } });
  pickBtn.addEventListener('click', function (e) {
    e.preventDefault();
    e.stopPropagation();
    var el = hoverImg;
    hidePickBtn();
    if (mode && el && el.isConnected) pickFor(el, 50, 50);
  });
  document.body.appendChild(pickBtn);

  function hidePickBtn() {
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    hoverImg = null;
    pickBtn.style.display = 'none';
  }

  function showPickBtn(el) {
    hoverImg = el;
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    var r = docRect(el);
    pickBtn.style.display = 'block';
    pickBtn.style.left = Math.max(r.left + r.width - pickBtn.offsetWidth - 6, r.left) + 'px';
    pickBtn.style.top = Math.max(r.top + 6, 0) + 'px';
  }

  document.addEventListener('mouseover', function (e) {
    if (!mode) return;
    var img = (e.target && e.target.closest) ? e.target.closest('img') : null;
    if (img) {
      showPickBtn(img);
    } else if (hoverImg && e.target !== pickBtn) {
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = setTimeout(hidePickBtn, 250);
    }
  }, true);

  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a') : null;
    if (a) e.preventDefault();
    if (!mode) return;
    var el = (e.target && e.target.closest) ? e.target.closest('img') : null;
    if (!el) return;
    var r = el.getBoundingClientRect();
    pickFor(
      el,
      r.width ? ((e.clientX - r.left) / r.width) * 100 : 50,
      r.height ? ((e.clientY - r.top) / r.height) * 100 : 50
    );
  }, true);

  // --- Selected text comments -------------------------------------------------
  // A non-collapsed text selection gets a Comment button above its first line.
  // The exact range (element paths + textContent offsets) is snapshotted when the
  // button shows, so the anchor survives the selection being cleared by the form.
  var selBtn = document.createElement('button');
  selBtn.type = 'button';
  selBtn.className = 'roughcut-comment-btn roughcut-sel-btn';
  selBtn.textContent = 'Comment';
  selBtn.style.display = 'none';
  selBtn.addEventListener('mousedown', function (e) { e.preventDefault(); });
  selBtn.addEventListener('click', function (e) {
    e.preventDefault();
    e.stopPropagation();
    var snap = selSnap;
    hideSelBtn();
    if (mode && snap) {
      send({
        type: 'pickSelection',
        payload: {
          startPath: snap.startPath, startOffset: snap.startOffset,
          endPath: snap.endPath, endOffset: snap.endOffset, text: snap.text
        }
      });
    }
  });
  document.body.appendChild(selBtn);

  var selSnap = null;
  var selDebounce = null;

  function hideSelBtn() {
    if (selDebounce) { clearTimeout(selDebounce); selDebounce = null; }
    selSnap = null;
    selBtn.style.display = 'none';
  }

  function elementFor(node) {
    return node && node.nodeType === 3 ? node.parentElement : node;
  }

  // Offset of (node, offsetInNode) within el's full textContent.
  function textOffset(el, node, offsetInNode) {
    var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
    var n, pos = 0;
    while ((n = walker.nextNode())) {
      if (n === node) return pos + offsetInNode;
      pos += n.nodeValue.length;
    }
    return -1;
  }

  function snapshotSelection() {
    var sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
    var r = sel.getRangeAt(0);
    var startEl = elementFor(r.startContainer);
    var endEl = elementFor(r.endContainer);
    if (!startEl || !endEl) return null;
    if (!startEl.closest || !startEl.closest('body')) return null;
    if (startEl.closest('.roughcut-comment-btn')) return null;
    var so = textOffset(startEl, r.startContainer, r.startOffset);
    var eo = textOffset(endEl, r.endContainer, r.endOffset);
    if (so < 0 || eo < 0) return null;
    var text = String(sel).replace(/\\s+/g, ' ').trim().slice(0, 500);
    if (!text) return null;
    var rects = [];
    var crs = r.getClientRects();
    for (var i = 0; i < crs.length; i++) {
      if (crs[i].width > 0 && crs[i].height > 0) {
        rects.push({
          left: crs[i].left + window.scrollX, top: crs[i].top + window.scrollY,
          width: crs[i].width, height: crs[i].height
        });
      }
    }
    if (!rects.length) rects.push(docRect(startEl));
    return {
      startPath: pathFor(startEl), startOffset: so,
      endPath: pathFor(endEl), endOffset: eo,
      text: text, rects: rects
    };
  }

  function onSelectionSettled() {
    selDebounce = null;
    if (!mode) return;
    var snap = snapshotSelection();
    if (!snap) { selSnap = null; selBtn.style.display = 'none'; return; }
    selSnap = snap;
    // Measure after making it visible: offsetHeight is 0 while display:none.
    selBtn.style.display = 'block';
    var first = snap.rects[0];
    var bw = selBtn.offsetWidth, bh = selBtn.offsetHeight;
    // Above the first line so the mobile selection menu never covers it.
    var top = first.top - bh - 8;
    if (top < 0) top = first.top + first.height + 8;
    selBtn.style.left = Math.max(Math.min(first.left, document.documentElement.clientWidth - bw - 4), 4) + 'px';
    selBtn.style.top = top + 'px';
  }

  document.addEventListener('selectionchange', function () {
    if (!mode) return;
    if (selDebounce) clearTimeout(selDebounce);
    selDebounce = setTimeout(onSelectionSettled, 250);
  });
  window.addEventListener('scroll', hideSelBtn, true);
  window.addEventListener('resize', hideSelBtn);

  function resolveTextPosition(path, offset) {
    var el = null;
    try { el = document.querySelector(path); } catch (err) {}
    if (!el) return null;
    var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
    var n, pos = 0, last = null;
    while ((n = walker.nextNode())) {
      if (pos + n.nodeValue.length >= offset) return { node: n, offset: offset - pos };
      pos += n.nodeValue.length;
      last = n;
    }
    if (offset === pos && last) return { node: last, offset: last.nodeValue.length };
    return null;
  }

  function resolveRange(sel) {
    var s = resolveTextPosition(sel.startPath, sel.startOffset);
    var e = resolveTextPosition(sel.endPath, sel.endOffset);
    if (!s || !e) return null;
    var r = document.createRange();
    try {
      r.setStart(s.node, s.offset);
      r.setEnd(e.node, e.offset);
    } catch (err) { return null; }
    if (r.collapsed) return null;
    return r;
  }

  function rangeRects(r) {
    var rects = [];
    var crs = r.getClientRects();
    for (var i = 0; i < crs.length; i++) {
      if (crs[i].width > 0 && crs[i].height > 0) {
        rects.push({
          left: crs[i].left + window.scrollX, top: crs[i].top + window.scrollY,
          width: crs[i].width, height: crs[i].height
        });
      }
    }
    return rects;
  }

  window.addEventListener('message', function (ev) {
    var d = ev.data || {};
    if (!d || d.source !== 'roughcut') return;
    if (d.type === 'mode' && typeof d.on === 'boolean') {
      mode = d.on;
      if (!mode) { hidePickBtn(); hideSelBtn(); }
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
    } else if (d.type === 'locateSelections' && Object.prototype.toString.call(d.items) === '[object Array]') {
      var out = [];
      for (var j = 0; j < d.items.length; j++) {
        var it = d.items[j];
        var res = { id: typeof it.id === 'string' ? it.id : '', ok: false, rects: [] };
        if (res.id && typeof it.startPath === 'string' && typeof it.endPath === 'string') {
          var rg = resolveRange(it);
          if (rg) {
            // The stored quote must match what the range actually contains;
            // anything else means the file changed and we must not highlight.
            // Case-insensitive: CSS text-transform makes selection.toString()
            // return rendered case while range.toString() returns source case.
            var foundText = rg.toString().replace(/\\s+/g, ' ').trim().slice(0, 500).toLowerCase();
            var wantText = String(it.text == null ? '' : it.text).replace(/\\s+/g, ' ').trim().slice(0, 500).toLowerCase();
            if (foundText === wantText) {
              res.ok = true;
              res.rects = rangeRects(rg);
              if (!res.rects.length) res.ok = false;
            }
          }
        }
        out.push(res);
      }
      send({ type: 'selectionRects', items: out });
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
