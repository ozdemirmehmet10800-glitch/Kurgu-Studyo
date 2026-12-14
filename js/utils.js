'use strict';

const App = window.App = {};

/* Basit olay sistemi */
App.listeners = {};
App.on = (name, fn) => (App.listeners[name] ||= []).push(fn);
App.emit = (name, ...args) => (App.listeners[name] || []).forEach(fn => fn(...args));

App.util = (() => {
  const uid = (prefix = 'id') => `${prefix}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const clone = obj => JSON.parse(JSON.stringify(obj));

  /* dakika:saniye:kare */
  const fmtTime = (t, fps = 30) => {
    const total = Math.round(Math.max(0, t) * fps);
    const f = total % fps, s = Math.floor(total / fps);
    const p = n => String(n).padStart(2, '0');
    return `${p(Math.floor(s / 60))}:${p(s % 60)}:${p(f)}`;
  };

  const debounce = (fn, ms) => {
    let timer;
    return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); };
  };

  /* h('div', {class: 'x', onclick}, çocuklar...) */
  const h = (tag, attrs = {}, ...children) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k in el && k !== 'list') el[k] = v;
      else el.setAttribute(k, v);
    }
    el.append(...children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false));
    return el;
  };

  const ICONS = {
    logo: '<path d="M4 5h16v14H4z"/><path d="M10 9l5 3-5 3z"/>',
    undo: '<path d="M9 7L4 12l5 5"/><path d="M4 12h10a6 6 0 010 12" transform="translate(0 -3)"/>',
    redo: '<path d="M15 7l5 5-5 5"/><path d="M20 12H10a6 6 0 000 12" transform="translate(0 -3)"/>',
    play: '<path d="M8 5l11 7-11 7z" fill="currentColor"/>',
    pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
    start: '<path d="M6 5v14M19 5l-9 7 9 7z"/>',
    end: '<path d="M18 5v14M5 5l9 7-9 7z"/>',
    full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    split: '<path d="M12 3v18M8 7H4v10h4M16 7h4v10h-4"/>',
    copy: '<path d="M9 9h11v11H9z"/><path d="M5 15H4V4h11v1"/>',
    trash: '<path d="M4 7h16M10 7V4h4v3M6 7l1 13h10l1-13"/>',
    magnet: '<path d="M5 4v8a7 7 0 0014 0V4h-4v8a3 3 0 01-6 0V4z"/><path d="M5 8h4M15 8h4"/>',
    snap: '<path d="M12 3v18M3 8h5v8H3M21 8h-5v8h5"/>',
    media: '<path d="M4 5h16v14H4z"/><path d="M4 15l4-4 5 5 3-3 4 4"/>',
    text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
    filter: '<circle cx="9" cy="9" r="5"/><circle cx="15" cy="9" r="5"/><circle cx="12" cy="15" r="5"/>',
    transition: '<path d="M4 6l8 6-8 6zM20 6l-8 6 8 6z"/>',
    video: '<path d="M4 6h12v12H4zM16 10l5-3v10l-5-3"/>',
    audio: '<path d="M9 18V6l11-2v12"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    volume: '<path d="M4 9v6h4l5 4V5L8 9zM17 9a4 4 0 010 6"/>',
    mute: '<path d="M4 9v6h4l5 4V5L8 9zM17 9l5 6M22 9l-5 6"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM3 3l18 18"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5M4 17v3h16v-3"/>',
    caption: '<path d="M3 5h18v14H3zM7 14h4M13 14h4M7 10h2M11 10h6"/>',
    sticker: '<circle cx="12" cy="12" r="9"/><path d="M8 14a5 5 0 008 0M9 9h.01M15 9h.01"/>',
    effect: '<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM19 17v4M17 19h4"/>',
    folder: '<path d="M3 6h6l2 2h10v11H3z"/>',
    trimL: '<path d="M14 3v18M14 7h6v10h-6M10 12H3M6 9l-3 3 3 3"/>',
    trimR: '<path d="M10 3v18M10 7H4v10h6M14 12h7M18 9l3 3-3 3"/>',
    freeze: '<path d="M12 3v18M4 7.5l16 9M20 7.5l-16 9M9 4l3 3 3-3M9 20l3-3 3 3"/>',
    marker: '<path d="M6 3h12v18l-6-5-6 5z"/>',
    multi: '<path d="M3 3h12v12H3zM9 21h12V9M7 9l2 2 4-4"/>',
    speed: '<path d="M4 17a8 8 0 1116 0"/><path d="M12 17l5-6"/>',
    anim: '<circle cx="15" cy="12" r="6"/><path d="M3 8h4M2 12h4M3 16h4"/>',
    person: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0116 0"/>',
    crop: '<path d="M7 2v15h15M2 7h15v15"/>',
    mask: '<path d="M3 4h18v16H3z"/><circle cx="12" cy="12" r="5"/>',
    adjust: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    ratio: '<path d="M3 6h18v12H3zM7 10v4M17 10v4"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    check: '<path d="M4 13l5 5L20 7"/>',
    plus: '<path d="M12 5v14M5 12h14" stroke-width="2.6"/>',
    phone: '<path d="M7 2h10v20H7zM11 18h2"/>'
  };
  const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;

  const toast = (message, isError = false) => {
    const el = h('div', { class: 'toast' + (isError ? ' error' : '') }, message);
    document.getElementById('toasts').append(el);
    setTimeout(() => el.remove(), isError ? 5000 : 2600);
  };

  const modal = (...content) => {
    const box = h('div', { class: 'modal', role: 'dialog' }, ...content);
    const bg = h('div', { class: 'modal-bg' }, box);
    document.body.append(bg);
    return { el: box, close: () => bg.remove() };
  };

  const confirmBox = (title, text, okLabel = 'Evet') => new Promise(resolve => {
    const done = value => { m.close(); resolve(value); };
    const m = modal(
      h('h2', {}, title),
      h('p', { class: 'muted' }, text),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', onclick: () => done(false) }, 'Vazgeç'),
        h('button', { class: 'btn danger', onclick: () => done(true) }, okLabel))
    );
  });

  /* Dosya adında kullanılamayan karakterleri ayıkla */
  const fileName = name => name.replace(/[\\/:*?"<>|]+/g, '').trim() || 'video';

  return { uid, clamp, clone, fmtTime, debounce, h, icon, toast, modal, confirmBox, fileName };
})();
