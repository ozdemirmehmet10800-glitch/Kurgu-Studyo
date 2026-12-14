'use strict';

/* Önizleme üzerinde seçme, taşıma, boyutlandırma ve döndürme */
App.preview = (() => {
  const { clamp } = App.util;
  const state = App.state;
  const S = state.S;
  let viewport, wrap, overlay, ctx;
  let boxes = [];
  let drag = null;
  let guides = { x: false, y: false };
  let picker = null; // önizlemede nokta seçme beklentisi

  const init = () => {
    viewport = document.getElementById('viewport');
    wrap = document.getElementById('canvasWrap');
    overlay = document.getElementById('overlay');
    ctx = overlay.getContext('2d');
    new ResizeObserver(fit).observe(viewport);
    App.on('resize', fit);
    App.on('rendered', list => { boxes = list; paint(); });
    App.on('select', () => { cancelPick(); paint(); });
    App.on('playstate', paint);

    overlay.addEventListener('pointerdown', down);
    overlay.addEventListener('pointermove', move);
    overlay.addEventListener('pointerup', up);
    overlay.addEventListener('pointercancel', up);
    overlay.addEventListener('dblclick', () => {
      if (state.selected()?.kind === 'text') App.inspector.focusText();
    });
    fit();
  };

  const fit = () => {
    const [w, h] = state.ASPECTS[S.project.aspect];
    const k = Math.min(viewport.clientWidth / w, viewport.clientHeight / h);
    wrap.style.width = `${Math.max(0, Math.floor(w * k))}px`;
    wrap.style.height = `${Math.max(0, Math.floor(h * k))}px`;
    const preview = document.getElementById('preview');
    overlay.width = preview.width;
    overlay.height = preview.height;
    App.player.requestRender();
  };

  /* Ekran pikselinin tuval pikselindeki karşılığı */
  const ratio = () => overlay.width / (overlay.getBoundingClientRect().width || 1);

  const selectedBox = () => boxes.find(b => b.id === S.selectedId);

  const toWorld = (box, lx, ly) => ({
    x: box.cx + lx * Math.cos(box.rot) - ly * Math.sin(box.rot),
    y: box.cy + lx * Math.sin(box.rot) + ly * Math.cos(box.rot)
  });

  const handles = box => {
    const k = ratio();
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => toWorld(box, sx * box.w / 2, sy * box.h / 2));
    return { corners, rotate: toWorld(box, 0, -box.h / 2 - 26 * k), top: toWorld(box, 0, -box.h / 2) };
  };

  const paint = () => {
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    const k = ratio();
    ctx.lineWidth = 1.5 * k;
    if (drag) {
      ctx.strokeStyle = '#16d9c9';
      ctx.beginPath();
      if (guides.x) { ctx.moveTo(overlay.width / 2, 0); ctx.lineTo(overlay.width / 2, overlay.height); }
      if (guides.y) { ctx.moveTo(0, overlay.height / 2); ctx.lineTo(overlay.width, overlay.height / 2); }
      ctx.stroke();
    }
    const box = selectedBox();
    if (!box || S.playing) return;
    const { corners, rotate, top } = handles(box);
    ctx.strokeStyle = '#fff';
    ctx.beginPath();
    corners.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.moveTo(top.x, top.y);
    ctx.lineTo(rotate.x, rotate.y);
    ctx.stroke();
    ctx.fillStyle = '#fff';
    for (const p of [...corners, rotate]) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5.5 * k, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  const point = e => {
    const r = overlay.getBoundingClientRect();
    return { x: (e.clientX - r.left) * ratio(), y: (e.clientY - r.top) * ratio() };
  };

  const hit = (box, p) => {
    const dx = p.x - box.cx, dy = p.y - box.cy;
    const lx = dx * Math.cos(-box.rot) - dy * Math.sin(-box.rot);
    const ly = dx * Math.sin(-box.rot) + dy * Math.cos(-box.rot);
    return Math.abs(lx) <= box.w / 2 && Math.abs(ly) <= box.h / 2;
  };

  const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < (App.mobile?.active() ? 22 : 11) * ratio();

  /* Bir sonraki tıklamanın tuvale göre (0-1) konumunu döndürür; vazgeçilirse null */
  const pickPoint = () => new Promise(resolve => {
    cancelPick();
    picker = resolve;
    overlay.style.cursor = 'crosshair';
  });
  function cancelPick(value = null) {
    if (!picker) return;
    const resolve = picker;
    picker = null;
    overlay.style.cursor = 'default';
    resolve(value);
  }

  function down(e) {
    if (e.button !== 0) return;
    App.player.pause();
    const p = point(e);
    if (picker) return cancelPick({ x: p.x / overlay.width, y: p.y / overlay.height });
    let mode = null;
    let box = selectedBox();
    if (box) {
      const h = handles(box);
      if (near(p, h.rotate)) mode = 'rotate';
      else if (h.corners.some(c => near(p, c))) mode = 'scale';
    }
    if (!mode) {
      box = [...boxes].reverse().find(b => hit(b, p));
      state.select(box ? box.id : null);
      if (!box) return;
      mode = 'move';
    }
    const clip = state.getClip(box.id);
    const orig = Object.fromEntries(['x', 'y', 'scale', 'rotation'].map(k => [k, App.kf.get(clip, k)]));
    drag = { mode, clip, start: p, box, orig, moved: false };
    overlay.setPointerCapture(e.pointerId);
  }

  function move(e) {
    if (picker) { overlay.style.cursor = 'crosshair'; return; }
    const p = point(e);
    if (!drag) {
      const box = selectedBox();
      let cursor = boxes.some(b => hit(b, p)) ? 'move' : 'default';
      if (box && !S.playing) {
        const h = handles(box);
        if (near(p, h.rotate)) cursor = 'grab';
        else if (h.corners.some(c => near(p, c))) cursor = 'nwse-resize';
      }
      overlay.style.cursor = cursor;
      return;
    }
    const { mode, clip, start, box, orig } = drag;
    if (!drag.moved && Math.hypot(p.x - start.x, p.y - start.y) < 3 * ratio()) return;
    drag.moved = true;
    guides = { x: false, y: false };
    if (mode === 'move') {
      let x = orig.x + (p.x - start.x) / overlay.width;
      let y = orig.y + (p.y - start.y) / overlay.height;
      const limit = 8 * ratio();
      if (Math.abs(x) * overlay.width < limit) { x = 0; guides.x = true; }
      if (Math.abs(y) * overlay.height < limit) { y = 0; guides.y = true; }
      App.kf.set(clip, 'x', x);
      App.kf.set(clip, 'y', y);
    } else if (mode === 'scale') {
      const d0 = Math.hypot(start.x - box.cx, start.y - box.cy) || 1;
      const d1 = Math.hypot(p.x - box.cx, p.y - box.cy);
      App.kf.set(clip, 'scale', clamp(orig.scale * d1 / d0, 0.05, 8));
    } else {
      const a0 = Math.atan2(start.y - box.cy, start.x - box.cx);
      const a1 = Math.atan2(p.y - box.cy, p.x - box.cx);
      let deg = orig.rotation + (a1 - a0) * 180 / Math.PI;
      deg = ((deg + 540) % 360) - 180;
      const snapped = Math.round(deg / 45) * 45;
      App.kf.set(clip, 'rotation', Math.abs(deg - snapped) < 4 ? snapped : Math.round(deg));
    }
    App.player.requestRender();
    App.inspector.refresh();
  }

  function up() {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    guides = { x: false, y: false };
    if (moved) state.commit();
    paint();
  }

  return { init, fit, pickPoint, cancelPick, picking: () => !!picker };
})();
