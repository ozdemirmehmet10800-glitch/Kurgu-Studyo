'use strict';

/* Önizleme oynatıcısı: zaman saati, video/ses öğeleri ve ses karışımı */
App.player = (() => {
  const { clamp } = App.util;
  const state = App.state;
  const S = state.S;
  const pool = new Map(); // klipId -> { el, assetId, node, gain, effect, effectType, still }
  let audioCtx = null;
  let canvas, ctx;
  let anchorTime = 0, anchorStamp = 0;
  let frameRequested = false;
  let loopId = 0;

  const init = () => {
    canvas = document.getElementById('preview');
    ctx = canvas.getContext('2d', { alpha: false });
    resize();
  };

  /* Önizleme tuvali performans için 2/3 çözünürlükte */
  const resize = () => {
    const [w, h] = state.ASPECTS[S.project.aspect];
    const W = Math.round(w * 2 / 3), H = Math.round(h * 2 / 3);
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
      App.emit('resize');
    }
  };

  const dispose = id => {
    const entry = pool.get(id);
    if (!entry) return;
    entry.el.pause();
    entry.node?.disconnect();
    entry.effect?.dispose();
    entry.gain?.disconnect();
    entry.el.removeAttribute('src');
    entry.el.load();
    pool.delete(id);
  };

  const release = assetId => {
    for (const [id, entry] of pool) if (entry.assetId === assetId) dispose(id);
  };

  const entryFor = clip => {
    let entry = pool.get(clip.id);
    if (entry && entry.assetId === clip.assetId) return entry;
    dispose(clip.id);
    const asset = App.media.get(clip.assetId);
    if (!asset) return null;
    const el = document.createElement(clip.kind === 'audio' ? 'audio' : 'video');
    el.preload = 'auto';
    el.playsInline = true;
    el.preservesPitch = false; // dışa aktarılan sesle aynı duyulsun
    el.addEventListener('seeked', requestRender);
    el.addEventListener('loadeddata', requestRender);
    el.src = asset.url;
    entry = { el, assetId: clip.assetId };
    pool.set(clip.id, entry);
    return entry;
  };

  /* Ses yolu: öğe -> ses efekti -> kazanç -> hoparlör */
  const route = (entry, effectType, volume) => {
    if (!audioCtx) {
      entry.el.volume = clamp(volume, 0, 1);
      return;
    }
    if (!entry.node) {
      entry.node = audioCtx.createMediaElementSource(entry.el);
      entry.gain = audioCtx.createGain();
      entry.gain.connect(audioCtx.destination);
      entry.el.volume = 1;
    }
    if (entry.effectType !== effectType) {
      entry.node.disconnect();
      entry.effect?.dispose();
      entry.effect = App.audio.chain(audioCtx, effectType);
      entry.node.connect(entry.effect.input);
      entry.effect.output.connect(entry.gain);
      entry.effectType = effectType;
    }
    entry.gain.gain.value = volume;
  };

  const seekElement = (el, time) => {
    // Sürükleme sırasında üst üste atlama isteği biriktirme
    if (el.seeking) return;
    if (Math.abs(el.currentTime - time) > 0.02) el.currentTime = time;
  };

  /* t anında gereken medya öğelerini hazırla */
  const sync = t => {
    const project = S.project;
    const active = new Map();
    for (const item of App.render.layersAt(project, t)) {
      for (const layer of App.render.mediaLayers(item)) {
        if (layer.clip.kind === 'video') active.set(layer.clip.id, layer);
      }
    }
    // Ses klipleri ve gizli parçadaki videolar (sesleri duyulmaya devam eder)
    for (const clip of project.clips) {
      if (!state.isMedia(clip)) continue;
      if (active.has(clip.id) || t < clip.start || t >= state.endOf(clip)) continue;
      active.set(clip.id, { clip, local: t - clip.start, srcTime: App.speed.sourceOf(clip, t - clip.start) });
    }

    const keep = new Set(active.keys());
    for (const clip of project.clips) {
      if (!state.isMedia(clip) || keep.has(clip.id)) continue;
      // Yaklaşan klipleri önceden yükle
      if (clip.start > t && clip.start - t < 1.5) {
        const entry = entryFor(clip);
        if (entry) {
          entry.el.pause();
          seekElement(entry.el, clip.in);
          keep.add(clip.id);
        }
      }
    }

    for (const [id, layer] of active) {
      const entry = entryFor(layer.clip);
      if (!entry) continue;
      const { el } = entry;
      const track = state.getTrack(layer.clip.trackId);
      const audible = S.playing && !layer.outgoing && !track?.muted;
      route(entry, layer.clip.audioFx, audible ? App.render.gainAt(layer.clip, layer.local) : 0);
      if (S.playing && !layer.frozen) {
        const speed = clamp(App.speed.speedAt(layer.clip, layer.local), 0.0625, 16);
        // Hız eğrisinde her karede ayar yapmak sesi takırdatır; küçük farkları atla
        if (Math.abs(el.playbackRate - speed) > speed * 0.02) el.playbackRate = speed;
        const drift = Math.abs(el.currentTime - layer.srcTime);
        if (!el.seeking && (el.paused ? drift > 0.05 : drift > 0.3 * Math.max(1, speed))) el.currentTime = layer.srcTime;
        if (el.paused) el.play().catch(() => {});
      } else {
        if (!el.paused) el.pause();
        seekElement(el, layer.srcTime);
      }
    }

    for (const id of [...pool.keys()]) {
      if (keep.has(id)) continue;
      const clip = state.getClip(id);
      if (!clip || t < clip.start - 5 || t > state.endOf(clip) + 5) dispose(id);
      else {
        const entry = pool.get(id);
        entry.el.pause();
        if (entry.gain) entry.gain.gain.value = 0;
      }
    }
  };

  const getSource = layer => {
    if (layer.clip.kind === 'image') return App.media.get(layer.clip.assetId)?.image || null;
    const entry = pool.get(layer.clip.id);
    if (!entry) return null;
    const { el } = entry;
    if (el.readyState < 2 || el.seeking) return entry.still || null;
    // Duraklatılmışken son kareyi sakla; atlama sırasında ekran kararmasın
    if (!S.playing) {
      entry.still ||= document.createElement('canvas');
      if (entry.still.width !== el.videoWidth || entry.still.height !== el.videoHeight) {
        entry.still.width = el.videoWidth;
        entry.still.height = el.videoHeight;
      }
      entry.still.getContext('2d').drawImage(el, 0, 0);
    }
    return el;
  };

  /* Zaman çizelgesinin tam sonunda son kare gösterilir */
  const visibleTime = () => {
    const total = state.duration();
    return total > 0 && S.time >= total ? total - 0.001 : S.time;
  };

  const render = () => {
    frameRequested = false;
    if (S.busy) return;
    const t = visibleTime();
    sync(t);
    const boxes = App.render.draw(ctx, canvas.width, canvas.height, S.project, t, getSource);
    App.emit('rendered', boxes);
  };

  function requestRender() {
    if (frameRequested || S.playing) return;
    frameRequested = true;
    requestAnimationFrame(render);
  }

  const tick = id => {
    if (!S.playing || id !== loopId) return;
    const total = state.duration();
    S.time = anchorTime + (performance.now() - anchorStamp) / 1000;
    if (S.time >= total) {
      S.time = total;
      pause();
      App.emit('time');
      return;
    }
    render();
    App.emit('time');
    requestAnimationFrame(() => tick(id));
  };

  const play = () => {
    const total = state.duration();
    if (S.playing || S.busy || total <= 0) return;
    audioCtx ||= new AudioContext();
    audioCtx.resume();
    if (S.time >= total - 0.05) S.time = 0;
    S.playing = true;
    anchorTime = S.time;
    anchorStamp = performance.now();
    App.emit('playstate');
    const id = ++loopId;
    tick(id);
  };

  function pause() {
    if (!S.playing) return;
    S.playing = false;
    for (const entry of pool.values()) {
      entry.el.pause();
      if (entry.gain) entry.gain.gain.value = 0;
    }
    App.emit('playstate');
    requestRender();
  }

  const seek = t => {
    S.time = clamp(t, 0, state.duration());
    anchorTime = S.time;
    anchorStamp = performance.now();
    App.emit('time');
    requestRender();
  };

  return {
    init, resize, play, pause, seek, requestRender, release,
    toggle: () => (S.playing ? pause() : play())
  };
})();
