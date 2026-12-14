'use strict';

/* Görüntü çözümleme: hareket takibi ve görüntü sabitleme */
App.motion = (() => {
  const { h, clamp, clone, toast, modal } = App.util;
  const state = App.state;
  const S = state.S;

  /* Tuvaldeki görüntünün parlaklık değerleri */
  const gray = (ctx, w, h_) => {
    const { data } = ctx.getImageData(0, 0, w, h_);
    const out = new Float32Array(w * h_);
    for (let i = 0; i < out.length; i++) out[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
    return { data: out, w, h: h_ };
  };

  const canvasFor = (w, h_) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h_;
    return canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  };

  const sizeWithin = (w, h_, long) => {
    const k = long / Math.max(w, h_);
    return [Math.round(w * k), Math.round(h_ * k)];
  };

  /* Üç komşu değerden en uygun noktanın kesirli kayması */
  const peak = (left, mid, right) => {
    const bend = left - 2 * mid + right;
    return Math.abs(bend) < 1e-9 ? 0 : clamp((left - right) / (2 * bend), -0.5, 0.5);
  };

  /* ====================== Hareket takibi ====================== */
  const RADIUS = 18, REACH = 36, TRACK_FPS = 15;

  /* Şablon: ortalaması çıkarılmış örnekler */
  const patch = (image, cx, cy) => {
    const values = [];
    for (let y = -RADIUS; y <= RADIUS; y += 2) {
      for (let x = -RADIUS; x <= RADIUS; x += 2) values.push(image.data[(cy + y) * image.w + cx + x]);
    }
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const out = Float32Array.from(values, v => v - mean);
    const norm = Math.sqrt(out.reduce((a, b) => a + b * b, 0));
    return { data: out, norm, deviation: norm / Math.sqrt(out.length) };
  };

  /* Normalleştirilmiş çapraz ilinti (-1..1): parlaklık değişiminden etkilenmez */
  const similarity = (image, template, cx, cy) => {
    let sum = 0, square = 0, dot = 0, n = 0;
    for (let y = -RADIUS; y <= RADIUS; y += 2) {
      const row = (cy + y) * image.w + cx;
      for (let x = -RADIUS; x <= RADIUS; x += 2) {
        const v = image.data[row + x];
        sum += v;
        square += v * v;
        dot += v * template.data[n++];
      }
    }
    const norm = Math.sqrt(Math.max(0, square - sum * sum / n));
    return norm < 1e-3 ? -1 : dot / (norm * template.norm);
  };

  const createTracker = (image, x, y) => {
    const inX = v => clamp(Math.round(v), RADIUS, image.w - 1 - RADIUS);
    const inY = v => clamp(Math.round(v), RADIUS, image.h - 1 - RADIUS);
    const start = { x: inX(x), y: inY(y) };
    const original = patch(image, start.x, start.y);
    let recent = original;
    // Şablon kenara sığmıyorsa tıklanan nokta ile merkez farkı korunur
    const offset = { x: x - start.x, y: y - start.y };
    const at = { x: start.x, y: start.y, vx: 0, vy: 0, lost: 0 };

    return {
      detail: original.deviation,
      next: frame => {
        const reach = at.lost ? REACH * 2 : REACH;
        const px = inX(at.x + at.vx), py = inY(at.y + at.vy);
        let best = { score: -2, x: px, y: py };
        const score = (cx, cy) => Math.max(similarity(frame, original, cx, cy), similarity(frame, recent, cx, cy) * 0.97);
        for (let cy = inY(py - reach); cy <= inY(py + reach); cy++) {
          for (let cx = inX(px - reach); cx <= inX(px + reach); cx++) {
            // Uzaktaki benzer desenlere atlamamak için küçük bir uzaklık cezası
            const value = score(cx, cy) - Math.hypot(cx - px, cy - py) * 0.0004;
            if (value > best.score) best = { score: value, x: cx, y: cy };
          }
        }
        if (best.score < 0.5) {
          at.lost++;
          at.vx = at.vy = 0;
          return { x: at.x + offset.x, y: at.y + offset.y, found: false };
        }
        const fine = (dx, dy) => peak(score(inX(best.x - dx), inY(best.y - dy)), score(best.x, best.y), score(inX(best.x + dx), inY(best.y + dy)));
        const nx = best.x + fine(1, 0), ny = best.y + fine(0, 1);
        at.vx = at.lost ? 0 : nx - at.x;
        at.vy = at.lost ? 0 : ny - at.y;
        Object.assign(at, { x: nx, y: ny, lost: 0 });
        if (best.score > 0.75) {
          const fresh = patch(frame, best.x, best.y);
          const data = fresh.data.map((v, i) => v * 0.25 + recent.data[i] * 0.75);
          recent = { data, norm: Math.sqrt(data.reduce((a, b) => a + b * b, 0)) };
        }
        return { x: nx + offset.x, y: ny + offset.y, found: true };
      },
      lost: () => at.lost
    };
  };

  /* Klibi, altındaki videoda point noktasını izleyecek anahtar karelere bağlar */
  const follow = async (clipId, point, progress = () => {}, signal = {}) => {
    const clip = state.getClip(clipId);
    const project = clone(S.project);
    const level = id => project.tracks.findIndex(t => t.id === id);
    const own = level(clip.trackId);
    project.clips = project.clips.filter(c => (c.kind === 'video' || c.kind === 'image') && level(c.trackId) > own);

    const [aw, ah] = state.ASPECTS[project.aspect];
    const [w, hh] = sizeWithin(aw, ah, 480);
    const ctx = canvasFor(w, hh);
    const scene = App.exporter.compositor(project, w, hh);
    const frame = async t => { await scene.draw(ctx, t); return gray(ctx, w, hh); };

    const step = 1 / TRACK_FPS;
    const last = state.endOf(clip) - 1 / state.FPS;
    const origin = clamp(S.time, clip.start, last);
    const covered = t => project.clips.some(c => t >= c.start && t < state.endOf(c));
    try {
      if (!covered(origin)) throw new Error('Bu anda klibin altında video veya fotoğraf yok.');
      const first = await frame(origin);
      const target = { x: point.x * w, y: point.y * hh };
      if (createTracker(first, target.x, target.y).detail < 6) {
        throw new Error('Seçtiğin noktada belirgin bir ayrıntı yok. Köşesi veya kenarı olan bir yere tıkla.');
      }
      const ahead = [], behind = [];
      for (let t = origin + step; t <= last + 1e-6; t += step) ahead.push(t);
      for (let t = origin - step; t >= clip.start - 1e-6; t -= step) behind.push(Math.max(clip.start, t));
      const total = ahead.length + behind.length || 1;
      const samples = [{ t: origin, x: target.x, y: target.y }];
      const lostAt = [];
      let count = 0;
      for (const times of [ahead, behind]) {
        const tracker = createTracker(first, target.x, target.y);
        for (const t of times) {
          if (signal.cancelled) throw new DOMException('İptal edildi', 'AbortError');
          if (!covered(t)) break;
          const found = tracker.next(await frame(t));
          if (found.found) samples.push({ t, x: found.x, y: found.y });
          progress(++count / total, 'Hedef izleniyor…');
          if (tracker.lost() > TRACK_FPS) { lostAt.push(t); break; }
        }
      }
      const current = state.getClip(clipId);
      if (!current) return null;
      samples.sort((a, b) => a.t - b.t);
      const pickLocal = origin - current.start;
      const base = { x: App.kf.valueAt(current, 'x', pickLocal), y: App.kf.valueAt(current, 'y', pickLocal) };
      // Titremeyi azaltmak için komşu örneklerle hafif yumuşatma
      const smooth = (prop, i) => {
        if (i === 0 || i === samples.length - 1) return samples[i][prop];
        return samples[i - 1][prop] * 0.25 + samples[i][prop] * 0.5 + samples[i + 1][prop] * 0.25;
      };
      current.keyframes.x = samples.map((s, i) => ({ t: s.t - current.start, v: base.x + (smooth('x', i) - target.x) / w }));
      current.keyframes.y = samples.map((s, i) => ({ t: s.t - current.start, v: base.y + (smooth('y', i) - target.y) / hh }));
      current.kfEase = 'linear';
      current.tracked = base;
      state.commit();
      return { samples: samples.length, lostAt };
    } finally {
      scene.dispose();
    }
  };

  const track = async clipId => {
    const clip = state.getClip(clipId);
    if (!clip) return;
    App.player.pause();
    if (S.time < clip.start || S.time >= state.endOf(clip)) App.player.seek(clip.start);
    toast('Videoda takip edilecek noktaya tıkla. Vazgeçmek için Esc.');
    const point = await App.preview.pickPoint();
    if (!point) return;
    const m = modal();
    try {
      const result = await App.exporter.withProgress(m, 'Hareket takibi', (progress, signal) => follow(clipId, point, progress, signal));
      if (result) {
        toast(result.lostAt.length
          ? `Takip eklendi; hedef ${result.lostAt.map(t => `${t.toFixed(1)}. sn`).join(' ve ')} civarında kayboldu.`
          : 'Takip eklendi. Geri almak için Ctrl+Z.');
      }
    } catch (err) {
      if (err.name !== 'AbortError') { console.warn(err); toast(err.message, true); }
    } finally {
      m.close();
    }
  };

  const untrack = clip => {
    const { x, y } = clip.tracked;
    delete clip.keyframes.x;
    delete clip.keyframes.y;
    Object.assign(clip, { x, y });
    delete clip.tracked;
  };

  /* ====================== Görüntü sabitleme ====================== */
  const half = image => {
    const w = image.w >> 1, hh = image.h >> 1;
    const data = new Float32Array(w * hh);
    for (let y = 0; y < hh; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * 2 * image.w + x * 2;
        data[y * w + x] = (image.data[i] + image.data[i + 1] + image.data[i + image.w] + image.data[i + image.w + 1]) / 4;
      }
    }
    return { data, w, h: hh };
  };

  /* a'daki bloğun b'de (dx, dy) kaydırılmış haliyle ortalama farkı */
  const difference = (a, b, x, y, size, dx, dy) => {
    if (x + dx < 0 || y + dy < 0 || x + dx + size > b.w || y + dy + size > b.h) return Infinity;
    let sum = 0;
    for (let row = 0; row < size; row++) {
      let i = (y + row) * a.w + x, j = (y + dy + row) * b.w + x + dx;
      for (let col = 0; col < size; col++) sum += Math.abs(a.data[i++] - b.data[j++]);
    }
    return sum / (size * size);
  };

  const deviation = (image, x, y, size) => {
    let sum = 0, square = 0;
    for (let row = y; row < y + size; row++) {
      for (let col = x; col < x + size; col++) {
        const v = image.data[row * image.w + col];
        sum += v;
        square += v * v;
      }
    }
    const n = size * size;
    return Math.sqrt(Math.max(0, square / n - (sum / n) ** 2));
  };

  const median = list => [...list].sort((a, b) => a - b)[list.length >> 1];

  /* İki kare arasındaki kamera hareketi: kaydırma ve dönme */
  const cameraMotion = (prev, cur, prevHalf, curHalf) => {
    const size = 2 * Math.floor(Math.min(prev.w, prev.h) / 16);
    const reach = Math.round(Math.max(prev.w, prev.h) * 0.08) & ~1;
    const columns = 6, rows = 5;
    const margin = reach + 2;
    const vectors = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        const x = Math.round(margin + c * (prev.w - 2 * margin - size) / (columns - 1)) & ~1;
        const y = Math.round(margin + r * (prev.h - 2 * margin - size) / (rows - 1)) & ~1;
        if (deviation(prev, x, y, size) < 5) continue;
        // Önce yarı çözünürlükte geniş, sonra tam çözünürlükte dar arama
        let best = { error: Infinity, dx: 0, dy: 0 };
        for (let dy = -reach / 2; dy <= reach / 2; dy++) {
          for (let dx = -reach / 2; dx <= reach / 2; dx++) {
            const error = difference(prevHalf, curHalf, x / 2, y / 2, size / 2, dx, dy);
            if (error < best.error) best = { error, dx, dy };
          }
        }
        let fine = { error: Infinity, dx: 0, dy: 0 };
        for (let dy = best.dy * 2 - 2; dy <= best.dy * 2 + 2; dy++) {
          for (let dx = best.dx * 2 - 2; dx <= best.dx * 2 + 2; dx++) {
            const error = difference(prev, cur, x, y, size, dx, dy);
            if (error < fine.error) fine = { error, dx, dy };
          }
        }
        if (fine.error > 22) continue;
        const sub = (ax, ay) => {
          const left = difference(prev, cur, x, y, size, fine.dx - ax, fine.dy - ay);
          const right = difference(prev, cur, x, y, size, fine.dx + ax, fine.dy + ay);
          return Number.isFinite(left + right) ? peak(left, fine.error, right) : 0;
        };
        vectors.push({ x: x + size / 2 - prev.w / 2, y: y + size / 2 - prev.h / 2, dx: fine.dx + sub(1, 0), dy: fine.dy + sub(0, 1) });
      }
    }
    if (vectors.length < 4) return [0, 0, 0];

    // Hareketli nesneler aykırı kalır: uyan blokları seçip en küçük karelerle çöz
    let tx = median(vectors.map(v => v.dx)), ty = median(vectors.map(v => v.dy)), angle = 0;
    for (let pass = 0; pass < 3; pass++) {
      const errors = vectors.map(v => Math.hypot(v.dx - (tx - angle * v.y), v.dy - (ty + angle * v.x)));
      const limit = Math.max(1, median(errors) * 1.5);
      const good = vectors.filter((v, i) => errors[i] <= limit);
      if (good.length < 4) break;
      const mean = key => good.reduce((a, v) => a + v[key], 0) / good.length;
      const mx = mean('x'), my = mean('y'), mdx = mean('dx'), mdy = mean('dy');
      let cross = 0, spread = 0;
      for (const v of good) {
        cross += (v.x - mx) * (v.dy - mdy) - (v.y - my) * (v.dx - mdx);
        spread += (v.x - mx) ** 2 + (v.y - my) ** 2;
      }
      angle = spread ? cross / spread : 0;
      tx = mdx + angle * my;
      ty = mdy - angle * mx;
    }
    return [tx, ty, angle];
  };

  /* Videonun kare hızını birkaç kareyi yavaş oynatarak ölç. Gereğinden sık örneklemek
     zararsız, seyrek örneklemek zararlı olduğu için en kısa kare aralığı esas alınır. */
  const frameRate = video => new Promise(resolve => {
    const stamps = [];
    const finish = () => {
      clearTimeout(timer);
      video.pause();
      video.playbackRate = 1;
      const gaps = stamps.slice(1).map((t, i) => t - stamps[i]).filter(g => g > 0.005).sort((a, b) => a - b);
      const measured = gaps.length > 3 ? 1 / gaps[Math.floor(gaps.length * 0.15)] : 30;
      const common = [24, 25, 30, 50, 60].find(f => Math.abs(f - measured) / f < 0.015)
        || [23.976, 29.97, 59.94].find(f => Math.abs(f - measured) / f < 0.002);
      resolve(common || clamp(measured, 24, 60));
    };
    const timer = setTimeout(finish, 2500);
    const next = (now, meta) => {
      stamps.push(meta.mediaTime);
      if (stamps.length >= 16) finish();
      else video.requestVideoFrameCallback(next);
    };
    video.requestVideoFrameCallback(next);
    video.playbackRate = 0.25;
    video.play().catch(finish);
  });

  /* Kaynağın [from, to] bölümünde kameranın izlediği yolu çıkarır */
  const analyse = async (asset, from, to, progress = () => {}, signal = {}) => {
    const video = await App.exporter.loadVideo(asset.url);
    try {
      const fps = await frameRate(video);
      const [w, hh] = sizeWithin(asset.width, asset.height, 320);
      const ctx = canvasFor(w, hh);
      const start = Math.floor(from * fps + 1e-3) / fps;
      const count = Math.max(2, Math.ceil((to - start) * fps));
      const path = [[0, 0, 0]];
      let previous = null;
      for (let i = 0; i < count; i++) {
        if (signal.cancelled) throw new DOMException('İptal edildi', 'AbortError');
        await App.exporter.seekTo(video, Math.min(asset.duration - 0.001, start + (i + 0.5) / fps));
        ctx.drawImage(video, 0, 0, w, hh);
        const image = gray(ctx, w, hh);
        const small = half(image);
        if (previous) {
          const [dx, dy, angle] = cameraMotion(previous.image, image, previous.small, small);
          const [px, py, pa] = path[path.length - 1];
          path.push([+(px + dx / w).toFixed(5), +(py + dy / hh).toFixed(5), +(pa + angle).toFixed(5)]);
        }
        previous = { image, small };
        if (i % 4 === 0) progress(i / count, `Kare ${i + 1} / ${count}`);
      }
      return { start, fps, aspect: w / hh, path };
    } finally {
      App.exporter.dropVideo(video);
    }
  };

  const SMOOTHING = { low: 0.25, mid: 0.6, high: 1.5 }; // saniye

  /* Yolu yumuşatıp her kare için düzeltmeyi ve gereken büyütmeyi hesaplar */
  const corrections = ({ path, fps, aspect, strength }) => {
    const sigma = SMOOTHING[strength] * fps, radius = Math.ceil(sigma * 2.5), n = path.length;
    const weights = Array.from({ length: radius * 2 + 1 }, (_, i) => Math.exp(-((i - radius) ** 2) / (2 * sigma * sigma)));
    // Uçlarda yolun eğilimi korunsun diye tek simetrik uzatma
    const value = (i, c) => {
      if (i < 0) return 2 * path[0][c] - path[Math.min(n - 1, -i)][c];
      if (i >= n) return 2 * path[n - 1][c] - path[Math.max(0, 2 * (n - 1) - i)][c];
      return path[i][c];
    };
    const raw = path.map((p, i) => [0, 1, 2].map(c => {
      let sum = 0, total = 0;
      for (let k = -radius; k <= radius; k++) { sum += value(i + k, c) * weights[k + radius]; total += weights[k + radius]; }
      return sum / total - p[c];
    }));
    const spill = Math.max(aspect, 1 / aspect);
    const needs = raw.map(([dx, dy, a]) => 1 + 2 * Math.max(Math.abs(dx), Math.abs(dy)) + Math.abs(a) * spill);
    const zoom = Math.min(1.25, [...needs].sort((a, b) => a - b)[Math.floor((n - 1) * 0.98)]);
    const list = raw.map((v, i) => {
      const k = needs[i] > zoom ? (zoom - 1) / (needs[i] - 1) : 1;
      return v.map(x => x * k);
    });
    return { list, zoom };
  };

  const cache = new WeakMap();
  const resultFor = stab => {
    let entry = cache.get(stab);
    if (!entry || entry.strength !== stab.strength) {
      entry = { strength: stab.strength, ...corrections(stab) };
      cache.set(stab, entry);
    }
    return entry;
  };

  /* Çizimde kullanılacak düzeltme: kaynak zamanına göre */
  const stabAt = (clip, source) => {
    const stab = clip.stab;
    if (!stab) return null;
    if (stab.fixed) return stab.fixed;
    const { list, zoom } = resultFor(stab);
    const i = clamp(Math.floor((source + 0.001 - stab.start) * stab.fps), 0, list.length - 1);
    const [dx, dy, rot] = list[i];
    return { dx, dy, rot, zoom };
  };

  const covers = clip => {
    const s = clip.stab;
    return !!s?.path && s.start <= clip.in + 0.05 && s.start + s.path.length / s.fps >= clip.in + App.speed.span(clip) - 0.1;
  };

  const stabilize = async (clipId, strength) => {
    const clip = state.getClip(clipId);
    if (!clip) return;
    if (strength === 'off') { clip.stab = null; return; }
    if (covers(clip)) { clip.stab = { ...clip.stab, strength }; return; }
    const asset = App.media.get(clip.assetId);
    App.player.pause();
    const m = modal();
    try {
      const data = await App.exporter.withProgress(m, 'Görüntü çözümleniyor', (progress, signal) =>
        analyse(asset, clip.in, Math.min(asset.duration, clip.in + App.speed.span(clip)), progress, signal));
      const current = state.getClip(clipId);
      if (!current || current.assetId !== asset.id) return;
      current.stab = { ...data, strength };
      state.commit();
      toast(`Sabitleme uygulandı; görüntü %${Math.round((resultFor(current.stab).zoom - 1) * 100)} büyütüldü.`);
    } catch (err) {
      if (err.name !== 'AbortError') { console.error(err); toast(`Sabitlenemedi: ${err.message}`, true); }
    } finally {
      m.close();
    }
  };

  /* Sağ paneldeki sabitleme ve takip bölümleri */
  const controls = (clip, { section, button, hint, segmented }) => {
    const out = [];
    if (clip.kind === 'video') {
      out.push(section('GÖRÜNTÜ SABİTLEME'),
        segmented({ off: 'Kapalı', low: 'Az', mid: 'Orta', high: 'Çok' }, clip.stab?.strength || 'off', v => stabilize(clip.id, v)),
        hint(clip.stab?.path
          ? (covers(clip) ? `Görüntü %${Math.round((resultFor(clip.stab).zoom - 1) * 100)} büyütülerek sarsıntı azaltılıyor.`
            : 'Klip uzatıldı: yeni bölümü de çözmek için bir düzeye tekrar bas.')
          : 'El titremesini azaltır. İlk seferde klip kare kare çözümlenir.'));
    }
    const overlay = clip.kind === 'text' || clip.kind === 'sticker' || !state.getTrack(clip.trackId)?.main;
    if (overlay && clip.kind !== 'audio' && clip.kind !== 'effect') {
      out.push(section('HAREKET TAKİBİ'),
        button(clip.tracked ? 'Yeniden takip et' : 'Takip edilecek noktayı seç', () => track(clip.id)),
        clip.tracked ? button('Takibi kaldır', () => { untrack(clip); state.commit(); App.player.requestRender(); }) : null,
        hint('Bu klip, altındaki videoda seçtiğin noktanın peşinden gider.'));
    }
    return out;
  };

  return { controls, track, follow, untrack, stabilize, analyse, corrections, stabAt, frameRate };
})();
