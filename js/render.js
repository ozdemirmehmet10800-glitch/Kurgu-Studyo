'use strict';

/* Kare birleştirici: hem önizleme hem dışa aktarma aynı kodu kullanır */
App.render = (() => {
  const { clamp } = App.util;

  const ANIMS = {
    none: 'Yok', fade: 'Solma', slideL: 'Soldan', slideR: 'Sağdan', slideU: 'Alttan', slideD: 'Üstten',
    zoomIn: 'Yakınlaş', zoomOut: 'Uzaklaş', spin: 'Dönerek', blur: 'Bulanık', pop: 'Zıpla', bounce: 'Sekme',
    flip: 'Çevrilme', rotate: 'Savrulma', stretch: 'Esneme', typewriter: 'Daktilo'
  };

  const LOOPS = {
    none: 'Yok', pulse: 'Nabız', heartbeat: 'Kalp atışı', shake: 'Titreme', float: 'Süzülme', swing: 'Sallanma',
    spin: 'Dönme', blink: 'Yanıp sönme', drift: 'Yavaş zum', wave: 'Dalga'
  };

  const TRANSITIONS = {
    none: 'Yok', dissolve: 'Karışma', black: 'Siyaha', white: 'Beyaza',
    wipe: 'Silme →', wipeL: 'Silme ←', wipeD: 'Silme ↓', wipeU: 'Silme ↑',
    slide: 'Kaydır ←', slideR: 'Kaydır →', slideU: 'Kaydır ↑', slideD: 'Kaydır ↓',
    zoom: 'Yakınlaş', zoomOut: 'Uzaklaş', spin: 'Dönüş', circle: 'Daire', diamond: 'Elmas', clock: 'Saat',
    doors: 'Kapılar', blinds: 'Panjur', blurT: 'Bulanık', pixelT: 'Piksel', glitchT: 'Glitch', zoomBlurT: 'Hız'
  };

  const BLENDS = {
    'source-over': 'Normal', screen: 'Ekran', multiply: 'Çoğalt', overlay: 'Kaplama', 'soft-light': 'Yumuşak ışık',
    'hard-light': 'Sert ışık', lighten: 'Açığı al', darken: 'Koyuyu al', 'color-dodge': 'Renk soldur',
    'color-burn': 'Renk yak', difference: 'Fark', lighter: 'Ekle'
  };

  const FILTERS = {
    orig: { name: 'Orijinal', v: {} },
    vivid: { name: 'Canlı', v: { saturate: 140, contrast: 110 } },
    warm: { name: 'Sıcak', v: { temperature: 40, saturate: 110 } },
    cool: { name: 'Soğuk', v: { temperature: -40, brightness: 103 } },
    bw: { name: 'Siyah Beyaz', v: { grayscale: 100, contrast: 115 } },
    noir: { name: 'Kara film', v: { grayscale: 100, contrast: 150, brightness: 86, vignette: 55 } },
    retro: { name: 'Nostalji', v: { sepia: 60, contrast: 90, brightness: 106, vignette: 30 } },
    cinema: { name: 'Sinematik', v: { contrast: 118, saturate: 82, brightness: 94, vignette: 45 } },
    teal: { name: 'Turkuaz-turuncu', v: { temperature: 22, tint: -14, shadows: -18, contrast: 116, saturate: 118 } },
    faded: { name: 'Soluk', v: { fade: 55, saturate: 80 } },
    drama: { name: 'Dramatik', v: { contrast: 142, brightness: 88, saturate: 110, vignette: 60 } },
    sunset: { name: 'Gün batımı', v: { temperature: 55, tint: 22, saturate: 122, highlights: -12 } },
    forest: { name: 'Orman', v: { tint: -35, saturate: 112, contrast: 108, shadows: -10 } },
    pink: { name: 'Pembe düş', v: { tint: 45, brightness: 107, saturate: 108, fade: 18 } },
    food: { name: 'Lezzet', v: { saturate: 138, temperature: 18, sharpness: 30, brightness: 104 } },
    portrait: { name: 'Portre', v: { brightness: 106, contrast: 96, temperature: 10, highlights: -10, shadows: 18 } },
    night: { name: 'Gece', v: { exposure: -18, temperature: -45, contrast: 112, vignette: 40 } },
    bright: { name: 'Aydınlık', v: { exposure: 22, shadows: 25, saturate: 108 } },
    crisp: { name: 'Keskin', v: { sharpness: 55, contrast: 112 } },
    dream: { name: 'Rüya', v: { blur: 2, brightness: 112, saturate: 118, fade: 15 } },
    film: { name: 'Film 90', v: { sepia: 22, contrast: 106, fade: 25, temperature: 12, vignette: 25 } },
    cyber: { name: 'Siber', v: { hue: -18, tint: 38, temperature: -28, contrast: 122, saturate: 140 } },
    // Gün batımı
    goldenHour: { name: 'Altın saat', cat: 'sunset', v: { temperature: 45, tint: 8, highlights: -8, saturate: 120, contrast: 108 } },
    autumn: { name: 'Sonbahar sokağı', cat: 'sunset', v: { temperature: 35, tint: 18, shadows: -15, contrast: 118, saturate: 112, vignette: 30 } },
    tropic: { name: 'Tropik akşam', cat: 'sunset', v: { temperature: 38, tint: 35, saturate: 135, brilliance: 20 } },
    dusk: { name: 'Alacakaranlık', cat: 'sunset', v: { temperature: -15, tint: 30, exposure: -8, contrast: 112, blacks: 8 } },
    // Hayat
    clean: { name: 'Temiz', cat: 'life', v: { brilliance: 25, shadows: 15, saturate: 108 } },
    fresh: { name: 'Ferah', cat: 'life', v: { temperature: -12, exposure: 10, saturate: 115, whites: 15 } },
    coffee: { name: 'Kahve', cat: 'life', v: { temperature: 22, sepia: 25, contrast: 108, blacks: -10 } },
    city: { name: 'Şehir', cat: 'life', v: { contrast: 122, saturate: 90, temperature: -10, clarity: 40 } },
    // Doğa
    crystal: { name: 'Net doğa', cat: 'nature', v: { clarity: 45, sharpness: 35, saturate: 125, whites: 10 } },
    sea: { name: 'Deniz', cat: 'nature', v: { temperature: -28, saturate: 128, highlights: -10, clarity: 15 } },
    valley: { name: 'Yeşil vadi', cat: 'nature', v: { tint: -30, saturate: 125, shadows: 12 } },
    mist: { name: 'Sis', cat: 'nature', v: { fade: 35, brightness: 106, saturate: 85 } },
    // Portre
    softSkin: { name: 'Yumuşak cilt', cat: 'portrait', v: { denoise: 55, brightness: 104, temperature: 8, contrast: 95 } },
    peach: { name: 'Şeftali', cat: 'portrait', v: { temperature: 18, tint: 14, shadows: 15, fade: 10 } },
    studio: { name: 'Stüdyo', cat: 'portrait', v: { contrast: 112, whites: 18, blacks: -12, saturate: 96 } },
    // Evcil hayvan
    fluffy: { name: 'Yumuşak tüy', cat: 'pet', v: { brilliance: 25, temperature: 14, shadows: 20, denoise: 30, contrast: 96 } },
    paws: { name: 'Net patiler', cat: 'pet', v: { clarity: 40, sharpness: 45, saturate: 112, shadows: 12 } },
    // Yemek
    tasty: { name: 'Taze', cat: 'food', v: { saturate: 130, temperature: 12, clarity: 20, exposure: 8 } },
    bakery: { name: 'Fırın', cat: 'food', v: { temperature: 30, contrast: 106, brightness: 104, highlights: -10 } },
    // Koyu
    dark1: { name: 'Koyu I', cat: 'dark', v: { exposure: -20, contrast: 118, saturate: 90 } },
    dark2: { name: 'Koyu II', cat: 'dark', v: { exposure: -30, shadows: -20, saturate: 70, temperature: -8, vignette: 35 } },
    moody: { name: 'Loş', cat: 'dark', v: { exposure: -15, tint: -18, temperature: -15, blacks: 12, fade: 20 } },
    // Siyah beyaz
    silver: { name: 'Gümüş', cat: 'mono', v: { grayscale: 100, contrast: 105, whites: 18 } },
    charcoal: { name: 'Kömür', cat: 'mono', v: { grayscale: 100, contrast: 135, blacks: -20, grain: 25 } },
    oldPhoto: { name: 'Eski fotoğraf', cat: 'mono', v: { sepia: 80, fade: 30, grain: 40, vignette: 40 } },
    // Kış
    newYear: { name: 'Yılbaşı', cat: 'winter', v: { temperature: 18, tint: 6, saturate: 130, vignette: 30, brilliance: 15 } },
    snowWhite: { name: 'Kar beyazı', cat: 'winter', v: { temperature: -22, whites: 28, shadows: 15, saturate: 90 } },
    frost: { name: 'Ayaz', cat: 'winter', v: { temperature: -40, contrast: 110, clarity: 20 } },
    // Film
    filmWarm: { name: 'Sıcak film', cat: 'retro', v: { temperature: 18, contrast: 108, grain: 30, fade: 12 } },
    filmGreen: { name: 'Yeşil film', cat: 'retro', v: { tint: -14, saturate: 105, grain: 25, shadows: 10 } },
    tape: { name: 'Kaset', cat: 'retro', v: { saturate: 80, fade: 28, grain: 45, tint: 10 } }
  };

  const CATEGORIES = {
    all: 'Tümü', featured: 'Öne çıkan', sunset: 'Gün batımı', life: 'Hayat', nature: 'Doğa', portrait: 'Portre',
    pet: 'Evcil', food: 'Yemek', dark: 'Koyu', mono: 'Siyah beyaz', winter: 'Kış', retro: 'Nostalji'
  };
  const OLD_CATEGORIES = {
    sunset: ['sunset'], life: ['vivid', 'warm', 'cool', 'crisp', 'bright', 'dream'], dark: ['night', 'drama', 'cinema'],
    mono: ['bw', 'noir'], retro: ['retro', 'faded', 'film'], nature: ['forest', 'teal'], portrait: ['portrait', 'pink'], food: ['food']
  };
  for (const [cat, keys] of Object.entries(OLD_CATEGORIES)) for (const k of keys) FILTERS[k].cat = cat;
  const FEATURED = ['orig', 'autumn', 'goldenHour', 'fluffy', 'paws', 'crystal', 'tropic', 'dark2', 'cinema', 'vivid'];

  /* Hazır filtreyi istenen güçte (0-100) ayar değerlerine çevir */
  const filtersFor = (key, amount = 100) => {
    const base = App.state.defaultFilters();
    for (const [prop, value] of Object.entries(FILTERS[key].v)) {
      base[prop] = Math.round(base[prop] + (value - base[prop]) * amount / 100);
    }
    return Object.assign(base, { preset: key, amount });
  };
  const filtersIn = category => Object.keys(FILTERS).filter(k => (category === 'all' ? true
    : category === 'featured' ? FEATURED.includes(k) : k === 'orig' || FILTERS[k].cat === category));

  const ease = p => 1 - Math.pow(1 - p, 3);
  const easeBack = p => 1 + 2.7 * Math.pow(p - 1, 3) + 1.7 * Math.pow(p - 1, 2);
  const bounceOut = p => {
    const n = 7.5625, d = 2.75;
    if (p < 1 / d) return n * p * p;
    if (p < 2 / d) return n * (p -= 1.5 / d) * p + 0.75;
    if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + 0.9375;
    return n * (p -= 2.625 / d) * p + 0.984375;
  };

  /* p: 0 = görünmez/dışarıda, 1 = normal */
  const applyAnim = (state, type, p) => {
    const e = ease(p);
    const fadeFast = Math.min(1, p * 2);
    switch (type) {
      case 'fade': state.alpha *= p; break;
      case 'slideL': state.dx -= 1 - e; state.alpha *= fadeFast; break;
      case 'slideR': state.dx += 1 - e; state.alpha *= fadeFast; break;
      case 'slideU': state.dy += 1 - e; state.alpha *= fadeFast; break;
      case 'slideD': state.dy -= 1 - e; state.alpha *= fadeFast; break;
      case 'zoomIn': state.scale *= 0.3 + 0.7 * e; state.alpha *= p; break;
      case 'zoomOut': state.scale *= 1 + (1 - e) * 0.8; state.alpha *= p; break;
      case 'spin': state.rot -= (1 - e) * 180; state.scale *= 0.2 + 0.8 * e; state.alpha *= p; break;
      case 'blur': state.blur += (1 - p) * 40; state.alpha *= p; break;
      case 'pop': state.scale *= Math.max(0.001, easeBack(p)); state.alpha *= fadeFast; break;
      case 'bounce': state.dy -= (1 - bounceOut(p)) * 0.6; state.alpha *= fadeFast; break;
      case 'flip': state.sx *= Math.max(0.001, Math.sin(e * Math.PI / 2)); state.alpha *= fadeFast; break;
      case 'rotate': state.rot += (1 - e) * 55; state.dx += (1 - e) * 0.5; state.dy += (1 - e) * 0.2; state.alpha *= p; break;
      case 'stretch': state.sx *= 1 + (1 - e) * 1.6; state.scale *= 0.7 + 0.3 * e; state.alpha *= p; break;
      case 'typewriter': state.chars *= p; break;
    }
  };

  const applyLoop = (state, type, t, local, duration) => {
    const wave = f => Math.sin(t * Math.PI * 2 * f);
    switch (type) {
      case 'pulse': state.scale *= 1 + 0.07 * wave(1.4); break;
      case 'heartbeat': state.scale *= 1 + 0.16 * Math.max(0, wave(1.2)) ** 6 + 0.09 * Math.max(0, Math.sin(t * Math.PI * 2.4 - 1.7)) ** 6; break;
      case 'shake': state.dx += 0.006 * Math.sin(t * 61); state.dy += 0.005 * Math.sin(t * 47); break;
      case 'float': state.dy += 0.025 * wave(0.45); break;
      case 'swing': state.rot += 9 * wave(0.8); break;
      case 'spin': state.rot += t * 120; break;
      case 'blink': state.alpha *= Math.floor(t * 4) % 2 ? 0.2 : 1; break;
      case 'drift': state.scale *= 1 + 0.18 * clamp(local / duration, 0, 1); break;
      case 'wave': state.wave = t; break;
    }
  };

  const animState = (clip, layer) => {
    const a = clip.anim;
    const inDur = Math.min(a.inDur, clip.duration);
    const outDur = Math.min(a.outDur, clip.duration);
    // Geçişte önceki klip, çıkış animasyonundan önceki haliyle durur
    const local = layer.outgoing ? Math.max(0, clip.duration - 1e-3 - (a.out === 'none' ? 0 : outDur)) : layer.local;
    const state = { alpha: 1, dx: 0, dy: 0, scale: 1, sx: 1, rot: 0, blur: 0, chars: 1, wave: null, local };
    if (a.in !== 'none' && local < inDur) applyAnim(state, a.in, clamp(local / inDur, 0, 1));
    const left = clip.duration - local;
    if (a.out !== 'none' && left < outDur) applyAnim(state, a.out, clamp(left / outDur, 0, 1));
    if (a.loop !== 'none') applyLoop(state, a.loop, layer.local, local, clip.duration);
    return state;
  };

  const previousClip = clip => (clip.kind === 'effect' ? null : App.state.trackClips(clip.trackId, clip.id)
    .find(c => Math.abs(App.state.endOf(c) - clip.start) < 0.05 && c.kind !== 'audio' && c.kind !== 'effect') || null);

  /* t anında klibin kaynak zamanı */
  const layerFor = (clip, t) => {
    const local = t - clip.start;
    const max = App.state.sourceLength(clip);
    const raw = App.speed.sourceOf(clip, local);
    const limit = Number.isFinite(max) ? Math.max(0, max - 0.04) : raw;
    return { clip, local, srcTime: clamp(raw, 0, limit), frozen: raw > limit, outgoing: local >= clip.duration };
  };

  /* Alttan üste doğru çizilecek katmanlar */
  const layersAt = (project, t) => {
    const items = [];
    for (let i = project.tracks.length - 1; i >= 0; i--) {
      const track = project.tracks[i];
      if (track.type !== 'visual' || track.hidden) continue;
      const clip = project.clips.find(c => c.trackId === track.id && t >= c.start - 1e-6 && t < c.start + c.duration - 1e-6);
      if (!clip) continue;
      if (clip.kind === 'effect') { items.push({ fx: layerFor(clip, t) }); continue; }
      const tr = clip.transition;
      const dur = Math.min(tr.dur, clip.duration);
      const local = t - clip.start;
      const prev = tr.type !== 'none' && local < dur ? previousClip(clip) : null;
      if (prev) {
        items.push({ transition: tr.type, p: clamp(local / dur, 0, 1), from: layerFor(prev, t), to: layerFor(clip, t), main: track.main });
      } else {
        items.push({ layer: layerFor(clip, t), main: track.main });
      }
    }
    return items;
  };

  /* Çizimde kullanılan medya katmanları */
  const mediaLayers = item => (item.transition ? [item.from, item.to] : item.layer ? [item.layer] : []);

  const filterString = (f, extraBlur, unit) => {
    const parts = [];
    if (f) {
      if (f.brightness !== 100) parts.push(`brightness(${f.brightness}%)`);
      if (f.contrast !== 100) parts.push(`contrast(${f.contrast}%)`);
      if (f.saturate !== 100) parts.push(`saturate(${f.saturate}%)`);
      if (f.sepia) parts.push(`sepia(${f.sepia}%)`);
      if (f.grayscale) parts.push(`grayscale(${f.grayscale}%)`);
      if (f.hue) parts.push(`hue-rotate(${f.hue}deg)`);
    }
    const blur = (f?.blur || 0) + extraBlur;
    if (blur > 0.05) parts.push(`blur(${(blur * unit).toFixed(2)}px)`);
    return parts.join(' ') || 'none';
  };

  const sizeOf = source => ({
    w: source.videoWidth || source.naturalWidth || source.width,
    h: source.videoHeight || source.naturalHeight || source.height
  });

  const drawMedia = (ctx, W, H, layer, source) => {
    const clip = App.kf.resolve(layer.clip, layer.local);
    const { w: sw, h: sh } = sizeOf(source);
    if (!sw || !sh) return null;
    const a = animState(clip, layer);
    const unit = Math.min(W, H) / 1080;
    const { l, t, r, b } = clip.crop;
    const cw = Math.max(0.02, 1 - l - r), ch = Math.max(0.02, 1 - t - b);
    const fit = clip.fit === 'cover' ? Math.max(W / (sw * cw), H / (sh * ch)) : Math.min(W / (sw * cw), H / (sh * ch));
    const w = sw * cw * fit * clip.scale * a.scale;
    const h = sh * ch * fit * clip.scale * a.scale;
    const cx = W / 2 + (clip.x + a.dx) * W;
    const cy = H / 2 + (clip.y + a.dy) * H;
    const rot = (clip.rotation + a.rot) * Math.PI / 180;

    let image = source;
    if (App.fx.needsProcessing(clip.filters, clip.chroma)) image = App.fx.process(source, sw, sh, clip.filters, clip.chroma);
    const cut = App.matte.maskFor(clip, layer.srcTime);
    if (cut) { const size = sizeOf(image); image = App.matte.compose(image, size.w, size.h, cut, clip.matte); }
    const { w: iw, h: ih } = sizeOf(image);

    const place = target => {
      target.translate(cx, cy);
      target.rotate(rot);
      target.scale((clip.flipH ? -1 : 1) * a.sx, clip.flipV ? -1 : 1);
    };
    const stab = App.motion.stabAt(clip, layer.srcTime);
    const paint = (target, inLayer) => {
      target.save();
      place(target);
      target.save();
      if (stab) {
        // Sabitleme görüntüyü klibin kendi çerçevesi içinde kaydırıp büyütür
        target.beginPath();
        target.rect(-w / 2, -h / 2, w, h);
        target.clip();
        target.translate(stab.dx * w / cw, stab.dy * h / ch);
        target.rotate(stab.rot);
        target.scale(stab.zoom, stab.zoom);
      }
      target.filter = filterString(clip.filters, a.blur, unit);
      target.drawImage(image, l * iw, t * ih, cw * iw, ch * ih, -w / 2, -h / 2, w, h);
      if (clip.filters.grain) {
        target.filter = 'none';
        App.fx.grainRect(target, -w / 2, -h / 2, w, h, Math.floor(layer.local * 30), clip.filters.grain / 100);
      }
      target.restore();
      const v = clip.filters.vignette / 100;
      if (v > 0) {
        target.filter = 'none';
        target.globalCompositeOperation = inLayer ? 'source-atop' : target.globalCompositeOperation;
        const outer = Math.hypot(w, h) / 2;
        const g = target.createRadialGradient(0, 0, outer * 0.35, 0, 0, outer);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(1, `rgba(0,0,0,${v})`);
        target.fillStyle = g;
        target.fillRect(-w / 2, -h / 2, w, h);
      }
      target.restore();
    };

    ctx.save();
    ctx.globalAlpha *= clamp(clip.opacity * a.alpha, 0, 1);
    ctx.globalCompositeOperation = clip.blend;
    const masked = clip.mask.type !== 'none';
    // Maske, yeşil ekran ve karışım modunda önce ayrı katmanda hazırlanır
    if (masked || (clip.filters.vignette && (clip.chroma.on || cut || clip.blend !== 'source-over'))) {
      const own = App.fx.buffer('layer', W, H);
      paint(own.ctx, true);
      if (masked) {
        const shape = App.fx.buffer('mask', W, H);
        shape.ctx.save();
        place(shape.ctx);
        if (clip.mask.feather) shape.ctx.filter = `blur(${(clip.mask.feather * unit).toFixed(1)}px)`;
        App.fx.maskPath(shape.ctx, clip.mask, w, h);
        shape.ctx.fillStyle = '#000';
        shape.ctx.fill();
        shape.ctx.restore();
        // Maske görüntünün dışına taşmaz
        own.ctx.globalCompositeOperation = clip.mask.invert ? 'destination-out' : 'destination-in';
        own.ctx.drawImage(shape.canvas, 0, 0);
      }
      ctx.drawImage(own.canvas, 0, 0);
    } else {
      paint(ctx, false);
    }
    ctx.restore();
    return { id: clip.id, cx, cy, w, h, rot };
  };

  const wrapLines = (ctx, text, maxWidth) => {
    const lines = [];
    for (const paragraph of text.split('\n')) {
      let line = '';
      for (const word of paragraph.split(' ')) {
        const next = line ? line + ' ' + word : word;
        if (line && ctx.measureText(next).width > maxWidth) { lines.push(line); line = word; }
        else line = next;
      }
      lines.push(line);
    }
    return lines;
  };

  const graphemes = new Intl.Segmenter('tr', { granularity: 'grapheme' });

  const drawText = (ctx, W, H, layer) => {
    const clip = App.kf.resolve(layer.clip, layer.local);
    const s = clip.text;
    const a = animState(clip, layer);
    const unit = Math.min(W, H) / 1080;
    const size = s.size * unit;

    ctx.save();
    ctx.font = `${s.italic ? 'italic ' : ''}${s.bold ? 700 : 400} ${size}px "${s.font}", sans-serif`;
    ctx.letterSpacing = `${(s.spacing * unit).toFixed(2)}px`;
    const lines = wrapLines(ctx, s.content || ' ', W * 0.92);
    const widths = lines.map(l => ctx.measureText(l).width);
    const lineH = size * s.lineHeight;
    const textW = Math.max(size * 0.5, ...widths);
    const boxW = textW + size * 0.7;
    const boxH = lines.length * lineH + size * 0.3;
    const cx = W / 2 + (clip.x + a.dx) * W;
    const cy = H / 2 + (clip.y + a.dy) * H;
    const rot = (clip.rotation + a.rot) * Math.PI / 180;
    const scale = clip.scale * a.scale;

    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.scale(scale * a.sx * (clip.flipH ? -1 : 1), scale * (clip.flipV ? -1 : 1));
    ctx.globalAlpha *= clamp(clip.opacity * a.alpha, 0, 1);
    ctx.globalCompositeOperation = clip.blend;
    ctx.filter = filterString(null, a.blur, unit);

    if (s.bg > 0) {
      ctx.save();
      ctx.globalAlpha *= s.bg / 100;
      ctx.fillStyle = s.bgColor;
      ctx.beginPath();
      ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, size * 0.18);
      ctx.fill();
      ctx.restore();
    }

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.lineJoin = 'round';

    const paintRun = (text, x, y, color) => {
      if (s.glow > 0) {
        ctx.save();
        ctx.shadowColor = s.glowColor;
        ctx.shadowBlur = s.glow * unit;
        ctx.fillStyle = s.glowColor;
        ctx.fillText(text, x, y);
        ctx.fillText(text, x, y);
        ctx.restore();
      }
      ctx.save();
      if (s.shadow > 0) {
        ctx.shadowColor = 'rgba(0,0,0,0.75)';
        ctx.shadowBlur = s.shadow * unit;
        ctx.shadowOffsetX = ctx.shadowOffsetY = s.shadow * unit * 0.4;
      }
      if (s.stroke > 0) {
        ctx.lineWidth = s.stroke * unit * 2;
        ctx.strokeStyle = s.strokeColor;
        ctx.strokeText(text, x, y);
        ctx.shadowColor = 'transparent';
      }
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
      ctx.restore();
    };

    // Karaoke: otomatik alt yazıda gerçek kelime zamanları, diğerlerinde eşit aralık
    const words = lines.join(' ').split(' ').filter(Boolean).length;
    const active = !s.karaoke ? -1 : clip.words?.length === words
      ? clip.words.filter(t => t <= layer.local + 1e-3).length - 1
      : Math.min(words - 1, Math.floor(layer.local / clip.duration * words));
    let wordIndex = 0;
    let budget = a.chars >= 1 ? Infinity : Math.floor(lines.join('').length * a.chars);

    lines.forEach((full, i) => {
      const line = full.slice(0, Math.max(0, budget));
      budget -= full.length;
      const x = s.align === 'left' ? -textW / 2 : s.align === 'right' ? textW / 2 - widths[i] : -widths[i] / 2;
      const y = (i - (lines.length - 1) / 2) * lineH;
      if (a.wave !== null) {
        let before = '', n = 0;
        for (const { segment } of graphemes.segment(line)) {
          paintRun(segment, x + ctx.measureText(before).width, y + Math.sin(a.wave * 8 - n++ * 0.6) * size * 0.13, s.color);
          before += segment;
        }
      } else if (line) {
        paintRun(line, x, y, s.color);
      }
      let before = '';
      for (const word of full.split(' ')) {
        if (word) {
          if (wordIndex === active && before.length < line.length) paintRun(word, x + ctx.measureText(before).width, y, s.karaokeColor);
          wordIndex++;
        }
        before += word + ' ';
      }
    });
    ctx.restore();
    return { id: clip.id, cx, cy, w: boxW * scale, h: boxH * scale, rot };
  };

  /* Kapatma: altındaki görüntünün seçilen bölgesini mozaik, bulanık veya düz renk yapar */
  const drawCensor = (ctx, W, H, layer) => {
    const clip = App.kf.resolve(layer.clip, layer.local);
    const c = clip.censor;
    const unit = Math.min(W, H) / 1080;
    const cx = W / 2 + clip.x * W, cy = H / 2 + clip.y * H;
    const rot = clip.rotation * Math.PI / 180;
    const w = c.w * W * clip.scale, h = c.h * H * clip.scale;
    const strength = c.strength / 100;
    const snap = App.fx.snapshot(ctx, 'censor');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.beginPath();
    if (c.shape === 'ellipse') ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
    else ctx.roundRect(-w / 2, -h / 2, w, h, Math.min(w, h) * 0.08);
    ctx.clip();
    ctx.rotate(-rot);
    ctx.translate(-cx, -cy);
    if (c.mode === 'color') {
      ctx.fillStyle = c.color || '#000000';
      ctx.fillRect(0, 0, W, H);
    } else if (c.mode === 'blur') {
      ctx.filter = `blur(${((6 + strength * 55) * unit).toFixed(1)}px)`;
      ctx.drawImage(snap, 0, 0);
    } else {
      const block = Math.max(3, (10 + strength * 70) * unit);
      const small = App.fx.buffer('censor-small', Math.max(1, Math.round(W / block)), Math.max(1, Math.round(H / block)));
      small.ctx.drawImage(snap, 0, 0, small.canvas.width, small.canvas.height);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small.canvas, 0, 0, W, H);
    }
    ctx.restore();
    return { id: clip.id, cx, cy, w, h, rot };
  };

  /* El çizimi: noktalar kutu merkezine göre, tuval genişliği ve yüksekliğinin oranı olarak */
  const paintDrawing = (ctx, W, H, drawing, progress = 1) => {
    const unit = Math.min(W, H) / 1080;
    let budget = progress >= 1 ? Infinity : Math.floor(drawing.strokes.reduce((n, s) => n + s.points.length, 0) * progress);
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const stroke of drawing.strokes) {
      const points = stroke.points.slice(0, Math.max(0, budget));
      budget -= stroke.points.length;
      if (!points.length) continue;
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.width * unit;
      ctx.beginPath();
      ctx.moveTo(points[0][0] * W, points[0][1] * H);
      if (points.length === 1) ctx.lineTo(points[0][0] * W + 0.1, points[0][1] * H);
      for (const [x, y] of points.slice(1)) ctx.lineTo(x * W, y * H);
      ctx.stroke();
    }
  };

  const drawSticker = (ctx, W, H, layer) => {
    const clip = App.kf.resolve(layer.clip, layer.local);
    const a = animState(clip, layer);
    const unit = Math.min(W, H) / 1080;
    const cx = W / 2 + (clip.x + a.dx) * W;
    const cy = H / 2 + (clip.y + a.dy) * H;
    const rot = (clip.rotation + a.rot) * Math.PI / 180;
    const scale = clip.scale * a.scale;
    const { sticker } = clip;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.scale(scale * a.sx * (clip.flipH ? -1 : 1), scale * (clip.flipV ? -1 : 1));
    ctx.globalAlpha *= clamp(clip.opacity * a.alpha, 0, 1);
    ctx.globalCompositeOperation = clip.blend;
    ctx.filter = filterString(null, a.blur, unit);
    let box = { w: 320 * unit, h: 320 * unit };
    if (sticker.drawing) {
      paintDrawing(ctx, W, H, sticker.drawing, a.chars);
      box = { w: sticker.drawing.w * W, h: sticker.drawing.h * H };
    } else if (sticker.emoji) {
      ctx.font = `${260 * unit}px "Segoe UI Emoji", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff';
      ctx.fillText(sticker.emoji, 0, 12 * unit);
    } else {
      box = App.fx.drawShape(ctx, sticker.shape, 160 * unit, sticker.color);
    }
    ctx.restore();
    return { id: clip.id, cx, cy, w: box.w * scale, h: box.h * scale, rot };
  };

  const drawLayer = (ctx, W, H, layer, getSource) => {
    if (layer.clip.kind === 'text') return drawText(ctx, W, H, layer);
    if (layer.clip.kind === 'sticker') return drawSticker(ctx, W, H, layer);
    if (layer.clip.kind === 'censor') return drawCensor(ctx, W, H, layer);
    const source = getSource(layer);
    return source ? drawMedia(ctx, W, H, layer, source) : null;
  };

  const effectParams = (ctx, W, H, t, k) => ({ W, H, t, n: Math.floor(t * 30 + 1e-3), k, u: Math.min(W, H) / 1080 });

  const drawTransition = (ctx, W, H, item, getSource, boxes) => {
    const { transition, p, from, to } = item;
    const draw = (layer, setup) => {
      ctx.save();
      setup?.();
      const box = drawLayer(ctx, W, H, layer, getSource);
      ctx.restore();
      if (box && layer === to) boxes.push(box);
    };
    const zoom = k => { ctx.translate(W / 2, H / 2); ctx.scale(k, k); ctx.translate(-W / 2, -H / 2); };
    const clipRect = (x, y, w, h) => () => { ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); };
    const reveal = path => { draw(from); draw(to, () => { ctx.beginPath(); path(); ctx.clip(); }); };
    const post = type => {
      const k = Math.sin(p * Math.PI);
      draw(p < 0.5 ? from : to);
      if (k > 0.02) App.fx.applyEffect(ctx, type, effectParams(ctx, W, H, p * 0.6, k));
    };
    const e = p * p * (3 - 2 * p);
    const R = Math.hypot(W, H) / 2;
    switch (transition) {
      case 'black':
      case 'white':
        draw(p < 0.5 ? from : to);
        ctx.save();
        ctx.globalAlpha = 1 - Math.abs(p - 0.5) * 2;
        ctx.fillStyle = transition === 'black' ? '#000' : '#fff';
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
        break;
      case 'wipe': draw(from, clipRect(W * e, 0, W * (1 - e), H)); draw(to, clipRect(0, 0, W * e, H)); break;
      case 'wipeL': draw(from, clipRect(0, 0, W * (1 - e), H)); draw(to, clipRect(W * (1 - e), 0, W * e, H)); break;
      case 'wipeD': draw(from, clipRect(0, H * e, W, H * (1 - e))); draw(to, clipRect(0, 0, W, H * e)); break;
      case 'wipeU': draw(from, clipRect(0, 0, W, H * (1 - e))); draw(to, clipRect(0, H * (1 - e), W, H * e)); break;
      case 'slide': draw(from, () => ctx.translate(-W * e, 0)); draw(to, () => ctx.translate(W * (1 - e), 0)); break;
      case 'slideR': draw(from, () => ctx.translate(W * e, 0)); draw(to, () => ctx.translate(-W * (1 - e), 0)); break;
      case 'slideU': draw(from, () => ctx.translate(0, -H * e)); draw(to, () => ctx.translate(0, H * (1 - e))); break;
      case 'slideD': draw(from, () => ctx.translate(0, H * e)); draw(to, () => ctx.translate(0, -H * (1 - e))); break;
      case 'zoom':
        draw(from, () => { zoom(1 + e); ctx.globalAlpha = 1 - e; });
        draw(to, () => { zoom(0.6 + 0.4 * e); ctx.globalAlpha = e; });
        break;
      case 'zoomOut':
        draw(from, () => { zoom(1 - 0.5 * e); ctx.globalAlpha = 1 - e; });
        draw(to, () => { zoom(1.6 - 0.6 * e); ctx.globalAlpha = e; });
        break;
      case 'spin':
        draw(p < 0.5 ? from : to, () => {
          ctx.translate(W / 2, H / 2);
          ctx.rotate((p < 0.5 ? e : e - 1) * Math.PI * 2);
          const k = Math.max(0.05, Math.abs(1 - 2 * e));
          ctx.scale(k, k);
          ctx.translate(-W / 2, -H / 2);
        });
        break;
      case 'circle': reveal(() => ctx.arc(W / 2, H / 2, R * e, 0, Math.PI * 2)); break;
      case 'diamond': reveal(() => {
        const d = (W / 2 + H / 2) * e * 1.05;
        ctx.moveTo(W / 2, H / 2 - d); ctx.lineTo(W / 2 + d, H / 2); ctx.lineTo(W / 2, H / 2 + d); ctx.lineTo(W / 2 - d, H / 2);
        ctx.closePath();
      }); break;
      case 'clock': reveal(() => {
        ctx.moveTo(W / 2, H / 2);
        ctx.arc(W / 2, H / 2, R * 1.05, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * e);
        ctx.closePath();
      }); break;
      case 'doors':
        draw(to);
        draw(from, () => { clipRect(0, 0, W / 2 * (1 - e), H)(); ctx.translate(-W / 2 * e, 0); });
        draw(from, () => { clipRect(W / 2 + W / 2 * e, 0, W / 2 * (1 - e), H)(); ctx.translate(W / 2 * e, 0); });
        break;
      case 'blinds': reveal(() => { for (let i = 0; i < 8; i++) ctx.rect(0, i * H / 8, W, H / 8 * e); }); break;
      case 'blurT': post('blur'); break;
      case 'pixelT': post('pixel'); break;
      case 'glitchT': post('glitch'); break;
      case 'zoomBlurT': post('zoomBlur'); break;
      default: // karışma
        draw(from);
        draw(to, () => { ctx.globalAlpha = p; });
    }
  };

  /* Ana parçadaki görüntünün bulanık, ekranı dolduran kopyası */
  const drawBlurBackground = (ctx, W, H, layer, getSource) => {
    if (layer.clip.kind !== 'video' && layer.clip.kind !== 'image') return;
    const source = getSource(layer);
    if (!source) return;
    const { w, h } = sizeOf(source);
    if (!w || !h) return;
    const k = Math.max(W / w, H / h) * 1.15;
    ctx.save();
    ctx.filter = `blur(${Math.round(Math.min(W, H) * 0.035)}px) brightness(60%)`;
    ctx.drawImage(source, (W - w * k) / 2, (H - h * k) / 2, w * k, h * k);
    ctx.restore();
  };

  /* Efekt klibi: o ana kadar çizilen her şeyi işler */
  const drawEffect = (ctx, W, H, layer) => {
    const { effect, filters } = layer.clip;
    if (effect.type !== 'adjust') {
      App.fx.applyEffect(ctx, effect.type, effectParams(ctx, W, H, layer.local, effect.intensity / 100));
      return;
    }
    const snap = App.fx.snapshot(ctx, 'adjust');
    const image = App.fx.needsProcessing(filters) ? App.fx.process(snap, W, H, filters) : snap;
    ctx.save();
    ctx.filter = filterString(filters, 0, Math.min(W, H) / 1080);
    ctx.drawImage(image, 0, 0, W, H);
    ctx.filter = 'none';
    if (filters.grain) App.fx.grainRect(ctx, 0, 0, W, H, Math.floor(layer.local * 30), filters.grain / 100);
    if (filters.vignette) App.fx.applyEffect(ctx, 'vignette', effectParams(ctx, W, H, layer.local, filters.vignette / 100));
    ctx.restore();
  };

  /* getSource(layer) -> çizilebilir video/görsel veya null. Seçim kutularını döndürür. */
  const draw = (ctx, W, H, project, t, getSource) => {
    const boxes = [];
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.filter = 'none';
    if (project.bgMode === 'gradient') {
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, project.background);
      g.addColorStop(1, project.background2);
      ctx.fillStyle = g;
    } else {
      ctx.fillStyle = project.background;
    }
    ctx.fillRect(0, 0, W, H);
    const items = layersAt(project, t);
    if (project.bgMode === 'blur') {
      const main = items.find(i => i.main);
      if (main) drawBlurBackground(ctx, W, H, main.layer || (main.p < 0.5 ? main.from : main.to), getSource);
    }
    for (const item of items) {
      if (item.fx) drawEffect(ctx, W, H, item.fx);
      else if (item.transition) drawTransition(ctx, W, H, item, getSource, boxes);
      else {
        const box = drawLayer(ctx, W, H, item.layer, getSource);
        if (box) boxes.push(box);
      }
    }
    ctx.restore();
    return boxes;
  };

  /* Klip sesinin t anındaki kazancı (anahtar kare ve solma dahil) */
  const gainAt = (clip, local) => {
    const fin = Math.min(clip.fadeIn, clip.duration), fout = Math.min(clip.fadeOut, clip.duration);
    let g = App.kf.valueAt(clip, 'volume', local);
    if (fin > 0 && local < fin) g *= clamp(local / fin, 0, 1);
    if (fout > 0 && clip.duration - local < fout) g *= clamp((clip.duration - local) / fout, 0, 1);
    return Math.max(0, g);
  };

  return { CATEGORIES, filtersFor, filtersIn, paintDrawing, ANIMS, LOOPS, TRANSITIONS, BLENDS, FILTERS, layersAt, mediaLayers, draw, gainAt, previousClip, filterString };
})();
