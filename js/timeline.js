'use strict';

/* Zaman çizelgesi: parçalar, klipler, sürükleme, kırpma ve cetvel */
App.timeline = (() => {
  const { h, icon, clamp } = App.util;
  const state = App.state;
  const S = state.S;
  const phone = () => !!App.mobile?.active();
  // Telefon görünümünde iki yanda yarım ekran boşluk: oynatma çizgisi ortada durur
  const pad = () => (phone() ? Math.floor(scroll.clientWidth / 2) : 12);
  const SNAP_PX = 8;
  const MIN_PPS = 4, MAX_PPS = 400;
  let scroll, content, lanes, headers, ruler, playhead, snapLine, zoom;
  const clipEls = new Map();
  let drag = null;
  let followed = null;     // programın ayarladığı yatay kaydırma
  let userScroll = false;  // zaman, kullanıcının kaydırmasından geliyor

  const xOf = t => pad() + t * S.pps;
  const timeAt = clientX => (clientX - content.getBoundingClientRect().left - pad()) / S.pps;

  const init = () => {
    scroll = document.getElementById('tlScroll');
    content = document.getElementById('tlContent');
    lanes = document.getElementById('tlLanes');
    headers = document.getElementById('tlHeaders');
    ruler = document.getElementById('ruler');
    playhead = document.getElementById('playhead');
    snapLine = document.getElementById('snapLine');
    zoom = document.getElementById('zoom');

    App.on('change', render);
    App.on('select', render);
    App.on('assets', () => { for (const el of clipEls.values()) el.sig = ''; render(); });
    App.on('time', updatePlayhead);

    scroll.addEventListener('scroll', () => {
      headers.scrollTop = scroll.scrollTop;
      drawRuler();
      // Telefon görünümünde çizelgeyi kaydırmak zamanı değiştirir
      if (!phone() || drag) return;
      if (followed !== null && Math.abs(scroll.scrollLeft - followed) < 1.5) return;
      followed = null;
      userScroll = true;
      App.player.pause();
      App.player.seek(scroll.scrollLeft / S.pps);
      userScroll = false;
    });
    // İki parmakla yakınlaştırma
    let pinch = null;
    const spread = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) || 1;
    scroll.addEventListener('touchstart', e => {
      if (e.touches.length !== 2) return;
      if (drag) dragEnd();
      pinch = { distance: spread(e.touches), pps: S.pps };
    }, { passive: true });
    scroll.addEventListener('touchmove', e => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      setZoom(pinch.pps * spread(e.touches) / pinch.distance);
    }, { passive: false });
    for (const type of ['touchend', 'touchcancel']) {
      scroll.addEventListener(type, e => { if (e.touches.length < 2) pinch = null; });
    }
    new ResizeObserver(render).observe(scroll);

    document.getElementById('tlRulerRow').addEventListener('pointerdown', startScrub);
    lanes.addEventListener('pointerdown', laneDown);
    scroll.addEventListener('wheel', e => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom(S.pps * Math.exp(-e.deltaY * 0.0016), e.clientX);
    }, { passive: false });

    zoom.addEventListener('input', () => setZoom(MIN_PPS * Math.pow(MAX_PPS / MIN_PPS, zoom.value / 100)));
    syncZoomSlider();

    // Medya kitaplığından veya bilgisayardan sürükleyip bırakma
    scroll.addEventListener('dragover', e => {
      const types = e.dataTransfer.types;
      if (!types.includes('application/x-asset') && !types.includes('Files')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      lanes.querySelectorAll('.lane.drop').forEach(l => l.classList.remove('drop'));
      laneAt(e.clientY)?.classList.add('drop');
    });
    scroll.addEventListener('dragleave', () => lanes.querySelectorAll('.lane.drop').forEach(l => l.classList.remove('drop')));
    scroll.addEventListener('drop', async e => {
      e.preventDefault();
      e.stopPropagation();
      const trackId = laneAt(e.clientY)?.dataset.track;
      lanes.querySelectorAll('.lane.drop').forEach(l => l.classList.remove('drop'));
      let time = Math.max(0, timeAt(e.clientX));
      const id = e.dataTransfer.getData('application/x-asset');
      if (id) return void state.addFromAsset(id, { trackId, time });
      for (const asset of await App.media.importFiles([...e.dataTransfer.files])) {
        const clip = state.addFromAsset(asset.id, { trackId, time });
        if (clip) time = state.endOf(clip);
      }
    });
  };

  const syncZoomSlider = () => { zoom.value = 100 * Math.log(S.pps / MIN_PPS) / Math.log(MAX_PPS / MIN_PPS); };

  const setZoom = (pps, anchorX) => {
    const rect = scroll.getBoundingClientRect();
    const offset = anchorX !== undefined ? anchorX - rect.left : clamp(xOf(S.time) - scroll.scrollLeft, 0, scroll.clientWidth);
    const t = (scroll.scrollLeft + offset - pad()) / S.pps;
    S.pps = clamp(pps, MIN_PPS, MAX_PPS);
    syncZoomSlider();
    render();
    scroll.scrollLeft = xOf(t) - offset;
    drawRuler();
  };

  const fitAll = () => {
    const total = state.duration() || 10;
    S.pps = clamp((scroll.clientWidth - 84) / total, MIN_PPS, MAX_PPS);
    syncZoomSlider();
    scroll.scrollLeft = 0;
    render();
  };

  /* ---------- Çizim ---------- */
  const SLIM = ['text', 'sticker', 'effect', 'censor'];
  const laneHeight = track => {
    if (track.type === 'audio') return phone() ? 44 : 40;
    const clips = state.trackClips(track.id);
    if (clips.length && clips.every(c => SLIM.includes(c.kind))) return phone() ? 34 : 28;
    return phone() ? 58 : 54;
  };

  const headerFor = track => {
    const toggle = (prop, onIcon, offIcon, title) => h('button', {
      class: track[prop] ? 'off' : '', title, html: icon(track[prop] ? offIcon : onIcon),
      onclick: () => { track[prop] = !track[prop]; state.commit(); App.player.requestRender(); }
    });
    const clips = state.trackClips(track.id);
    const only = kind => clips.length && clips.every(c => c.kind === kind);
    const kindIcon = track.type === 'audio' ? 'audio' : track.main ? 'video'
      : only('effect') ? 'effect' : only('censor') ? 'mask' : only('sticker') ? 'sticker' : only('text') ? 'text' : 'media';
    return h('div', { class: 'th', style: `height:${laneHeight(track)}px` },
      h('span', { class: 'kind', title: track.main ? 'Ana parça' : '', html: icon(kindIcon) }),
      track.type === 'visual' ? toggle('hidden', 'eye', 'eyeOff', 'Göster / gizle') : null,
      toggle('muted', 'volume', 'mute', 'Sesi aç / kapat'));
  };

  const render = () => {
    if (!content) return;
    const total = state.duration();
    const width = Math.max(scroll.clientWidth, xOf(total) + (phone() ? pad() : scroll.clientWidth * 0.5));
    content.style.width = `${width}px`;

    const alive = new Set();
    const laneEls = [];
    const headerEls = [h('div', { class: 'th-spacer' })];
    for (const track of S.project.tracks) {
      const lane = h('div', { class: 'lane' + (track.main ? ' main' : ''), 'data-track': track.id, style: `height:${laneHeight(track)}px` });
      const clips = state.trackClips(track.id);
      if (!clips.length) {
        lane.append(h('span', { class: 'empty', style: `line-height:${laneHeight(track)}px` },
          track.type === 'audio' ? (phone() ? 'Ses eklemek için aşağıdan Ses’e dokun' : 'Müzik ve sesleri buraya sürükle')
            : (phone() ? 'Video eklemek için + düğmesine dokun' : 'Video ve fotoğrafları buraya sürükle')));
      }
      for (const clip of clips) {
        lane.append(clipElement(clip, laneHeight(track)));
        alive.add(clip.id);
      }
      laneEls.push(lane);
      headerEls.push(headerFor(track));
    }
    lanes.replaceChildren(...laneEls);
    headers.replaceChildren(...headerEls, h('div', { style: 'height:40px' }));
    headers.scrollTop = scroll.scrollTop;
    for (const id of [...clipEls.keys()]) if (!alive.has(id)) clipEls.delete(id);
    updatePlayhead();
    drawRuler();
  };

  const labelFor = clip => {
    if (clip.kind === 'text') return clip.text.content.replace(/\n/g, ' ');
    if (clip.kind === 'effect') return App.fx.effectName(clip.effect.type);
    if (clip.kind === 'censor') return { pixel: 'Mozaik', blur: 'Bulanık kapatma', color: 'Renkle kapatma' }[clip.censor.mode];
    if (clip.kind === 'sticker') return clip.sticker.drawing ? 'Çizim' : clip.sticker.emoji || App.fx.SHAPES[clip.sticker.shape] || 'Çıkartma';
    const name = App.media.get(clip.assetId)?.name || 'Eksik medya';
    const speed = clip.curve ? ' · Hız eğrisi' : clip.speed !== 1 ? ` · ${+clip.speed.toFixed(2)}x` : '';
    const sound = clip.audioFx !== 'none' ? ` · ${App.audio.VOICE[clip.audioFx]}` : '';
    return `${name}${speed}${sound}`;
  };

  const clipElement = (clip, height) => {
    let el = clipEls.get(clip.id);
    if (!el) {
      el = h('div', { 'data-clip': clip.id },
        h('canvas'), h('div', { class: 'trans' }), h('span', { class: 'label' }),
        h('div', { class: 'handle l' }), h('div', { class: 'handle r' }));
      clipEls.set(clip.id, el);
    }
    const width = Math.max(4, clip.duration * S.pps);
    el.className = `clip ${clip.kind}${state.isSelected(clip.id) ? ' selected' : ''}`;
    el.style.left = `${xOf(clip.start)}px`;
    el.style.width = `${width}px`;
    el.querySelector('.label').textContent = labelFor(clip);
    const trans = el.querySelector('.trans');
    const hasTransition = clip.transition.type !== 'none' && App.render.previousClip(clip);
    trans.style.width = hasTransition ? `${Math.min(clip.transition.dur, clip.duration) * S.pps}px` : '0';

    const asset = App.media.get(clip.assetId);
    const keys = App.kf.times(clip);
    const sig = [Math.round(width), height, clip.in.toFixed(2), clip.speed, JSON.stringify(clip.curve?.points), clip.volume, asset?.id, asset?.thumbs.length, !!asset?.peaks, keys.join()].join('|');
    if (el.sig !== sig) {
      el.sig = sig;
      paintClip(el.querySelector('canvas'), clip, asset, width, height - 4, keys);
    }
    return el;
  };

  const paintClip = (canvas, clip, asset, width, height, keys) => {
    canvas.width = Math.max(1, Math.min(4000, Math.round(width)));
    canvas.height = Math.max(1, height);
    const ctx = canvas.getContext('2d');
    const k = canvas.width / width; // çok uzun kliplerde tuval sıkıştırılır
    const srcAt = x => App.speed.sourceOf(clip, x / k / S.pps);

    if (asset?.thumbs.length) {
      const first = asset.thumbs[0];
      const tile = Math.max(8, first.width * canvas.height / first.height * k);
      for (let x = 0; x < canvas.width; x += tile) {
        const index = asset.kind === 'image' ? 0
          : clamp(Math.floor(srcAt(x + tile / 2) / asset.duration * asset.thumbs.length), 0, asset.thumbs.length - 1);
        ctx.drawImage(asset.thumbs[index], x, 0, tile, canvas.height);
      }
    }
    if (asset?.peaks) {
      const isAudio = clip.kind === 'audio';
      const area = isAudio ? canvas.height : 14;
      if (!isAudio) { ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(0, canvas.height - area, canvas.width, area); }
      ctx.fillStyle = isAudio ? '#6fd3ff' : '#8fe9e0';
      for (let x = 0; x < canvas.width; x += 3) {
        const i = Math.floor(srcAt(x) * App.media.PEAKS_PER_SEC);
        const j = Math.max(i + 1, Math.floor(srcAt(x + 3) * App.media.PEAKS_PER_SEC));
        let peak = 0;
        for (let n = i; n < j && n < asset.peaks.length; n++) peak = Math.max(peak, asset.peaks[n]);
        const bar = Math.max(1, Math.min(1, peak * clip.volume) * (area - 2));
        ctx.fillRect(x, canvas.height - bar - 1, 2, bar);
      }
    }
    // Anahtar kareler
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#000';
    for (const t of keys) {
      if (t < -0.01 || t > clip.duration + 0.01) continue;
      const x = clamp(t * S.pps * k, 5, canvas.width - 5), y = canvas.height - 7;
      ctx.beginPath();
      ctx.moveTo(x, y - 5); ctx.lineTo(x + 5, y); ctx.lineTo(x, y + 5); ctx.lineTo(x - 5, y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  };

  const clock = t => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

  const drawRuler = () => {
    const width = scroll.clientWidth;
    const dpr = window.devicePixelRatio || 1;
    ruler.width = width * dpr;
    ruler.height = 26 * dpr;
    ruler.style.width = `${width}px`;
    const ctx = ruler.getContext('2d');
    ctx.scale(dpr, dpr);
    const steps = [1 / 30, 1 / 6, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
    const major = steps.find(s => s * S.pps >= 76) || 1200;
    const minor = major / 5;
    const left = scroll.scrollLeft;
    ctx.fillStyle = '#8b8b96';
    ctx.strokeStyle = '#4a4a55';
    ctx.font = '10px "Segoe UI", sans-serif';
    ctx.beginPath();
    for (let i = Math.max(0, Math.floor((left - pad()) / S.pps / minor)); ; i++) {
      const t = i * minor;
      const x = Math.round(xOf(t) - left) + 0.5;
      if (x > width) break;
      const isMajor = i % 5 === 0;
      ctx.moveTo(x, 26);
      ctx.lineTo(x, isMajor ? 15 : 21);
      if (isMajor) {
        // Saniyeden kısa adımlarda ara çizgiler kare numarasıyla gösterilir
        const frame = Math.round(t * state.FPS) % state.FPS;
        ctx.fillText(frame ? `${frame}f` : clock(t + 0.001), x + 3, 12);
      }
    }
    ctx.stroke();
    ctx.fillStyle = '#ffd60a';
    for (const m of S.project.markers) {
      const x = xOf(m) - left;
      if (x < -6 || x > width + 6) continue;
      ctx.beginPath();
      ctx.arc(x, 21, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  function updatePlayhead() {
    if (!playhead) return;
    const x = xOf(S.time);
    playhead.style.left = `${x}px`;
    if (phone()) {
      // Çizgi ortada kalır, çizelge altından kayar
      if (!drag && !userScroll) {
        scroll.scrollLeft = S.time * S.pps;
        followed = scroll.scrollLeft;
      }
      return;
    }
    if (S.playing && (x > scroll.scrollLeft + scroll.clientWidth - 60 || x < scroll.scrollLeft)) {
      scroll.scrollLeft = x - 60;
    }
  }

  /* ---------- Etkileşim ---------- */
  const track = (move, up) => {
    const end = e => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      up?.(e);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  function startScrub(e) {
    if (e.button !== 0) return;
    e.preventDefault();
    document.activeElement?.blur(); // açık metin kutusu değişikliğini kaydetsin
    if (phone()) {
      const at = timeAt(e.clientX);
      return swipe(e, () => { App.player.pause(); App.player.seek(at); });
    }
    App.player.pause();
    const apply = ev => {
      let t = timeAt(ev.clientX);
      if (S.snap) t = snapTime(t, snapPoints(null, false)) ?? t;
      App.player.seek(t);
    };
    apply(e);
    track(apply);
  }

  /* Telefon görünümü: dokunmada tarayıcı kendisi kaydırır, fareyle sürükleme burada.
     Kıpırdamadan bırakılırsa dokunuş sayılır. */
  function swipe(e, tap) {
    const from = { x: e.clientX, y: e.clientY, left: scroll.scrollLeft, top: scroll.scrollTop };
    let moved = false;
    track(ev => {
      if (Math.hypot(ev.clientX - from.x, ev.clientY - from.y) > 8) moved = true;
      if (moved && e.pointerType === 'mouse') {
        scroll.scrollLeft = from.left - (ev.clientX - from.x);
        scroll.scrollTop = from.top - (ev.clientY - from.y);
      }
    }, up => { if (!moved && up.type === 'pointerup') tap(); });
  }

  const laneAt = y => [...lanes.children].find(l => {
    const r = l.getBoundingClientRect();
    return y >= r.top && y < r.bottom + 4;
  });

  const snapPoints = (exclude, withPlayhead = true) => {
    const points = [0, ...S.project.markers];
    if (withPlayhead) points.push(S.time);
    const skip = [exclude].flat();
    for (const c of S.project.clips) if (!skip.includes(c.id)) points.push(c.start, state.endOf(c));
    return points;
  };

  const snapTime = (t, points) => {
    let best = null;
    for (const p of points) {
      const d = Math.abs(p - t) * S.pps;
      if (d <= SNAP_PX && (best === null || d < Math.abs(best - t) * S.pps)) best = p;
    }
    return best;
  };

  const showSnap = t => {
    snapLine.style.display = t === null ? 'none' : 'block';
    if (t !== null) snapLine.style.left = `${xOf(t)}px`;
  };

  function laneDown(e) {
    if (e.button !== 0 || drag) return;
    const clipEl = e.target.closest('.clip');
    // Telefon görünümünde yalnız seçili klip sürüklenir; diğerlerine dokunmak seçer
    if (phone() && !(clipEl && state.isSelected(clipEl.dataset.clip))) {
      const id = clipEl?.dataset.clip || null;
      return swipe(e, () => { App.player.pause(); state.select(id); });
    }
    if (!clipEl) {
      if (e.shiftKey) return startMarquee(e);
      state.select(null);
      return startScrub(e);
    }
    e.preventDefault();
    document.activeElement?.blur();
    App.player.pause();
    const clip = state.getClip(clipEl.dataset.clip);
    if (e.ctrlKey || e.metaKey || e.shiftKey) return state.toggleSelect(clip.id);
    const handle = e.target.classList.contains('handle');
    // Çoklu seçimdeki bir klip sürüklenirse hepsi birlikte taşınır
    const group = !handle && state.isSelected(clip.id) && state.selectionIds().length > 1;
    if (!group) state.select(clip.id);
    const mode = handle ? (e.target.classList.contains('l') ? 'trimL' : 'trimR') : group ? 'group' : 'move';
    drag = {
      mode, id: clip.id, x: e.clientX, y: e.clientY, moved: false, newTrack: null,
      orig: { ...clip }, grab: timeAt(e.clientX) - clip.start,
      group: group ? state.selection().map(c => ({ id: c.id, start: c.start })) : null
    };
    track(dragMove, dragEnd);
  }

  /* Shift ile boş alanda sürükleyerek dikdörtgen içindeki klipleri seç */
  function startMarquee(e) {
    e.preventDefault();
    const origin = { x: e.clientX, y: e.clientY };
    const before = state.selectionIds();
    const box = h('div', { class: 'marquee' });
    document.body.append(box);
    track(ev => {
      const l = Math.min(origin.x, ev.clientX), r = Math.max(origin.x, ev.clientX);
      const t = Math.min(origin.y, ev.clientY), b = Math.max(origin.y, ev.clientY);
      Object.assign(box.style, { left: `${l}px`, top: `${t}px`, width: `${r - l}px`, height: `${b - t}px` });
      const inside = [...lanes.querySelectorAll('.clip')].filter(el => {
        const c = el.getBoundingClientRect();
        return c.left < r && c.right > l && c.top < b && c.bottom > t;
      }).map(el => el.dataset.clip);
      state.selectMany([...new Set([...before, ...inside])]);
    }, () => box.remove());
  }

  /* Seçili klipleri birlikte taşı; parçaları değişmez */
  function moveGroup(e) {
    const origin = new Map(drag.group.map(g => [g.id, g.start]));
    const members = drag.group.map(g => state.getClip(g.id)).filter(Boolean);
    const ids = members.map(c => c.id);
    const lead = state.getClip(drag.id);
    for (const c of members) c.start = origin.get(c.id);

    let delta = timeAt(e.clientX) - drag.grab - origin.get(lead.id);
    let snapped = null;
    if (S.snap) {
      const points = snapPoints(ids);
      const start = origin.get(lead.id) + delta;
      const a = snapTime(start, points), b = snapTime(start + lead.duration, points);
      if (a !== null) { delta += a - start; snapped = a; }
      else if (b !== null) { delta += b - start - lead.duration; snapped = b; }
    }

    const main = state.mainTrack();
    const mains = state.isMagnetTrack(main.id) ? members.filter(c => c.trackId === main.id).sort((a, b) => a.start - b.start) : [];
    const rest = members.filter(c => !mains.includes(c));

    if (mains.length) {
      // Ana parçadaki seçililer blok halinde imlecin olduğu sıraya girer
      const others = state.trackClips(main.id).filter(c => !ids.includes(c.id));
      let cursor = 0;
      for (const c of others) { c.start = cursor; cursor += c.duration; }
      const pointer = timeAt(e.clientX);
      others.splice(others.filter(c => c.start + c.duration / 2 < pointer).length, 0, ...mains);
      cursor = 0;
      for (const c of others) { c.start = cursor; cursor += c.duration; }
      if (mains.includes(lead)) delta = lead.start - origin.get(lead.id);
    }

    if (rest.length) {
      const lowest = -Math.min(...rest.map(c => origin.get(c.id)));
      const fixed = c => state.trackClips(c.trackId).filter(o => !ids.includes(o.id));
      const candidates = [Math.max(delta, lowest), 0, lowest];
      for (const c of rest) {
        for (const o of fixed(c)) candidates.push(state.endOf(o) - origin.get(c.id), o.start - origin.get(c.id) - c.duration);
      }
      const valid = d => d >= lowest - 1e-6 && rest.every(c => {
        const start = origin.get(c.id) + d;
        return fixed(c).every(o => state.endOf(o) <= start + 1e-4 || o.start >= start + c.duration - 1e-4);
      });
      const best = candidates.filter(valid).sort((a, b) => Math.abs(a - delta) - Math.abs(b - delta))[0] ?? 0;
      if (Math.abs(best - delta) > 1e-6) snapped = null;
      for (const c of rest) c.start = Math.max(0, origin.get(c.id) + best);
    }
    showSnap(mains.length ? null : snapped);
  }

  function dragMove(e) {
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
    drag.moved = true;
    const clip = state.getClip(drag.id);
    if (!clip) return;
    if (drag.mode === 'move') moveClip(e, clip);
    else if (drag.mode === 'group') moveGroup(e);
    else trimClip(e, clip);
    render();
    App.player.requestRender();
    App.inspector.refresh();
  }

  function moveClip(e, clip) {
    const type = state.trackType(clip.kind);
    const sameType = [...lanes.children].filter(l => state.getTrack(l.dataset.track)?.type === type);
    const first = sameType[0].getBoundingClientRect();
    const last = sameType[sameType.length - 1].getBoundingClientRect();

    drag.newTrack = null;
    lanes.classList.remove('new-top', 'new-bottom');
    if (type === 'visual' && e.clientY < first.top - 6) { drag.newTrack = 'visual'; lanes.classList.add('new-top'); }
    if (type === 'audio' && e.clientY > last.bottom + 6) { drag.newTrack = 'audio'; lanes.classList.add('new-bottom'); }

    const lane = laneAt(e.clientY);
    const target = lane && sameType.includes(lane) ? lane.dataset.track : clip.trackId;
    let start = timeAt(e.clientX) - drag.grab;
    let snapped = null;
    if (S.snap && !state.isMagnetTrack(target)) {
      const points = snapPoints(clip.id);
      const a = snapTime(start, points);
      const b = snapTime(start + clip.duration, points);
      if (a !== null) { start = a; snapped = a; }
      else if (b !== null) { start = b - clip.duration; snapped = b; }
    }
    start = Math.max(0, start);

    clip.trackId = target;
    if (!drag.newTrack && state.isMagnetTrack(target)) {
      // İmlecin bulunduğu yere göre sıraya yerleştir, sonra boşluksuz diz
      const pointer = timeAt(e.clientX);
      const others = state.trackClips(target, clip.id);
      let cursor = 0;
      others.forEach(c => { c.start = cursor; cursor += c.duration; });
      const index = others.filter(c => c.start + c.duration / 2 < pointer).length;
      others.splice(index, 0, clip);
      cursor = 0;
      others.forEach(c => { c.start = cursor; cursor += c.duration; });
      showSnap(null);
    } else {
      clip.start = drag.newTrack ? start : state.freeStart(target, start, clip.duration, clip.id);
      showSnap(snapped !== null && Math.abs(clip.start - start) < 1e-6 ? snapped : null);
      // Klip mıknatıslı parçadan ayrıldıysa orada kalan boşluğu kapat
      const main = state.mainTrack();
      if (state.isMagnetTrack(main.id)) state.pack(main.id, drag.newTrack ? clip.id : undefined);
    }
  }

  function trimClip(e, clip) {
    const o = drag.orig;
    const magnet = state.isMagnetTrack(clip.trackId);
    const length = state.sourceLength(clip);
    const media = Number.isFinite(length);
    const delta = (e.clientX - drag.x) / S.pps;
    const others = state.trackClips(clip.trackId, clip.id);
    let snapped = null;

    if (drag.mode === 'trimL') {
      let start = o.start + delta;
      // Oynatma çizgisi kırpılan kenarı izlediği için yapışma noktalarına katılmaz
      if (S.snap && !magnet) { const s = snapTime(start, snapPoints(clip.id, false)); if (s !== null) { start = s; snapped = s; } }
      const prevEnd = others.filter(c => c.start < o.start).reduce((m, c) => Math.max(m, state.endOf(c)), 0);
      const minStart = Math.max(magnet ? -Infinity : prevEnd, media ? o.start + App.speed.localOf(o, 0) : -Infinity);
      start = clamp(start, minStart, o.start + o.duration - state.MIN_DUR);
      const shift = start - o.start;
      clip.duration = o.duration - shift;
      if (media) clip.in = Math.max(0, App.speed.sourceOf(o, shift));
      App.speed.refresh(clip);
      clip.keyframes = App.kf.shift(o.keyframes, shift);
      clip.start = magnet ? o.start : start;
    } else {
      let end = o.start + o.duration + delta;
      if (S.snap) { const s = snapTime(end, snapPoints(clip.id, false)); if (s !== null) { end = s; snapped = s; } }
      const next = others.find(c => c.start > o.start);
      const maxEnd = Math.min(magnet || !next ? Infinity : next.start, media ? o.start + App.speed.localOf(o, length) : Infinity);
      end = clamp(end, o.start + state.MIN_DUR, maxEnd);
      clip.duration = end - o.start;
      App.speed.refresh(clip);
    }
    if (magnet) state.pack(clip.trackId);
    showSnap(snapped);
    // Kırpılan kenardaki kareyi önizlemede göster
    App.player.seek(drag.mode === 'trimL' ? clip.start : state.endOf(clip) - 1 / state.FPS);
  }

  function dragEnd() {
    if (!drag) return;
    const { moved, newTrack, id, mode } = drag;
    drag = null;
    showSnap(null);
    lanes.classList.remove('new-top', 'new-bottom');
    if (!moved) {
      if (mode === 'group') state.select(id);
      return;
    }
    const clip = state.getClip(id);
    if (clip && newTrack) clip.trackId = state.addTrack(newTrack).id;
    state.commit();
    App.player.requestRender();
  }

  return { init, render, setZoom, fitAll };
})();
