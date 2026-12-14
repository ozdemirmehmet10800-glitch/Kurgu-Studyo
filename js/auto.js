'use strict';

/* Otomatik işler: müziği konuşmada kısma, otomatik montaj ve kişiyi izleyen kadraj */
App.auto = (() => {
  const { h, clamp, clone, toast, modal, confirmBox } = App.util;
  const state = App.state;
  const S = state.S;

  /* ====================== Müziği konuşmada kısma ====================== */
  const FRAME = 0.02;
  const LEVELS = { low: 0.5, mid: 0.25, high: 0.1 };

  /* 20 ms'lik güç değerlerinden sesin duyulduğu aralıklar (saniye) */
  const speechRanges = powers => {
    const db = powers.map(p => 10 * Math.log10(p + 1e-12));
    if (!db.length) return [];
    const sorted = [...db].sort((a, b) => a - b);
    const quiet = sorted[Math.floor(sorted.length * 0.1)], loud = sorted[Math.floor((sorted.length - 1) * 0.95)];
    if (loud < -50) return [];
    const threshold = loud - quiet < 6 ? loud - 20 : clamp(quiet + (loud - quiet) * 0.4, loud - 28, loud - 6);
    const runs = [];
    db.forEach((v, i) => {
      if (v <= threshold) return;
      const last = runs[runs.length - 1];
      // Kelime aralarındaki kısa duraklarda müzik inip çıkmasın
      if (last && (i - last[1]) * FRAME < 0.6) last[1] = i + 1;
      else runs.push([i, i + 1]);
    });
    return runs.filter(([a, b]) => (b - a) * FRAME >= 0.2).map(([a, b]) => [a * FRAME, b * FRAME]);
  };

  const unduck = clip => {
    if (!clip.duck) return;
    delete clip.keyframes.volume;
    clip.volume = clip.duck.base;
    delete clip.duck;
  };

  /* Konuşma aralıklarında sesi indiren anahtar kareler */
  const duckKeys = (duration, ranges, base, low) => {
    const DOWN = 0.25, UP = 0.45;
    const merged = [];
    for (const [a, b] of ranges) {
      const last = merged[merged.length - 1];
      if (last && a - DOWN <= last[1] + UP) last[1] = Math.max(last[1], b);
      else merged.push([a, b]);
    }
    const keys = [];
    const add = (t, v) => {
      t = clamp(t, 0, duration);
      const last = keys[keys.length - 1];
      if (last && t - last.t < 0.05) last.v = Math.min(last.v, v);
      else keys.push({ t, v });
    };
    for (const [a, b] of merged) {
      if (a - DOWN > 0) add(a - DOWN, base);
      add(a, low);
      add(b, low);
      if (b + UP < duration) add(b + UP, base);
    }
    return keys;
  };

  const duck = async (clipId, strength) => {
    const clip = state.getClip(clipId);
    if (!clip || !state.isMedia(clip)) return;
    if (clip.keyframes.volume && !clip.duck) return toast('Bu klipte elle eklenmiş ses anahtar kareleri var; önce onları kaldır.', true);
    App.player.pause();
    const others = clone(S.project);
    others.clips = others.clips.filter(c => c.id !== clipId && state.isMedia(c));
    toast('Konuşmalar aranıyor…');
    const mix = others.clips.length ? await App.exporter.mixAudio(others, state.duration()) : null;
    for (const asset of App.media.list()) asset.audioPromise = null;
    const current = state.getClip(clipId);
    if (!current) return;
    const ranges = mix ? speechRanges(App.smart.powers(mix, current.start, Math.min(mix.duration, state.endOf(current)))) : [];
    if (!ranges.length) return toast('Bu ses sürerken başka bir konuşma veya ses bulunamadı.');
    unduck(current);
    const base = current.volume;
    current.keyframes.volume = duckKeys(current.duration, ranges, base, base * LEVELS[strength]);
    current.kfEase = 'linear';
    current.duck = { base, strength };
    state.commit();
    App.emit('select');
    toast(`Müzik ${ranges.length} bölümde kısılacak. Geri almak için Ctrl+Z.`);
  };

  const duckControls = (clip, { section, button, hint, segmented }) => [
    section('MÜZİĞİ KONUŞMADA KIS'),
    segmented({ low: 'Az', mid: 'Orta', high: 'Çok' }, clip.duck?.strength || '', v => duck(clip.id, v)),
    clip.duck ? button('Kısmayı kaldır', () => { unduck(clip); state.commit(); App.emit('select'); }) : null,
    hint('Bu parçayı müzik kabul eder; diğer seslerin duyulduğu yerlerde kendiliğinden kısar. Klipleri taşırsan tekrar bas.')
  ];

  /* ====================== Otomatik montaj ====================== */
  const STYLES = {
    dynamic: { name: 'Hareketli', shot: 1.5, shortest: 0.8, transitions: ['zoom', 'slide', 'zoomBlurT', 'slideU', 'white', 'glitchT'], blend: 0.35, zoom: 0.18, filter: 'vivid', title: { in: 'pop', inDur: 0.4 } },
    calm: { name: 'Sakin', shot: 3.5, shortest: 2.4, transitions: ['dissolve'], blend: 0.8, zoom: 0.1, filter: 'orig', title: { in: 'fade', inDur: 0.8 } },
    cinema: { name: 'Sinematik', shot: 4, shortest: 3, transitions: ['black', 'dissolve'], blend: 0.9, zoom: 0.12, filter: 'cinema', title: { in: 'zoomOut', inDur: 1 } }
  };

  const MIN_SONG = 5;

  /* Kesme anları: hedef uzunluğa en yakın vuruş, vuruş yoksa sabit süre */
  const cutTimes = (style, beats, { count, total }) => {
    const times = [0];
    while (total ? times[times.length - 1] < total - 0.01 : times.length <= count) {
      const from = times[times.length - 1];
      const wanted = from + style.shot;
      const near = beats.filter(b => b >= from + style.shortest && b <= from + style.shot * 1.8)
        .sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))[0];
      let next = near ?? wanted;
      // Sonda çok kısa bir parça kalacaksa öncekine ekle
      if (total && total - next < style.shortest) next = total;
      times.push(next);
    }
    return times;
  };

  const montage = async ({ media, music, style: key, length, aspect, title, decorate }) => {
    const style = STYLES[key];
    const items = media.map(id => App.media.get(id)).filter(a => a && a.kind !== 'audio');
    if (!items.length) { toast('En az bir video veya fotoğraf seç.', true); return false; }
    const song = music ? App.media.get(music) : null;
    // Çizelgeyi boşaltmadan önce denetle: efekt sesi gibi kısa dosyalarla montaj olmaz
    if (song && song.duration < MIN_SONG) { toast(`Müzik en az ${MIN_SONG} saniye olmalı.`, true); return false; }
    let beats = [];
    if (song) {
      const buffer = await App.media.decodeAudio(song);
      if (buffer) beats = App.audio.beats(buffer, 0, buffer.duration);
      song.audioPromise = null;
    }
    let total = length === 'auto' ? 0 : Number(length);
    if (total && song) total = Math.min(total, song.duration);
    let times = cutTimes(style, beats, { count: items.length, total });
    if (song && times[times.length - 1] > song.duration) {
      times = times.filter(t => t < song.duration - style.shortest);
      times.push(song.duration);
    }

    App.player.pause();
    S.project.aspect = aspect;
    S.project.clips = [];
    S.project.markers = [];
    const main = state.mainTrack();
    const uses = new Map();
    let start = 0;
    for (let i = 0; i < times.length - 1; i++) {
      const asset = items[i % items.length];
      let duration = times[i + 1] - times[i];
      let speed = 1, from = 0;
      if (asset.kind === 'video') {
        const used = uses.get(asset.id) || 0;
        uses.set(asset.id, used + 1);
        if (asset.duration < duration) {
          // Kısa video biraz yavaşlatılır; yine yetmezse parça kısalır
          speed = clamp(asset.duration / duration, 0.5, 1);
          duration = asset.duration / speed;
        } else {
          // Aynı videonun her kullanımında farklı bir bölümü
          from = (asset.duration - duration) * ((0.2 + used * 0.618) % 1);
        }
      }
      const ends = [1, 1 + style.zoom];
      if (i % 2) ends.reverse();
      S.project.clips.push(state.makeClip({
        kind: asset.kind, assetId: asset.id, trackId: main.id, start, duration, in: from, speed,
        fit: 'cover', volume: song ? 0 : 1, kfEase: 'linear',
        filters: Object.assign(state.defaultFilters(), App.render.FILTERS[style.filter].v, { preset: style.filter }),
        keyframes: { scale: [{ t: 0, v: ends[0] }, { t: duration, v: ends[1] }] },
        transition: { type: i ? style.transitions[(i - 1) % style.transitions.length] : 'none', dur: Math.min(style.blend, duration / 2) }
      }));
      start += duration;
    }
    if (title.trim()) {
      const track = state.addTrack('visual');
      S.project.clips.push(state.makeClip({
        kind: 'text', trackId: track.id, start: 0, duration: Math.min(3, start),
        text: { ...state.TEXT_DEFAULTS, content: title.trim(), size: 110, stroke: 6, shadow: 12 },
        anim: { in: style.title.in, inDur: style.title.inDur, out: 'fade', outDur: 0.5, loop: 'none' }
      }));
    }
    if (song) {
      const track = S.project.tracks.find(t => t.type === 'audio') || state.addTrack('audio');
      const duration = Math.min(song.duration, start);
      S.project.clips.push(state.makeClip({ kind: 'audio', assetId: song.id, trackId: track.id, start: 0, duration, fadeIn: 0.2, fadeOut: Math.min(1.5, duration / 4) }));
    }
    decorate?.(start);
    S.time = 0;
    state.selectMany([]);
    state.commit();
    App.emit('select');
    App.emit('time');
    return true;
  };

  const openMontage = () => {
    const visuals = App.media.list().filter(a => a.kind !== 'audio');
    if (!visuals.length) return toast('Önce Medya sekmesinden video veya fotoğraf ekle.');
    App.player.pause();
    App.mobile.close();
    const checks = visuals.map(a => ({ id: a.id, box: h('input', { type: 'checkbox', checked: true }), name: a.name }));
    const option = (value, label, selected) => h('option', { value, selected }, label);
    const sounds = App.media.list().filter(a => a.kind === 'audio' && a.duration >= MIN_SONG);
    const longest = [...sounds].sort((a, b) => b.duration - a.duration)[0];
    const music = h('select', {}, option('', 'Müziksiz', !longest), sounds.map(a => option(a.id, a.name, a === longest)));
    const file = h('input', { type: 'file', accept: 'audio/*,.mp3,.m4a,.wav,.ogg,.flac', hidden: true });
    file.addEventListener('change', async () => {
      const [asset] = await App.media.importFiles([...file.files]);
      if (asset?.kind !== 'audio') return;
      music.append(option(asset.id, asset.name, true));
      music.value = asset.id;
    });
    const style = h('select', {}, Object.entries(STYLES).map(([k, v]) => option(k, v.name, k === 'dynamic')));
    const length = h('select', {}, [['auto', 'Her görüntü bir kez'], ['15', '15 saniye'], ['30', '30 saniye'], ['60', '60 saniye']].map(([k, v]) => option(k, v, k === 'auto')));
    const aspect = h('select', {}, Object.keys(state.ASPECTS).map(k => option(k, k, k === S.project.aspect)));
    const title = h('input', { type: 'text', placeholder: 'Başlık (isteğe bağlı)', 'aria-label': 'Başlık' });
    const row = (label, control) => h('div', { class: 'row wide' }, h('label', {}, label), control);
    const m = modal();
    const create = h('button', { class: 'btn primary' }, 'Oluştur');
    create.addEventListener('click', async () => {
      create.disabled = true;
      create.textContent = 'Hazırlanıyor…';
      try {
        const done = await montage({
          media: checks.filter(c => c.box.checked).map(c => c.id), music: music.value,
          style: style.value, length: length.value, aspect: aspect.value, title: title.value
        });
        if (!done) return;
        m.close();
        toast('Montaj hazır. Beğenmezsen Ctrl+Z ile geri al.');
      } catch (err) {
        console.error(err);
        toast(`Montaj yapılamadı: ${err.message}`, true);
      } finally {
        create.disabled = false;
        create.textContent = 'Oluştur';
      }
    });
    m.el.append(...[
      h('h2', {}, 'Otomatik montaj'),
      h('div', { class: 'pick-list' }, checks.map(c => h('label', { class: 'check' }, c.box, c.name))),
      row('Müzik', music),
      h('button', { class: 'btn', onclick: () => file.click() }, '📁 Cihazdan müzik seç'), file,
      row('Tarz', style), row('Uzunluk', length), row('Oran', aspect), row('Başlık', title),
      S.project.clips.length ? h('p', { class: 'muted' }, 'Zaman çizelgesindeki klipler kaldırılıp yerine montaj konur. Ctrl+Z ile geri alınır.') : null,
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: m.close }, 'Vazgeç'), create)
    ].filter(Boolean));
  };

  /* ====================== Otomatik kadraj ====================== */
  const STEP = 0.2, SMOOTH = 0.6, LONG = 384;

  /* Maskedeki kişinin yatay ağırlık merkezi ve baş-omuz yüksekliği (0-1) */
  const locate = (alpha, w, hh) => {
    let sum = 0, sx = 0, count = 0, top = -1, bottom = -1;
    for (let y = 0; y < hh; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) {
        const v = alpha[y * w + x];
        if (v < 128) continue;
        row++;
        sx += x;
        sum++;
      }
      count += row;
      if (row > w * 0.01) { if (top < 0) top = y; bottom = y; }
    }
    if (count < w * hh * 0.005) return null;
    return { x: (sx / sum + 0.5) / w, y: (top + (bottom - top) * 0.35) / hh };
  };

  /* Boşlukları komşu değerlerle doldurup kamera hareketi gibi yumuşatır */
  const smoothPath = (found, step) => {
    const known = found.map((p, i) => (p ? i : -1)).filter(i => i >= 0);
    if (!known.length) return null;
    const filled = found.map((p, i) => {
      if (p) return p;
      const before = [...known].reverse().find(k => k < i), after = known.find(k => k > i);
      if (before === undefined) return found[after];
      if (after === undefined) return found[before];
      const t = (i - before) / (after - before);
      return { x: found[before].x + (found[after].x - found[before].x) * t, y: found[before].y + (found[after].y - found[before].y) * t };
    });
    const sigma = SMOOTH / step, radius = Math.ceil(sigma * 2.5);
    return filled.map((_, i) => {
      let x = 0, y = 0, total = 0;
      for (let k = -radius; k <= radius; k++) {
        const p = filled[clamp(i + k, 0, filled.length - 1)];
        const weight = Math.exp(-(k * k) / (2 * sigma * sigma));
        x += p.x * weight; y += p.y * weight; total += weight;
      }
      return { x: x / total, y: y / total };
    });
  };

  /* Düz giden bölümlerdeki gereksiz anahtar kareleri at */
  const thin = (points, tolerance = 0.004) => {
    if (points.length < 3) return points;
    const out = [points[0]];
    let anchor = 0;
    for (let i = 2; i < points.length; i++) {
      const a = points[anchor], b = points[i];
      const fits = points.slice(anchor + 1, i).every(p => {
        const t = (p.t - a.t) / (b.t - a.t || 1);
        return Math.abs(a.x + (b.x - a.x) * t - p.x) < tolerance && Math.abs(a.y + (b.y - a.y) * t - p.y) < tolerance;
      });
      if (!fits) { anchor = i - 1; out.push(points[anchor]); }
    }
    out.push(points[points.length - 1]);
    return out;
  };

  /* Klipteki kişiyi örnek karelerde bulur: [{t (klip içi), x, y (kaynakta 0-1)}] veya null */
  const findPerson = async (clip, progress, signal) => {
    const asset = App.media.get(clip.assetId);
    const k = Math.min(1, LONG / Math.max(asset.width, asset.height));
    const w = Math.max(64, Math.round(asset.width * k / 4) * 4), hh = Math.max(64, Math.round(asset.height * k / 4) * 4);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = hh;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const matter = await App.matte.matterFor(w, hh);
    const look = async source => {
      ctx.drawImage(source, 0, 0, w, hh);
      return locate(await matter(ctx.getImageData(0, 0, w, hh).data), w, hh);
    };
    let video = null;
    try {
      if (asset.kind === 'image') {
        let at = null;
        for (let i = 0; i < 3; i++) at = await look(asset.image);
        return at && [{ t: 0, ...at }];
      }
      video = await App.exporter.loadVideo(asset.url);
      const count = Math.max(2, Math.ceil(clip.duration / STEP) + 1);
      const step = clip.duration / (count - 1);
      const found = [];
      for (let i = 0; i < count; i++) {
        if (signal.cancelled) throw new DOMException('İptal edildi', 'AbortError');
        const source = App.speed.sourceOf(clip, Math.min(clip.duration - 0.001, i * step));
        await App.exporter.seekTo(video, clamp(source + 0.001, 0, asset.duration - 0.001));
        found.push(await look(video));
        progress(i / count);
      }
      const path = smoothPath(found, step);
      return path && path.map((p, i) => ({ t: i * step, ...p }));
    } finally {
      matter.release();
      if (video) App.exporter.dropVideo(video);
    }
  };

  /* Kişiyi yeni orandaki çerçevenin ortasında tutacak konum anahtar kareleri */
  const frameClip = (clip, path, aspect) => {
    const asset = App.media.get(clip.assetId);
    const [W, H] = state.ASPECTS[aspect];
    const k = (asset.width / asset.height) / (W / H);
    const wide = Math.max(1, k), tall = Math.max(1, 1 / k); // doldurulan görüntünün çerçeveye oranı
    const place = p => {
      const px = clip.flipH ? 1 - p.x : p.x, py = clip.flipV ? 1 - p.y : p.y;
      return {
        t: p.t,
        x: clamp(-(px - 0.5) * wide, -(wide - 1) / 2, (wide - 1) / 2),
        // Baş-omuz hizası çerçevenin biraz üstünde kalsın
        y: clamp(-(py - 0.5) * tall - 0.08, -(tall - 1) / 2, (tall - 1) / 2)
      };
    };
    Object.assign(clip, { fit: 'cover', scale: 1, x: 0, y: 0, crop: { l: 0, t: 0, r: 0, b: 0 } });
    for (const prop of ['x', 'y', 'scale']) delete clip.keyframes[prop];
    if (!path) return;
    const points = thin(path.map(place));
    if (points.length < 2) { Object.assign(clip, { x: points[0].x, y: points[0].y }); return; }
    clip.keyframes.x = points.map(p => ({ t: p.t, v: p.x }));
    clip.keyframes.y = points.map(p => ({ t: p.t, v: p.y }));
    clip.kfEase = 'linear';
  };

  const reframeClips = async (ids, aspect, progress = () => {}, signal = {}) => {
    const clips = ids.map(state.getClip).filter(c => c && (c.kind === 'video' || c.kind === 'image') && App.media.get(c.assetId));
    const paths = [];
    for (const [i, clip] of clips.entries()) {
      paths.push(await findPerson(clip, p => progress((i + p) / clips.length, `Kişi aranıyor: klip ${i + 1} / ${clips.length}`), signal));
    }
    S.project.aspect = aspect;
    clips.forEach((clip, i) => {
      const current = state.getClip(clip.id);
      if (current) frameClip(current, paths[i], aspect);
    });
    state.commit();
    App.emit('select');
    return { total: clips.length, found: paths.filter(Boolean).length };
  };

  const openReframe = () => {
    const main = state.trackClips(state.mainTrack().id).filter(c => c.kind === 'video' || c.kind === 'image');
    if (!main.length) return toast('Ana parçada video veya fotoğraf yok.');
    App.player.pause();
    App.mobile.close();
    const run = async aspect => {
      m.close();
      if (!(await App.matte.ensureEngine())) return;
      const progressBox = modal();
      try {
        const result = await App.exporter.withProgress(progressBox, 'Otomatik kadraj',
          (progress, signal) => reframeClips(main.map(c => c.id), aspect, progress, signal));
        toast(result.found === result.total ? 'Kadraj ayarlandı. Geri almak için Ctrl+Z.'
          : `${result.total - result.found} klipte insan bulunamadı; onlar ortalandı.`);
      } catch (err) {
        if (err.name !== 'AbortError') { console.error(err); toast(`Kadraj yapılamadı: ${err.message || err}`, true); }
      } finally {
        progressBox.close();
      }
    };
    const m = modal();
    m.el.append(
      h('h2', {}, 'Otomatik kadraj'),
      h('p', { class: 'muted' }, `Videonun oranını değiştirir ve kişiyi çerçevede tutar. Ana parçadaki ${main.length} klibin konumu, ölçeği ve kırpması yeniden ayarlanır. Yalnızca insanları izler.`),
      h('div', { class: 'seg' },
        [['9:16', 'Dikey 9:16'], ['1:1', 'Kare 1:1'], ['4:5', '4:5'], ['16:9', 'Yatay 16:9']]
          .map(([value, label]) => h('button', { onclick: () => run(value) }, label))),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: m.close }, 'Vazgeç')));
  };

  return { duck, unduck, duckControls, speechRanges, duckKeys, montage, openMontage, cutTimes, openReframe, reframeClips, locate, thin };
})();
