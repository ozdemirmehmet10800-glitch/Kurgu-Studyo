'use strict';

/* Başlatma: düğmeler, klavye kısayolları ve kayıtlı projeyi açma */
(() => {
  const { icon, clamp, fmtTime, toast } = App.util;
  const state = App.state;
  const S = state.S;
  const $ = id => document.getElementById(id);
  const on = (id, fn) => $(id).addEventListener('click', e => { fn(e); e.currentTarget?.blur?.(); });

  document.querySelectorAll('[data-icon]').forEach(el => el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon)));

  const updateTop = () => {
    const name = $('projName');
    if (document.activeElement !== name) name.value = S.project.name;
    $('aspect').value = S.project.aspect;
    $('btnUndo').disabled = !state.canUndo();
    $('btnRedo').disabled = !state.canRedo();
    $('timeTotal').textContent = fmtTime(state.duration());
    updateTime();
  };
  const updateTime = () => { $('timeNow').textContent = fmtTime(S.time); };
  const updateTools = () => {
    $('btnDup').disabled = $('btnDelete').disabled = !state.selected();
    $('btnMulti').classList.toggle('on', state.selectionIds().length > 1);
    $('btnMagnet').classList.toggle('on', S.magnet);
    $('btnSnap').classList.toggle('on', S.snap);
  };

  App.player.init();
  App.preview.init();
  App.timeline.init();
  App.library.init();
  App.inspector.init();
  App.mobile.init();

  App.on('change', () => { App.player.resize(); updateTop(); updateTools(); App.player.requestRender(); });
  App.on('select', () => { updateTools(); App.player.requestRender(); });
  App.on('time', updateTime);
  App.on('assets', () => App.player.requestRender());
  App.on('playstate', () => { $('btnPlay').innerHTML = icon(S.playing ? 'pause' : 'play'); });
  App.on('saved', ok => { $('saveState').textContent = ok ? 'Kaydedildi' : 'Kaydedilemedi'; });

  on('btnPlay', () => App.player.toggle());
  on('btnStart', () => App.player.seek(0));
  on('btnEnd', () => App.player.seek(state.duration()));
  on('btnFull', () => $('canvasWrap').requestFullscreen().catch(() => toast('Tam ekran açılamadı.')));
  $('canvasWrap').addEventListener('click', () => { if (document.fullscreenElement) App.player.toggle(); });
  on('btnUndo', state.undo);
  on('btnRedo', state.redo);
  on('btnSplit', () => state.splitAt());
  on('btnTrimL', () => state.trimSide(-1));
  on('btnTrimR', () => state.trimSide(1));
  on('btnDup', () => state.duplicate());
  on('btnDelete', () => state.remove());
  on('btnMulti', () => (state.selectionIds().length === S.project.clips.length ? state.select(null) : state.selectAll()));
  on('btnFreeze', () => App.tools.freeze());
  on('btnMarker', () => state.toggleMarker());
  on('btnMagnet', () => { S.magnet = !S.magnet; state.commit(); updateTools(); });
  on('btnSnap', () => { S.snap = !S.snap; updateTools(); });
  on('btnFit', () => App.timeline.fitAll());
  on('btnExport', () => App.exporter.open());
  on('btnProjects', () => App.projects.open());

  $('aspect').addEventListener('change', e => { S.project.aspect = e.target.value; state.commit(); e.target.blur(); });
  $('projName').addEventListener('change', e => { S.project.name = e.target.value.trim() || 'Adsız proje'; state.commit(); });

  /* ---------- Dosya ekleme ---------- */
  $('fileInput').addEventListener('change', async e => {
    const files = [...e.target.files];
    e.target.value = '';
    await App.media.importFiles(files);
  });
  window.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
  window.addEventListener('drop', e => {
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    App.media.importFiles([...e.dataTransfer.files]);
  });

  /* ---------- Klavye ---------- */
  window.addEventListener('keydown', e => {
    if (document.querySelector('.modal-bg')) return;
    const el = e.target;
    const typing = el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['range', 'color', 'checkbox'].includes(el.type));
    if (typing) { if (e.key === 'Enter' && el.tagName === 'INPUT') el.blur(); return; }
    const key = e.key.toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    if (e.key.startsWith('Arrow') && (el.tagName === 'SELECT' || el.type === 'range')) return;

    let handled = true;
    if (mod && key === 'z') (e.shiftKey ? state.redo : state.undo)();
    else if (mod && key === 'y') state.redo();
    else if (mod && key === 'c') state.copy();
    else if (mod && key === 'v') state.paste();
    else if (mod && key === 'd') state.duplicate();
    else if (mod && key === 'a') state.selectAll();
    else if (mod || e.altKey) handled = false;
    else if (key === ' ') App.player.toggle();
    else if (key === 's') state.splitAt();
    else if (key === 'q') state.trimSide(-1);
    else if (key === 'w') state.trimSide(1);
    else if (key === 'm') state.toggleMarker();
    else if (key === 'delete' || key === 'backspace') state.remove();
    else if (key === 'arrowleft' || key === 'arrowright') {
      App.player.pause();
      const step = e.shiftKey ? 1 : 1 / state.FPS;
      App.player.seek(Math.round((S.time + (key === 'arrowleft' ? -step : step)) * state.FPS) / state.FPS);
    }
    else if (key === 'home') App.player.seek(0);
    else if (key === 'end') App.player.seek(state.duration());
    else if (key === 'escape') { if (App.preview.picking()) App.preview.cancelPick(); else state.select(null); }
    else handled = false;
    if (handled) e.preventDefault();
  });

  /* ---------- Zaman çizelgesi yüksekliği ---------- */
  $('resizer').addEventListener('pointerdown', e => {
    const handle = e.currentTarget;
    const startY = e.clientY;
    const startH = $('timelinePanel').offsetHeight;
    handle.setPointerCapture(e.pointerId);
    const move = ev => {
      const height = clamp(startH + startY - ev.clientY, 150, window.innerHeight - 260);
      document.documentElement.style.setProperty('--tl-h', `${height}px`);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', () => handle.removeEventListener('pointermove', move), { once: true });
  });

  App.projects.init();
})();
