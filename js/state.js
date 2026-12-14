'use strict';

/* Proje modeli, düzenleme işlemleri, geri al/yinele ve otomatik kayıt */
App.state = (() => {
  const { uid, clamp, clone, debounce, toast } = App.util;

  const MIN_DUR = 0.1;
  const FPS = 30;
  const ASPECTS = { '9:16': [1080, 1920], '16:9': [1920, 1080], '1:1': [1080, 1080], '4:5': [1080, 1350], '4:3': [1440, 1080], '21:9': [1920, 822] };
  const SPEED_MIN = 0.1, SPEED_MAX = 8;

  const makeTrack = (type, main = false) => ({ id: uid('tr'), type, main, muted: false, hidden: false });

  const newProject = () => ({
    version: 2,
    id: uid('proj'),
    name: 'Adsız proje',
    aspect: '16:9',
    background: '#000000',
    background2: '#1b2a6b',
    bgMode: 'color',
    // Sıra: listenin başı en üst katman. Görsel parçalar önce, ses parçaları sonda.
    tracks: [makeTrack('visual', true), makeTrack('audio')],
    markers: [],
    clips: []
  });

  const S = {
    project: newProject(),
    selectedId: null,
    extra: [],        // çoklu seçimde birincil dışındaki klipler
    time: 0,
    playing: false,
    pps: 60,          // zaman çizelgesinde saniye başına piksel
    snap: true,
    magnet: true,
    clipboard: null,
    busy: false       // dışa aktarma sırasında
  };

  /* ---------- Sorgular ---------- */
  const getClip = id => S.project.clips.find(c => c.id === id) || null;
  const selected = () => getClip(S.selectedId);
  const getTrack = id => S.project.tracks.find(t => t.id === id) || null;
  const mainTrack = () => S.project.tracks.find(t => t.main);
  const endOf = c => c.start + c.duration;
  const selectionIds = () => [...new Set([S.selectedId, ...S.extra])].filter(id => id && getClip(id));
  const selection = () => selectionIds().map(getClip);
  const isSelected = id => id === S.selectedId || S.extra.includes(id);
  /* Kodun tek bir klibi seçtiği yerler çoklu seçimi bırakır */
  const focus = id => { S.selectedId = id; S.extra = []; };
  const trackClips = (trackId, excludeId) => S.project.clips
    .filter(c => c.trackId === trackId && c.id !== excludeId)
    .sort((a, b) => a.start - b.start);
  const duration = () => S.project.clips.reduce((m, c) => Math.max(m, endOf(c)), 0);
  const trackType = kind => (kind === 'audio' ? 'audio' : 'visual');
  const isMagnetTrack = trackId => S.magnet && getTrack(trackId)?.main;
  const isMedia = c => c.kind === 'video' || c.kind === 'audio';
  /* Kaynağın saniye cinsinden uzunluğu (diğer klip türleri sınırsız) */
  const sourceLength = c => (isMedia(c) ? (App.media.get(c.assetId)?.duration ?? Infinity) : Infinity);

  const isFree = (trackId, start, dur, excludeId) =>
    trackClips(trackId, excludeId).every(c => endOf(c) <= start + 1e-4 || c.start >= start + dur - 1e-4);

  /* İstenen konuma en yakın boş başlangıç noktası */
  const freeStart = (trackId, desired, dur, excludeId) => {
    desired = Math.max(0, desired);
    if (isFree(trackId, desired, dur, excludeId)) return desired;
    const candidates = [0];
    for (const c of trackClips(trackId, excludeId)) candidates.push(endOf(c), c.start - dur);
    return candidates
      .filter(s => s >= 0 && isFree(trackId, s, dur, excludeId))
      .sort((a, b) => Math.abs(a - desired) - Math.abs(b - desired))[0] ?? desired;
  };

  const addTrack = type => {
    const track = makeTrack(type);
    if (type === 'visual') S.project.tracks.unshift(track);
    else S.project.tracks.push(track);
    return track;
  };

  /* Verilen aralıkta boş olan bir parça bul, yoksa yenisini aç */
  const pickTrack = (type, start, dur, skipMain) => {
    const list = S.project.tracks.filter(t => t.type === type && !(skipMain && t.main));
    if (type === 'visual') list.reverse(); // alttan üste doğru dene
    return list.find(t => isFree(t.id, start, dur) && !trackClips(t.id).some(c => c.kind === 'effect')) || addTrack(type);
  };

  /* ---------- Klip oluşturma ---------- */
  const defaultFilters = () => ({
    preset: 'orig', brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0, sepia: 0, grayscale: 0, vignette: 0,
    exposure: 0, temperature: 0, tint: 0, highlights: 0, shadows: 0, sharpness: 0, fade: 0,
    whites: 0, blacks: 0, brilliance: 0, clarity: 0, denoise: 0, grain: 0, amount: 100,
    gainR: 0, gainG: 0, gainB: 0 // otomatik renk dengesi ve renk eşleştirmenin kanal çarpanları
  });

  const TEXT_DEFAULTS = {
    content: 'Metin yaz', font: 'Segoe UI', size: 90, color: '#ffffff', bold: true, italic: false, align: 'center',
    stroke: 0, strokeColor: '#000000', bg: 0, bgColor: '#000000', shadow: 0, glow: 0, glowColor: '#00e5ff',
    spacing: 0, lineHeight: 1.22, karaoke: false, karaokeColor: '#ffd60a'
  };

  const makeClip = props => Object.assign({
    id: uid('clip'),
    trackId: null,
    assetId: null,
    kind: 'video',
    start: 0,
    duration: 3,
    in: 0,
    speed: 1,
    curve: null,
    stab: null,
    matte: null,
    censor: null,
    smooth: false,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    audioFx: 'none',
    x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false, fit: 'contain',
    crop: { l: 0, t: 0, r: 0, b: 0 },
    blend: 'source-over',
    mask: { type: 'none', x: 0, y: 0, size: 0.7, rotation: 0, feather: 0, invert: false },
    chroma: { on: false, color: '#00ff00', strength: 35, softness: 15, spill: 60 },
    keyframes: {},
    kfEase: 'smooth',
    filters: defaultFilters(),
    anim: { in: 'none', inDur: 0.5, out: 'none', outDur: 0.5, loop: 'none' },
    transition: { type: 'none', dur: 0.6 },
    text: null,
    caption: false,
    sticker: null,
    effect: null
  }, props);

  /* Eski sürümde kaydedilmiş klipleri yeni alanlarla tamamla */
  const hydrate = clip => {
    const base = makeClip({});
    const out = { ...base, ...clip };
    for (const key of ['filters', 'anim', 'transition', 'crop', 'mask', 'chroma']) out[key] = { ...base[key], ...clip[key] };
    if (clip.censor) out.censor = { ...clip.censor };
    out.keyframes = clip.keyframes || {};
    if (clip.text) out.text = { ...TEXT_DEFAULTS, ...clip.text };
    return out;
  };

  const migrate = project => {
    const base = newProject();
    const out = { ...base, ...project, version: 2 };
    out.clips = (project.clips || []).map(hydrate);
    return out;
  };

  const place = clip => {
    S.project.clips.push(clip);
    focus(clip.id);
    commit();
    App.emit('select');
    return clip;
  };

  const addFromAsset = (assetId, opts = {}) => {
    const asset = App.media.get(assetId);
    if (!asset) return;
    const dur = asset.kind === 'image' ? 4 : Math.max(MIN_DUR, asset.duration);
    const type = trackType(asset.kind);

    // Boş projeye ilk görsel eklenirken tuval oranını ona uydur
    if (type === 'visual' && !S.project.clips.some(c => c.kind === 'video' || c.kind === 'image') && asset.width) {
      const r = asset.width / asset.height;
      S.project.aspect = r > 2.1 ? '21:9' : r > 1.55 ? '16:9' : r > 1.2 ? '4:3' : r > 0.9 ? '1:1' : r > 0.7 ? '4:5' : '9:16';
    }

    let track = opts.trackId ? getTrack(opts.trackId) : null;
    if (track && track.type !== type) track = null;
    let start = opts.time;
    if (!track) {
      if (type === 'visual') {
        track = mainTrack();
        start ??= trackClips(track.id).reduce((m, c) => Math.max(m, endOf(c)), 0);
      } else {
        start ??= S.time;
        track = pickTrack('audio', start, dur);
      }
    }
    start ??= S.time;

    const clip = makeClip({ trackId: track.id, assetId, kind: asset.kind, duration: dur });
    if (isMagnetTrack(track.id)) {
      // Mıknatıs açıkken bırakılan noktaya göre araya yerleştir
      const before = trackClips(track.id).find(c => c.start + c.duration / 2 > start);
      clip.start = before ? before.start - 1e-3 : start;
    } else {
      clip.start = freeStart(track.id, start, dur);
    }
    return place(clip);
  };

  const addText = (style, extra = {}) => {
    const start = extra.start ?? S.time, dur = extra.duration ?? 3;
    const track = extra.trackId ? getTrack(extra.trackId) : pickTrack('visual', start, dur, true);
    const { y = 0, ...textStyle } = style;
    return place(makeClip({
      kind: 'text', y, ...extra, trackId: track.id, start, duration: dur,
      text: { ...TEXT_DEFAULTS, ...textStyle }
    }));
  };

  const addSticker = sticker => {
    const dur = 3;
    const track = pickTrack('visual', S.time, dur, true);
    return place(makeClip({ kind: 'sticker', trackId: track.id, start: S.time, duration: dur, sticker }));
  };

  /* Oynatma çizgisindeki görüntünün sonuna kadar (en az 3 sn) süren bir üst katman klibi */
  const addLayer = props => {
    const under = trackClips(mainTrack().id).find(c => S.time >= c.start && S.time < endOf(c));
    const dur = props.duration ?? (under ? Math.max(1, endOf(under) - S.time) : 3);
    const track = addTrack('visual');
    return place(makeClip({ ...props, trackId: track.id, start: S.time, duration: dur }));
  };
  const addCensor = censor => addLayer({ kind: 'censor', censor: { shape: 'ellipse', mode: 'pixel', strength: 60, w: 0.28, h: 0.2, ...censor } });
  const addOverlay = assetId => addLayer({ kind: 'image', assetId, duration: 3, scale: 0.35 });
  const addDrawing = (drawing, x, y) => addLayer({ kind: 'sticker', sticker: { drawing }, x, y });

  /* Efektler altındaki her şeye uygulanır; bu yüzden en üstteki efekt parçasına eklenir */
  const addEffect = type => {
    const dur = 3;
    const top = S.project.tracks[0];
    const reusable = top.type === 'visual' && !top.main && trackClips(top.id).every(c => c.kind === 'effect') && isFree(top.id, S.time, dur);
    const track = reusable ? top : addTrack('visual');
    return place(makeClip({ kind: 'effect', trackId: track.id, start: S.time, duration: dur, effect: { type, intensity: 60 } }));
  };

  /* ---------- Düzenleme işlemleri ---------- */
  const select = id => {
    if (S.selectedId === id && !S.extra.length) return;
    focus(id);
    App.emit('select');
  };
  /* İlk sıradaki klip birincil olur */
  const selectMany = ids => {
    S.selectedId = ids[0] || null;
    S.extra = ids.slice(1);
    App.emit('select');
  };
  const toggleSelect = id => {
    const ids = selectionIds();
    selectMany(ids.includes(id) ? ids.filter(i => i !== id) : [id, ...ids]);
  };
  const selectAll = () => selectMany([...new Set([...selectionIds(), ...S.project.clips.map(c => c.id)])]);

  const snapFrame = t => Math.round(t * FPS) / FPS;
  const inside = (c, t) => !!c && t > c.start + MIN_DUR / 2 && t < endOf(c) - MIN_DUR / 2;

  /* Bölme ve kesme işlemlerinin hedefi: seçili klip, yoksa çizginin altındaki */
  const clipAt = t => {
    if (inside(selected(), t)) return selected();
    return trackClips(mainTrack().id).find(c => inside(c, t)) || S.project.clips.find(c => inside(c, t)) || null;
  };

  /* Klibi t anında ikiye ayırır; geçmişe yazmaz */
  const cut = (clip, t) => {
    const offset = t - clip.start;
    const right = clone(clip);
    right.id = uid('clip');
    right.start = t;
    right.duration = endOf(clip) - t;
    if (isMedia(clip)) right.in = App.speed.sourceOf(clip, offset);
    right.fadeIn = 0;
    right.anim.in = 'none';
    right.transition.type = 'none';
    [clip.keyframes, right.keyframes] = App.kf.split(clip, offset);
    // Kelime zamanları yalnızca bölünmemiş alt yazıda geçerlidir
    delete clip.words;
    delete right.words;
    clip.duration = offset;
    clip.fadeOut = 0;
    clip.anim.out = 'none';
    App.speed.refresh(clip);
    App.speed.refresh(right);
    S.project.clips.push(right);
    return right;
  };

  const splitAt = (t = S.time) => {
    t = snapFrame(t);
    const clip = clipAt(t);
    if (!clip) return toast('Bölmek için oynatma çizgisini bir klibin üzerine getir.');
    focus(cut(clip, t).id);
    commit();
    App.emit('select');
  };

  /* Klibin oynatma çizgisinin solunda (-1) veya sağında (1) kalan kısmını sil */
  const trimSide = direction => {
    const t = snapFrame(S.time);
    const clip = clipAt(t);
    if (!clip) return toast('Oynatma çizgisini bir klibin üzerine getir.');
    const start = clip.start;
    const right = cut(clip, t);
    const doomed = direction < 0 ? clip : right;
    const kept = direction < 0 ? right : clip;
    S.project.clips = S.project.clips.filter(c => c !== doomed);
    focus(kept.id);
    commit();
    if (direction < 0 && isMagnetTrack(kept.trackId)) S.time = start;
    App.emit('select');
    App.emit('time');
  };

  /* id verilmezse seçili bütün klipler silinir */
  const remove = id => {
    const ids = id ? [id] : selectionIds();
    if (!ids.length) return;
    S.project.clips = S.project.clips.filter(c => !ids.includes(c.id));
    S.extra = S.extra.filter(i => !ids.includes(i));
    if (ids.includes(S.selectedId)) S.selectedId = S.extra.shift() || null;
    commit();
    App.emit('select');
  };

  /* Geçmişe yazmadan kopya ekler */
  const insertCopy = (source, start, trackId) => {
    const copy = clone(source);
    copy.id = uid('clip');
    let track = getTrack(trackId);
    if (!track || track.type !== trackType(copy.kind)) track = pickTrack(trackType(copy.kind), start, copy.duration, copy.kind !== 'video' && copy.kind !== 'image');
    copy.trackId = track.id;
    if (isMagnetTrack(track.id)) {
      copy.start = start - 1e-3;
    } else {
      if (!isFree(track.id, start, copy.duration)) track = pickTrack(track.type, start, copy.duration, true);
      copy.trackId = track.id;
      copy.start = Math.max(0, start);
    }
    copy.transition.type = 'none';
    S.project.clips.push(copy);
    return copy;
  };

  /* Klipleri aralarındaki boşlukları koruyarak at anına ekler */
  const insertGroup = (sources, at) => {
    const ordered = [...sources].sort((a, b) => a.start - b.start);
    const origin = ordered[0].start;
    const added = ordered.map((source, i) => {
      // Mıknatıslı parçaya gelen kopyalar yan yana kalsın
      const magnet = ordered.length > 1 && isMagnetTrack(source.trackId);
      return insertCopy(source, magnet ? at + i * 1e-6 : at + source.start - origin, source.trackId);
    });
    focus(added[0].id);
    S.extra = added.slice(1).map(c => c.id);
    commit();
    App.emit('select');
  };

  /* Klibi t anına araya sokar; aynı parçadaki sonraki klipler sağa kayar (kareyi dondur) */
  const insertShift = (clip, t) => {
    for (const c of trackClips(clip.trackId)) if (c.start >= t - 1e-3) c.start += clip.duration;
    clip.start = t;
    place(clip);
  };

  const duplicate = () => {
    const clips = selection();
    if (!clips.length) return toast('Önce bir klip seç.');
    insertGroup(clips, Math.max(...clips.map(endOf)));
  };
  const copy = () => {
    const clips = selection();
    if (!clips.length) return;
    S.clipboard = clone(clips);
    toast(clips.length > 1 ? `${clips.length} klip kopyalandı.` : 'Klip kopyalandı.');
  };
  const paste = () => {
    if (!S.clipboard) return;
    if (S.clipboard.some(c => c.assetId && !App.media.get(c.assetId))) return toast('Kopyalanan medya bu projede yok.', true);
    insertGroup(S.clipboard, S.time);
  };

  /* Sabit hız; varsa hız eğrisi kalkar */
  const setSpeed = (clip, speed) => {
    const used = App.speed.span(clip);
    const before = clip.duration;
    clip.curve = null;
    clip.speed = clamp(speed, SPEED_MIN, SPEED_MAX);
    clip.duration = Math.max(MIN_DUR, used / clip.speed);
    clip.keyframes = App.kf.stretch(clip.keyframes, clip.duration / before);
    delete clip.words;
    if (isMagnetTrack(clip.trackId)) pack(clip.trackId);
  };

  /* ---------- İşaretçiler ---------- */
  const toggleMarker = (t = S.time) => {
    t = snapFrame(t);
    const markers = S.project.markers;
    const index = markers.findIndex(m => Math.abs(m - t) < 0.08);
    if (index >= 0) markers.splice(index, 1);
    else markers.push(t);
    markers.sort((a, b) => a - b);
    commit();
  };
  const addMarkers = list => {
    const all = [...S.project.markers, ...list.map(snapFrame)].sort((a, b) => a - b);
    S.project.markers = all.filter((m, i) => !i || m - all[i - 1] > 0.08);
    commit();
  };
  const clearMarkers = () => { S.project.markers = []; commit(); };

  const removeAsset = assetId => {
    S.project.clips = S.project.clips.filter(c => c.assetId !== assetId);
    focus(selected() ? S.selectedId : null);
    App.media.remove(assetId);
    // Silinen medya geri alınamayacağı için geçmişi sıfırla
    resetHistory();
    commit();
    App.emit('select');
  };

  /* Parçadaki klipleri boşluksuz diz */
  const pack = (trackId, excludeId) => {
    let cursor = 0;
    for (const c of trackClips(trackId, excludeId)) {
      c.start = cursor;
      cursor += c.duration;
    }
  };

  /* Çakışmaları çöz, mıknatıslı parçayı sıkıştır, boş parçaları kaldır */
  const normalize = () => {
    const p = S.project;
    for (const track of p.tracks) {
      if (isMagnetTrack(track.id)) { pack(track.id); continue; }
      let cursor = 0;
      for (const c of trackClips(track.id)) {
        if (c.start < cursor) c.start = cursor;
        cursor = endOf(c);
      }
    }
    const used = new Set(p.clips.map(c => c.trackId));
    const audio = p.tracks.filter(t => t.type === 'audio');
    const keepAudio = audio.some(t => used.has(t.id)) ? null : audio[0]?.id;
    p.tracks = p.tracks.filter(t => t.main || used.has(t.id) || t.id === keepAudio);
    if (!p.tracks.some(t => t.type === 'audio')) p.tracks.push(makeTrack('audio'));
  };

  /* ---------- Geçmiş ---------- */
  let history = [JSON.stringify(S.project)];
  let cursor = 0;

  const resetHistory = () => { history = []; cursor = -1; };

  const commit = () => {
    normalize();
    const snap = JSON.stringify(S.project);
    if (snap !== history[cursor]) {
      history = history.slice(0, cursor + 1);
      history.push(snap);
      if (history.length > 150) history.shift();
      cursor = history.length - 1;
      save();
    }
    changed();
  };

  const changed = () => {
    S.time = clamp(S.time, 0, duration());
    App.emit('change');
  };

  const restore = index => {
    if (index < 0 || index >= history.length) return;
    cursor = index;
    S.project = JSON.parse(history[cursor]);
    if (!selected()) S.selectedId = null;
    S.extra = S.extra.filter(id => getClip(id));
    save();
    changed();
    App.emit('select');
  };
  const undo = () => restore(cursor - 1);
  const redo = () => restore(cursor + 1);
  const canUndo = () => cursor > 0;
  const canRedo = () => cursor < history.length - 1;

  /* ---------- Kayıt ---------- */
  const flush = async () => {
    try {
      await App.projects.save(S.project);
      App.emit('saved', true);
    } catch (err) {
      console.warn('Kayıt başarısız', err);
      App.emit('saved', false);
    }
  };
  const save = debounce(flush, 400);

  const load = project => {
    S.project = project ? migrate(project) : newProject();
    focus(null);
    S.time = 0;
    resetHistory();
    commit();
    App.emit('select');
    App.emit('time');
  };

  return {
    S, MIN_DUR, FPS, ASPECTS, SPEED_MIN, SPEED_MAX, TEXT_DEFAULTS,
    newProject, makeClip, getClip, selected, getTrack, mainTrack, trackClips, endOf, duration, trackType, isMagnetTrack, isMedia, sourceLength,
    selection, selectionIds, isSelected, selectMany, toggleSelect, selectAll,
    addCensor, addOverlay, addDrawing,
    isFree, freeStart, addTrack, pickTrack, defaultFilters, addFromAsset, addText, addSticker, addEffect,
    select, clipAt, cut, splitAt, trimSide, remove, duplicate, insertShift, copy, paste, setSpeed, pack,
    toggleMarker, addMarkers, clearMarkers, removeAsset,
    commit, undo, redo, canUndo, canRedo, load, flush
  };
})();
