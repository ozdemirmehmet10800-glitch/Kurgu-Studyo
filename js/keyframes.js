'use strict';

/* Anahtar kareler: konum, ölçek, döndürme, opaklık ve ses zamanla değişebilir.
   clip.keyframes = { x: [{ t, v }], ... }; t klibin başına göre saniye */
App.kf = (() => {
  const { clamp } = App.util;
  const PROPS = ['x', 'y', 'scale', 'rotation', 'opacity', 'volume'];
  const EPS = 0.04;

  const list = (clip, prop) => clip.keyframes?.[prop] || [];
  const animated = (clip, prop) => list(clip, prop).length > 0;
  const hasAny = clip => PROPS.some(p => animated(clip, p));

  const valueAt = (clip, prop, local) => {
    const keys = list(clip, prop);
    if (!keys.length) return clip[prop];
    if (local <= keys[0].t) return keys[0].v;
    const last = keys[keys.length - 1];
    if (local >= last.t) return last.v;
    let i = 1;
    while (keys[i].t < local) i++;
    const a = keys[i - 1], b = keys[i];
    let p = (local - a.t) / (b.t - a.t || 1);
    if (clip.kfEase !== 'linear') p = p * p * (3 - 2 * p);
    return a.v + (b.v - a.v) * p;
  };

  /* Klibin t anındaki halini döndürür (anahtar kare yoksa klibin kendisi) */
  const resolve = (clip, local) => {
    if (!hasAny(clip)) return clip;
    const view = { ...clip };
    for (const prop of PROPS) if (animated(clip, prop)) view[prop] = valueAt(clip, prop, local);
    return view;
  };

  const find = (clip, prop, local) => list(clip, prop).find(k => Math.abs(k.t - local) < EPS);
  const upsert = (clip, prop, local, v) => {
    const hit = find(clip, prop, local);
    if (hit) { hit.v = v; return; }
    (clip.keyframes[prop] ||= []).push({ t: local, v });
    clip.keyframes[prop].sort((a, b) => a.t - b.t);
  };
  const removeAt = (clip, prop, local) => {
    const hit = find(clip, prop, local);
    if (!hit) return;
    clip.keyframes[prop] = clip.keyframes[prop].filter(k => k !== hit);
    if (!clip.keyframes[prop].length) {
      delete clip.keyframes[prop];
      clip[prop] = hit.v;
    }
  };

  /* Oynatma çizgisine göre okuma ve yazma */
  const localNow = clip => clamp(App.state.S.time - clip.start, 0, clip.duration);
  const get = (clip, prop) => valueAt(clip, prop, localNow(clip));
  const set = (clip, prop, v) => {
    if (animated(clip, prop)) upsert(clip, prop, localNow(clip), v);
    else clip[prop] = v;
  };
  const toggle = (clip, prop) => {
    const local = localNow(clip);
    if (find(clip, prop, local)) removeAt(clip, prop, local);
    else upsert(clip, prop, local, valueAt(clip, prop, local));
  };

  const map = (keyframes, fn) => Object.fromEntries(Object.entries(keyframes || {})
    .map(([prop, keys]) => [prop, keys.map(k => ({ t: fn(k.t), v: k.v }))]));
  const shift = (keyframes, by) => map(keyframes, t => t - by);
  const stretch = (keyframes, factor) => map(keyframes, t => t * factor);

  /* Bölme noktasındaki değeri koruyarak anahtar kareleri ikiye ayır */
  const split = (clip, at) => {
    const left = {}, right = {};
    for (const prop of Object.keys(clip.keyframes || {})) {
      const v = valueAt(clip, prop, at);
      const keys = clip.keyframes[prop];
      left[prop] = [...keys.filter(k => k.t < at - EPS).map(k => ({ ...k })), { t: at, v }];
      right[prop] = [{ t: 0, v }, ...keys.filter(k => k.t > at + EPS).map(k => ({ t: k.t - at, v: k.v }))];
    }
    return [left, right];
  };

  const times = clip => [...new Set(Object.values(clip.keyframes || {}).flat().map(k => +k.t.toFixed(3)))]
    .sort((a, b) => a - b);

  /* Önceki (-1) veya sonraki (1) anahtar kareye git */
  const jump = (clip, direction) => {
    const now = localNow(clip);
    const all = times(clip).filter(t => t >= -EPS && t <= clip.duration + EPS);
    const next = direction > 0 ? all.find(t => t > now + EPS) : all.reverse().find(t => t < now - EPS);
    if (next !== undefined) App.player.seek(clip.start + next);
  };

  return { PROPS, animated, hasAny, valueAt, resolve, find, localNow, get, set, toggle, shift, stretch, split, times, jump };
})();
