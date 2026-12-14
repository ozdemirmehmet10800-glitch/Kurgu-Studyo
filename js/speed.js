'use strict';

/* Hız ve hız eğrisi: zaman çizelgesi zamanı ile kaynak zamanı arasındaki dönüşüm.
   clip.curve = { preset, points: [[kaynakSaniyesi, hız], ...] }; noktalar arasında hız doğrusal değişir. */
App.speed = (() => {
  const { h, clamp } = App.util;
  const MIN = 0.1, MAX = 8;

  const PRESETS = {
    none: ['Yok'],
    montage: ['Montaj', [[0, 1], [0.2, 3.5], [0.4, 0.5], [0.6, 0.5], [0.8, 3.5], [1, 1]]],
    hero: ['Kahraman', [[0, 2.5], [0.35, 2.5], [0.45, 0.4], [0.6, 0.4], [0.7, 2.5], [1, 2.5]]],
    bullet: ['Mermi', [[0, 3], [0.3, 3], [0.42, 0.25], [0.58, 0.25], [0.7, 3], [1, 3]]],
    jump: ['Sıçrama', [[0, 1], [0.35, 1], [0.45, 4], [0.55, 4], [0.65, 1], [1, 1]]],
    flashIn: ['Hızlı giriş', [[0, 5], [0.2, 3], [0.45, 1], [1, 1]]],
    flashOut: ['Hızlı çıkış', [[0, 1], [0.55, 1], [0.8, 3], [1, 5]]],
    custom: ['Özel', [[0, 1], [0.25, 1], [0.5, 1], [0.75, 1], [1, 1]]]
  };

  const pointsOf = clip => (clip.curve?.points?.length > 1 ? clip.curve.points : null);

  /* a'dan b'ye giderken geçen süre (hız va'dan vb'ye doğrusal) */
  const segmentTime = (a, va, b, vb) => (b <= a ? 0
    : Math.abs(vb - va) < 1e-6 ? (b - a) / va : (b - a) * Math.log(vb / va) / (vb - va));

  /* Eğrinin ilk noktasından s kaynak saniyesine kadar geçen süre */
  const timeTo = (points, s) => {
    const [first, last] = [points[0], points[points.length - 1]];
    if (s <= first[0]) return (s - first[0]) / first[1];
    let t = 0;
    for (let i = 1; i < points.length; i++) {
      const [a, va] = points[i - 1], [b, vb] = points[i];
      if (s <= b) return t + segmentTime(a, va, s, va + (vb - va) * (s - a) / (b - a));
      t += segmentTime(a, va, b, vb);
    }
    return t + (s - last[0]) / last[1];
  };

  /* timeTo'nun tersi */
  const positionAt = (points, t) => {
    const [first, last] = [points[0], points[points.length - 1]];
    if (t <= 0) return first[0] + t * first[1];
    let passed = 0;
    for (let i = 1; i < points.length; i++) {
      const [a, va] = points[i - 1], [b, vb] = points[i];
      const length = segmentTime(a, va, b, vb);
      if (t <= passed + length) {
        const slope = (vb - va) / (b - a), u = t - passed;
        return Math.abs(slope) < 1e-9 ? a + u * va : a + va * (Math.exp(slope * u) - 1) / slope;
      }
      passed += length;
    }
    return last[0] + (t - passed) * last[1];
  };

  const valueAtSource = (points, s) => {
    if (s <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i++) {
      const [a, va] = points[i - 1], [b, vb] = points[i];
      if (s <= b) return va + (vb - va) * (s - a) / (b - a);
    }
    return points[points.length - 1][1];
  };

  /* Klibin başından local saniye sonra gösterilen kaynak zamanı */
  const sourceOf = (clip, local) => {
    const points = pointsOf(clip);
    return points ? positionAt(points, timeTo(points, clip.in) + local) : clip.in + local * clip.speed;
  };
  /* Kaynak zamanının klip başına göre karşılığı */
  const localOf = (clip, source) => {
    const points = pointsOf(clip);
    return points ? timeTo(points, source) - timeTo(points, clip.in) : (source - clip.in) / clip.speed;
  };
  const speedAt = (clip, local) => {
    const points = pointsOf(clip);
    return points ? valueAtSource(points, sourceOf(clip, local)) : clip.speed;
  };
  /* Klibin kullandığı kaynak uzunluğu */
  const span = clip => sourceOf(clip, clip.duration) - clip.in;
  /* Eğrili klipte clip.speed ortalama hızı tutar */
  const refresh = clip => { if (pointsOf(clip)) clip.speed = span(clip) / clip.duration; };

  /* Kaynak bölümünü koruyup eğriyi (veya düz hızı) uygula */
  const change = (clip, used, mutate) => {
    const state = App.state;
    const before = clip.duration;
    mutate();
    clip.duration = Math.max(state.MIN_DUR, clip.curve ? localOf(clip, clip.in + used) : used / clip.speed);
    refresh(clip);
    clip.keyframes = App.kf.stretch(clip.keyframes, clip.duration / before);
    delete clip.words;
    if (state.isMagnetTrack(clip.trackId)) state.pack(clip.trackId);
  };

  const setCurve = (clip, preset) => {
    const used = span(clip);
    change(clip, used, () => {
      if (preset === 'none') {
        if (clip.curve) clip.speed = 1;
        clip.curve = null;
        return;
      }
      const base = preset === 'custom' ? clamp(+clip.speed.toFixed(2), MIN, MAX) : null;
      clip.curve = {
        preset,
        points: PRESETS[preset][1].map(([f, v]) => [clip.in + f * used, base ?? v])
      };
    });
  };

  /* Ters çevrilen klipte eğri de tersine döner */
  const mirror = (clip, used) => {
    const points = pointsOf(clip);
    if (!points) return null;
    const inner = points.filter(([s]) => s > clip.in + 1e-4 && s < clip.in + used - 1e-4);
    const all = [[clip.in, valueAtSource(points, clip.in)], ...inner, [clip.in + used, valueAtSource(points, clip.in + used)]];
    return { preset: 'custom', points: all.map(([s, v]) => [used - (s - clip.in), v]).reverse() };
  };

  /* Eğrinin yalnızca klibin kullandığı bölümü (bölünmüş veya kırpılmış klipte); biçim değişmez */
  const fitted = clip => {
    const points = clip.curve.points;
    const from = clip.in, to = clip.in + span(clip);
    const gap = (to - from) * 0.01;
    return [
      [from, valueAtSource(points, from)],
      ...points.filter(([s]) => s > from + gap && s < to - gap),
      [to, valueAtSource(points, to)]
    ];
  };

  /* ---------- Eğri düzenleyici ---------- */
  const W = 264, H = 150, PAD = 10;
  const yOf = v => PAD + (1 - Math.log(v / MIN) / Math.log(MAX / MIN)) * (H - PAD * 2);
  const speedOfY = y => MIN * Math.pow(MAX / MIN, clamp(1 - (y - PAD) / (H - PAD * 2), 0, 1));

  /* live: sürüklerken, done: bırakınca */
  const editor = (clip, live, done) => {
    const canvas = h('canvas', { class: 'curve', width: W * 2, height: H * 2, title: 'Noktayı sürükle. Çift tık: nokta ekle / sil' });
    const ctx = canvas.getContext('2d');
    let from = clip.in, used = span(clip), dragging = null;
    const xOf = s => PAD + (s - from) / used * (W - PAD * 2);

    const paint = () => {
      if (!clip.curve) return;
      const points = fitted(clip);
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.font = '9px "Segoe UI", sans-serif';
      for (const v of [0.25, 0.5, 1, 2, 4]) {
        ctx.fillStyle = v === 1 ? '#5a5a66' : '#33333c';
        ctx.fillRect(0, yOf(v), W, 1);
        ctx.fillStyle = '#8b8b96';
        ctx.fillText(`${v}x`, 2, yOf(v) - 2);
      }
      ctx.strokeStyle = '#16d9c9';
      ctx.lineWidth = 2;
      ctx.beginPath();
      points.forEach(([s, v], i) => (i ? ctx.lineTo(xOf(s), yOf(v)) : ctx.moveTo(xOf(s), yOf(v))));
      ctx.stroke();
      ctx.fillStyle = '#fff';
      for (const [s, v] of points) {
        ctx.beginPath();
        ctx.arc(xOf(s), yOf(v), 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      if (dragging !== null) {
        const [s, v] = points[dragging];
        ctx.fillText(`${v.toFixed(2)}x`, clamp(xOf(s) - 12, 2, W - 30), clamp(yOf(v) - 9, 9, H));
      }
      const local = App.state.S.time - clip.start;
      if (local >= 0 && local <= clip.duration) {
        ctx.fillStyle = '#ffd60a';
        ctx.fillRect(xOf(sourceOf(clip, local)), 0, 1, H);
      }
    };

    const point = e => {
      const r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
    };
    const nearest = p => fitted(clip).findIndex(([s, v]) => Math.hypot(xOf(s) - p.x, yOf(v) - p.y) < 10);
    const edit = mutate => {
      const points = fitted(clip);
      mutate(points);
      change(clip, used, () => { clip.curve = { preset: 'custom', points }; });
    };

    canvas.addEventListener('pointerdown', e => {
      const index = nearest(point(e));
      if (index < 0) return;
      dragging = index;
      canvas.setPointerCapture(e.pointerId);
      paint();
    });
    canvas.addEventListener('pointermove', e => {
      if (dragging === null) return;
      const p = point(e);
      edit(points => {
        let [s, v] = points[dragging];
        v = speedOfY(p.y);
        if (Math.abs(Math.log(v)) < 0.07) v = 1;
        if (dragging > 0 && dragging < points.length - 1) {
          const gap = used * 0.02;
          s = clamp(from + (p.x - PAD) / (W - PAD * 2) * used, points[dragging - 1][0] + gap, points[dragging + 1][0] - gap);
        }
        points[dragging] = [s, +v.toFixed(3)];
      });
      paint();
      live();
    });
    const release = () => {
      if (dragging === null) return;
      dragging = null;
      done();
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('dblclick', e => {
      const p = point(e);
      const index = nearest(p);
      const points = fitted(clip);
      if (index > 0 && index < points.length - 1) {
        edit(list => list.splice(index, 1));
      } else if (index < 0) {
        const s = from + clamp((p.x - PAD) / (W - PAD * 2), 0.02, 0.98) * used;
        if (points.some(q => Math.abs(q[0] - s) < used * 0.02)) return;
        edit(list => { list.push([s, +speedOfY(p.y).toFixed(3)]); list.sort((a, b) => a[0] - b[0]); });
      } else return;
      done();
    });

    paint();
    return { el: canvas, paint };
  };

  return { PRESETS, sourceOf, localOf, speedAt, span, refresh, setCurve, mirror, editor };
})();
