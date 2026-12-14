'use strict';

/* Kapatma (mozaik/bulanık), el çizimi, kendi çıkartman, şablonlar ve kapak yapıcı */
App.create = (() => {
  const { h, clamp, toast, modal, fileName, debounce } = App.util;
  const state = App.state;
  const S = state.S;

  /* ---------- Kapatma ve kendi çıkartman ---------- */
  const censor = settings => {
    App.player.pause();
    state.addCensor(settings);
    App.player.requestRender();
    toast('Yerini önizlemede sürükle. Hareket eden bir şeyi kapatmak için Konum sekmesinden takip ekle.');
  };

  const ownSticker = () => {
    const input = h('input', { type: 'file', accept: 'image/*', hidden: true, class: 'chooser' });
    input.addEventListener('change', async () => {
      const [asset] = await App.media.importFiles([...input.files]);
      input.remove();
      if (asset?.kind === 'image') state.addOverlay(asset.id);
    });
    input.addEventListener('cancel', () => input.remove());
    document.body.append(input);
    input.click();
  };

  /* ---------- El çizimi ---------- */
  let drawing = null; // açık çizim oturumu

  const draw = () => {
    if (drawing) return;
    App.player.pause();
    App.mobile.close();
    state.select(null);
    const preview = document.getElementById('preview');
    const layer = h('canvas', { class: 'draw-layer', width: preview.width, height: preview.height });
    const ctx = layer.getContext('2d');
    const strokes = [];
    let color = '#ffd60a', width = 14, current = null;

    const paint = () => {
      ctx.clearRect(0, 0, layer.width, layer.height);
      App.render.paintDrawing(ctx, layer.width, layer.height, { strokes });
    };
    const point = e => {
      const r = layer.getBoundingClientRect();
      return [clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)];
    };
    layer.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      layer.setPointerCapture?.(e.pointerId);
      current = { color, width, points: [point(e)] };
      strokes.push(current);
      paint();
    });
    layer.addEventListener('pointermove', e => {
      if (!current) return;
      const p = point(e), last = current.points[current.points.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.004) return;
      current.points.push(p);
      paint();
    });
    for (const type of ['pointerup', 'pointercancel']) layer.addEventListener(type, () => { current = null; });

    const close = () => {
      layer.remove();
      bar.remove();
      drawing = null;
    };
    const finish = () => {
      if (!strokes.length) return close();
      const unit = Math.min(layer.width, layer.height) / 1080;
      const padX = Math.max(...strokes.map(s => s.width)) * unit / layer.width;
      const padY = Math.max(...strokes.map(s => s.width)) * unit / layer.height;
      const xs = strokes.flatMap(s => s.points.map(p => p[0])), ys = strokes.flatMap(s => s.points.map(p => p[1]));
      const left = Math.min(...xs) - padX, right = Math.max(...xs) + padX;
      const top = Math.min(...ys) - padY, bottom = Math.max(...ys) + padY;
      const cx = (left + right) / 2, cy = (top + bottom) / 2;
      const data = {
        w: right - left, h: bottom - top,
        strokes: strokes.map(s => ({ ...s, points: s.points.map(([x, y]) => [+(x - cx).toFixed(4), +(y - cy).toFixed(4)]) }))
      };
      close();
      state.addDrawing(data, cx - 0.5, cy - 0.5);
      App.player.requestRender();
    };

    const swatches = ['#ffd60a', '#ff3d6e', '#16d9c9', '#4cd964', '#ffffff', '#000000'].map(value => {
      const b = h('button', { class: 'swatch' + (value === color ? ' active' : ''), title: 'Renk', style: `background:${value}` });
      b.addEventListener('click', () => {
        color = value;
        swatches.forEach(s => s.classList.toggle('active', s === b));
      });
      return b;
    });
    const size = h('input', { type: 'range', min: 4, max: 60, value: width, 'aria-label': 'Kalem kalınlığı' });
    size.addEventListener('input', () => { width = Number(size.value); });
    const bar = h('div', { class: 'draw-bar' },
      h('div', { class: 'swatches' }, swatches), size,
      h('div', { class: 'seg' },
        h('button', { onclick: () => { strokes.pop(); paint(); } }, 'Geri'),
        h('button', { onclick: close }, 'Vazgeç'),
        h('button', { class: 'active', onclick: finish }, 'Bitti')));
    document.getElementById('canvasWrap').append(layer);
    document.getElementById('stage').append(bar);
    drawing = { close, finish };
    toast('Önizlemenin üstüne parmağınla veya fareyle çiz.');
  };

  /* ---------- Şablonlar ---------- */
  const TEMPLATES = {
    birthday: { name: 'Doğum günü', emoji: '🎂', style: 'dynamic', filter: 'goldenHour', title: 'İyi ki doğdun!', stickers: ['🎂', '🎉', '🎁'], effect: 'confetti', strength: 35, music: 'birthday', aspect: '9:16' },
    travel: { name: 'Tatil', emoji: '🏖️', style: 'calm', filter: 'tropic', title: 'Tatil günlüğü', stickers: ['✈️', '🌍'], effect: 'lightLeak', strength: 30, music: 'chill', aspect: '9:16' },
    pet: { name: 'Evcil dostum', emoji: '🐱', style: 'dynamic', filter: 'fluffy', title: 'Minik dostum', stickers: ['🐱', '❤️'], effect: 'sparkle', strength: 40, music: 'happy', aspect: '9:16' },
    promo: { name: 'Tanıtım', emoji: '📣', style: 'dynamic', filter: 'crystal', title: 'Yeni!', stickers: ['🔥', '👉'], effect: null, music: 'energy', aspect: '9:16' },
    cinema: { name: 'Sinema', emoji: '🎬', style: 'cinema', filter: 'cinema', title: 'Bir hikâye', stickers: [], effect: 'letterbox', strength: 55, music: 'cinema', aspect: '16:9' },
    memories: { name: 'Anılar', emoji: '📷', style: 'calm', filter: 'oldPhoto', title: 'Anılarımız', stickers: [], effect: 'oldFilm', strength: 25, music: 'chill', aspect: '16:9' }
  };

  /* Montajın üstüne şablonun filtresi, çıkartmaları ve efekti */
  const dress = template => total => {
    for (const clip of S.project.clips) {
      if (clip.kind === 'video' || clip.kind === 'image') clip.filters = App.render.filtersFor(template.filter);
    }
    if (template.stickers.length) {
      const track = state.addTrack('visual');
      const gap = total / template.stickers.length;
      template.stickers.forEach((emoji, i) => {
        S.project.clips.push(state.makeClip({
          kind: 'sticker', trackId: track.id, start: i * gap + Math.min(0.5, gap / 4), duration: Math.min(2.5, gap * 0.7),
          x: i % 2 ? 0.28 : -0.28, y: -0.32, scale: 0.8, sticker: { emoji },
          anim: { in: 'pop', inDur: 0.5, out: 'fade', outDur: 0.3, loop: 'float' }
        }));
      });
    }
    if (template.effect) {
      const track = state.addTrack('visual');
      S.project.clips.push(state.makeClip({ kind: 'effect', trackId: track.id, start: 0, duration: total, effect: { type: template.effect, intensity: template.strength } }));
    }
  };

  const useTemplate = async (key, { media, title }) => {
    const template = TEMPLATES[key];
    const name = `${App.audio.MUSIC[template.music][0]} müzik.wav`;
    const existing = App.media.list().find(a => a.name === name);
    const music = existing || (await App.media.importFiles([await App.audio.musicFile(template.music)]))[0];
    return App.auto.montage({
      media, music: music?.id || '', style: template.style, length: 'auto', aspect: template.aspect,
      title: title ?? template.title, decorate: dress(template)
    });
  };

  const openTemplate = key => {
    const template = TEMPLATES[key];
    const visuals = App.media.list().filter(a => a.kind !== 'audio');
    const chosen = visuals.map(a => ({ id: a.id, name: a.name, box: h('input', { type: 'checkbox', checked: true }) }));
    const list = h('div', { class: 'pick-list' });
    const fill = () => list.replaceChildren(...(chosen.length ? chosen.map(c => h('label', { class: 'check' }, c.box, c.name))
      : [h('span', { class: 'muted' }, 'Henüz video veya fotoğraf yok.')]));
    fill();
    const file = h('input', { type: 'file', multiple: true, accept: 'video/*,image/*,.mkv,.mov', hidden: true });
    file.addEventListener('change', async () => {
      for (const a of await App.media.importFiles([...file.files])) {
        if (a.kind !== 'audio') chosen.push({ id: a.id, name: a.name, box: h('input', { type: 'checkbox', checked: true }) });
      }
      fill();
    });
    const title = h('input', { type: 'text', value: template.title, 'aria-label': 'Başlık' });
    const m = modal();
    const create = h('button', { class: 'btn primary' }, 'Oluştur');
    create.addEventListener('click', async () => {
      create.disabled = true;
      create.textContent = 'Hazırlanıyor…';
      try {
        if (await useTemplate(key, { media: chosen.filter(c => c.box.checked).map(c => c.id), title: title.value })) {
          m.close();
          toast('Şablon uygulandı. Beğenmezsen Ctrl+Z ile geri al.');
          return;
        }
      } catch (err) {
        console.error(err);
        toast(`Şablon uygulanamadı: ${err.message}`, true);
      }
      create.disabled = false;
      create.textContent = 'Oluştur';
    });
    m.el.append(...[
      h('h2', {}, `${template.emoji} ${template.name}`), list,
      h('button', { class: 'btn', onclick: () => file.click() }, '📁 Video veya fotoğraf ekle'), file,
      h('div', { class: 'row wide' }, h('label', {}, 'Başlık'), title),
      S.project.clips.length ? h('p', { class: 'muted' }, 'Zaman çizelgesindeki klipler kaldırılıp yerine şablon konur. Ctrl+Z ile geri alınır.') : null,
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: m.close }, 'Vazgeç'), create)
    ].filter(Boolean));
  };

  const openTemplates = () => {
    App.player.pause();
    App.mobile.close();
    const m = modal();
    m.el.append(
      h('h2', {}, 'Şablonlar'),
      h('p', { class: 'muted' }, 'Hazır kurgu, filtre, başlık ve müzik. Sen yalnızca görüntülerini seçersin.'),
      h('div', { class: 'template-grid' }, Object.entries(TEMPLATES).map(([key, t]) =>
        h('button', { onclick: () => { m.close(); openTemplate(key); } }, h('span', { class: 'emoji' }, t.emoji), h('b', {}, t.name), h('span', { class: 'muted' }, t.aspect)))),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: m.close }, 'Kapat')));
  };

  /* ---------- Kapak yapıcı ---------- */
  const COVER_STYLES = {
    bold: { name: 'Beyaz, kalın kontur', font: 'Arial Black', color: '#ffffff', stroke: '#000000' },
    yellow: { name: 'Sarı şerit', font: 'Arial Black', color: '#111111', box: '#ffd60a' },
    neon: { name: 'Neon', font: 'Segoe UI', color: '#ffffff', glow: '#00e5ff' },
    cinema: { name: 'Sinema', font: 'Georgia', color: '#f4e4c1', stroke: '#1a1208' }
  };

  const drawCover = (ctx, image, { title, style, position }) => {
    const { width: W, height: H } = ctx.canvas;
    ctx.drawImage(image, 0, 0, W, H);
    if (!title.trim()) return;
    const s = COVER_STYLES[style];
    const lines = title.trim().split('\n');
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    let size = Math.min(W, H) * 0.12;
    ctx.font = `700 ${size}px "${s.font}", sans-serif`;
    const widest = Math.max(...lines.map(l => ctx.measureText(l).width));
    if (widest > W * 0.88) size *= W * 0.88 / widest;
    ctx.font = `700 ${size}px "${s.font}", sans-serif`;
    const lineH = size * 1.3;
    const centre = { top: H * 0.17, middle: H * 0.5, bottom: H * 0.82 }[position];
    lines.forEach((line, i) => {
      const y = centre + (i - (lines.length - 1) / 2) * lineH;
      if (s.box) {
        const w = ctx.measureText(line).width + size * 0.6;
        ctx.fillStyle = s.box;
        ctx.fillRect(W / 2 - w / 2, y - lineH / 2, w, lineH);
      }
      if (s.glow) {
        ctx.shadowColor = s.glow;
        ctx.shadowBlur = size * 0.5;
        ctx.fillStyle = s.glow;
        ctx.fillText(line, W / 2, y);
      }
      if (s.stroke) {
        ctx.lineWidth = size * 0.16;
        ctx.strokeStyle = s.stroke;
        ctx.strokeText(line, W / 2, y);
      }
      ctx.fillStyle = s.color;
      ctx.fillText(line, W / 2, y);
      ctx.shadowBlur = 0;
    });
    ctx.restore();
  };

  const openCover = () => {
    if (state.duration() <= 0) return toast('Kapak için önce zaman çizelgesine görüntü ekle.');
    App.player.pause();
    App.mobile.close();
    const canvas = h('canvas', { class: 'cover-view' });
    const title = h('textarea', { rows: 2, placeholder: 'Kapak yazısı', 'aria-label': 'Kapak yazısı', value: S.project.name.startsWith('Adsız') ? '' : S.project.name });
    const style = h('select', { 'aria-label': 'Yazı biçimi' }, Object.entries(COVER_STYLES).map(([k, v]) => h('option', { value: k }, v.name)));
    const position = h('select', { 'aria-label': 'Yazının yeri' }, [['top', 'Üstte'], ['middle', 'Ortada'], ['bottom', 'Altta']].map(([k, v]) => h('option', { value: k, selected: k === 'bottom' }, v)));
    const time = h('input', { type: 'range', min: 0, max: Math.max(0.01, state.duration() - 0.04), step: 0.04, value: S.time, 'aria-label': 'Kare' });
    const link = h('a', { class: 'btn primary', download: `${fileName(S.project.name)} kapak.png` }, 'İndir (PNG)');
    let image = null, url = '', wanted = 0, working = false;

    const publish = () => canvas.toBlob(blob => {
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(blob);
      link.href = url;
    }, 'image/png');
    const redraw = () => {
      if (!image) return;
      drawCover(canvas.getContext('2d'), image, { title: title.value, style: style.value, position: position.value });
      publish();
    };
    /* Seçilen anın karesini hazırla; kaydırırken üst üste iş birikmesin */
    const load = async () => {
      wanted = Number(time.value);
      if (working) return;
      working = true;
      let done = -1;
      while (done !== wanted) {
        done = wanted;
        const bitmap = await createImageBitmap(await App.exporter.renderStill(1080, done));
        image = bitmap;
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        redraw();
      }
      working = false;
    };
    title.addEventListener('input', redraw);
    style.addEventListener('change', redraw);
    position.addEventListener('change', redraw);
    time.addEventListener('input', debounce(load, 150));
    const row = (label, control) => h('div', { class: 'row wide' }, h('label', {}, label), control);
    const m = modal(
      h('h2', {}, 'Kapak yap'), canvas, row('Kare', time), title, row('Biçim', style), row('Yeri', position),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => { if (url) URL.revokeObjectURL(url); m.close(); } }, 'Kapat'), link));
    load().catch(err => { console.error(err); toast(`Kare hazırlanamadı: ${err.message}`, true); });
  };

  return { censor, ownSticker, draw, TEMPLATES, openTemplates, useTemplate, openCover, drawCover, isDrawing: () => !!drawing };
})();
