'use strict';

/* Sağ panel: seçili klibin (veya projenin) özellikleri */
App.inspector = (() => {
  const { h, clamp, toast } = App.util;
  const state = App.state;
  const S = state.S;
  const FONTS = ['Segoe UI', 'Arial', 'Arial Black', 'Impact', 'Bahnschrift', 'Verdana', 'Trebuchet MS', 'Candara', 'Franklin Gothic Medium',
    'Georgia', 'Times New Roman', 'Constantia', 'Courier New', 'Consolas', 'Comic Sans MS', 'Segoe Script', 'Segoe Print', 'Ink Free', 'Gabriola'];
  let root;
  let tab = null;
  let filterCategory = 'featured';
  let updaters = [];     // dışarıdan değişen değerleri yansıtır
  let interacting = false;

  const init = () => {
    root = document.getElementById('inspector');
    App.on('select', render);
    App.on('change', () => { if (!interacting) render(); });
    // Anahtar kareli kliplerde değerler zamanla birlikte güncellenir
    App.on('time', () => {
      const clip = state.selected();
      if (clip && !interacting && (App.kf.hasAny(clip) || clip.curve)) refresh();
    });
    render();
  };

  const refresh = () => updaters.forEach(fn => fn());

  /* Değer değişirken: canlı önizle. Bırakıldığında: geçmişe yaz. */
  const live = () => {
    App.player.requestRender();
    App.timeline.render();
  };
  const done = () => {
    interacting = false;
    state.commit();
    App.player.requestRender();
  };

  const slider = (label, { get, set, min, max, step = 1, reset, format = v => Math.round(v), key }) => {
    const input = h('input', { type: 'range', min, max, step, 'aria-label': label });
    const out = h('output');
    const update = () => { input.value = get(); out.textContent = format(get()); };
    update();
    updaters.push(update);
    input.addEventListener('input', () => {
      interacting = true;
      set(Number(input.value));
      out.textContent = format(get());
      live();
    });
    input.addEventListener('change', done);
    return h('div', { class: 'row' + (key ? ' keyed' : '') },
      h('label', {
        title: reset !== undefined ? 'Sıfırlamak için çift tıkla' : '',
        ondblclick: () => { if (reset === undefined) return; set(reset); update(); done(); }
      }, label),
      input, out, key || null);
  };

  /* Anahtar kare ekle/kaldır düğmesi */
  const keyButton = (clip, prop) => {
    const button = h('button', { class: 'kf', title: 'Bu anda anahtar kare ekle / kaldır' });
    const update = () => {
      const here = !!App.kf.find(clip, prop, App.kf.localNow(clip));
      button.textContent = here ? '◆' : '◇';
      button.classList.toggle('on', App.kf.animated(clip, prop));
    };
    button.addEventListener('click', () => {
      if (S.time < clip.start - 1e-3 || S.time > state.endOf(clip) + 1e-3) return toast('Önce oynatma çizgisini bu klibin üzerine getir.');
      App.kf.toggle(clip, prop);
      done();
    });
    update();
    updaters.push(update);
    return button;
  };

  const field = (label, control) => h('div', { class: 'row wide' }, h('label', {}, label), control);

  const color = (label, obj, key) => {
    const input = h('input', { type: 'color', value: obj[key], 'aria-label': label });
    input.addEventListener('input', () => { interacting = true; obj[key] = input.value; live(); });
    input.addEventListener('change', done);
    return field(label, input);
  };

  /* options: { değer: etiket } veya sırası korunacaksa [[değer, etiket], ...] */
  const segmented = (options, current, onPick, cls = 'seg') => h('div', { class: cls },
    (Array.isArray(options) ? options : Object.entries(options)).map(([value, label]) => h('button', {
      class: String(current) === value ? 'active' : '',
      onclick: () => { onPick(value); done(); }
    }, label)));

  const select = (label, options, current, onPick) => field(label, h('select', {
    'aria-label': label, onchange: e => { onPick(e.target.value); done(); }
  }, Object.entries(options).map(([value, name]) => h('option', { value, selected: value === current }, name))));

  const toggle = (label, obj, key, text) => field(label, h('div', { class: 'seg' },
    h('button', { class: obj[key] ? 'active' : '', onclick: () => { obj[key] = !obj[key]; done(); } }, text)));

  const button = (text, onclick, cls = 'btn block') => h('button', { class: cls, onclick }, text);
  const section = text => h('div', { class: 'section' }, text);
  const hint = text => h('p', { class: 'hint' }, text);
  const pct = v => `${Math.round(v)}%`;
  const sec = v => `${v.toFixed(1)} sn`;
  const deg = v => `${Math.round(v)}°`;

  const rawSlider = (label, obj, key, min, max, reset, format, step) => slider(label, {
    get: () => obj[key], set: v => { obj[key] = v; }, min, max, reset, format, step
  });
  /* 0-1 arası değerleri yüzde olarak göster */
  const percentSlider = (label, obj, key, min, max, reset) => slider(label, {
    get: () => obj[key] * 100, set: v => { obj[key] = v / 100; }, min, max, reset: reset * 100, format: pct
  });
  /* Anahtar kare destekli kaydırıcı */
  const animSlider = (label, clip, prop, factor, min, max, reset, format = pct) => slider(label, {
    get: () => App.kf.get(clip, prop) * factor, set: v => App.kf.set(clip, prop, v / factor), min, max, reset: reset * factor, format,
    key: keyButton(clip, prop)
  });

  const tabsFor = clip => {
    switch (clip.kind) {
      case 'video': return { view: 'Temel', crop: 'Kırp', mask: 'Maske', chroma: 'Arka plan', filter: 'Renk', quality: 'Kalite', audio: 'Ses', speed: 'Hız', anim: 'Animasyon' };
      case 'image': return { view: 'Temel', crop: 'Kırp', mask: 'Maske', chroma: 'Arka plan', filter: 'Renk', quality: 'Kalite', anim: 'Animasyon' };
      case 'censor': return { censor: 'Kapatma', view: 'Konum' };
      case 'audio': return { audio: 'Ses', speed: 'Hız' };
      case 'sticker': return { sticker: 'Çıkartma', view: 'Konum', anim: 'Animasyon' };
      case 'effect': return { effect: 'Efekt' };
      default: return { text: 'Metin', view: 'Konum', anim: 'Animasyon' };
    }
  };

  const LAYOUTS = {
    full: ['Tam', 0, 0, 1, 'cover'], left: ['Sol yarı', -0.25, 0, 1, 'half-w'], right: ['Sağ yarı', 0.25, 0, 1, 'half-w'],
    top: ['Üst yarı', 0, -0.25, 1, 'half-h'], bottom: ['Alt yarı', 0, 0.25, 1, 'half-h'],
    tl: ['Sol üst', -0.3, -0.3, 0.35], tr: ['Sağ üst', 0.3, -0.3, 0.35], bl: ['Sol alt', -0.3, 0.3, 0.35], br: ['Sağ alt', 0.3, 0.3, 0.35]
  };

  /* Görüntüyü, ekranın istenen oranını dolduracak şekilde ortadan kırp */
  const cropToRatio = (clip, ratio) => {
    const asset = App.media.get(clip.assetId);
    if (!asset) return;
    const source = asset.width / asset.height;
    const x = source > ratio ? (1 - ratio / source) / 2 : 0;
    const y = source < ratio ? (1 - source / ratio) / 2 : 0;
    clip.crop = { l: x, r: x, t: y, b: y };
  };

  const applyLayout = (clip, key) => {
    const [, x, y, scale, mode] = LAYOUTS[key];
    const [w, hh] = state.ASPECTS[S.project.aspect];
    clip.crop = { l: 0, t: 0, r: 0, b: 0 };
    clip.fit = 'contain';
    if (mode === 'cover') clip.fit = 'cover';
    else if (mode) {
      cropToRatio(clip, mode === 'half-w' ? w / 2 / hh : w / (hh / 2));
    }
    clip.keyframes = Object.fromEntries(Object.entries(clip.keyframes).filter(([k]) => !['x', 'y', 'scale'].includes(k)));
    Object.assign(clip, { x, y, scale, rotation: clip.rotation });
  };

  const panels = {
    view: clip => {
      const media = clip.kind === 'video' || clip.kind === 'image';
      const keyed = App.kf.hasAny(clip);
      return [
        section('DÖNÜŞÜM'),
        animSlider('Ölçek', clip, 'scale', 100, 5, 400, 1),
        animSlider('Yatay', clip, 'x', 100, -100, 100, 0),
        animSlider('Dikey', clip, 'y', 100, -100, 100, 0),
        animSlider('Döndür', clip, 'rotation', 1, -180, 180, 0, deg),
        animSlider('Opaklık', clip, 'opacity', 100, 0, 100, 1),
        keyed ? h('div', { class: 'seg' },
          h('button', { onclick: () => App.kf.jump(clip, -1) }, '◀ Önceki ◆'),
          h('button', { onclick: () => App.kf.jump(clip, 1) }, 'Sonraki ◆ ▶')) : null,
        keyed ? select('Ara geçiş', { smooth: 'Yumuşak', linear: 'Doğrusal' }, clip.kfEase, v => { clip.kfEase = v; }) : null,
        keyed ? null : hint('Hareket için: ◇ ile anahtar kare ekle, çizgiyi ileri al ve değeri değiştir.'),
        select('Karışım', App.render.BLENDS, clip.blend, v => { clip.blend = v; }),
        field('Çevir', h('div', { class: 'seg' },
          h('button', { class: clip.flipH ? 'active' : '', onclick: () => { clip.flipH = !clip.flipH; done(); } }, 'Yatay'),
          h('button', { class: clip.flipV ? 'active' : '', onclick: () => { clip.flipV = !clip.flipV; done(); } }, 'Dikey'),
          h('button', { onclick: () => { App.kf.set(clip, 'rotation', ((App.kf.get(clip, 'rotation') + 270) % 360) - 180); done(); } }, '90° ↻'))),
        media ? field('Yerleşim', segmented({ contain: 'Sığdır', cover: 'Doldur' }, clip.fit, v => { clip.fit = v; clip.x = clip.y = 0; clip.scale = 1; })) : null,
        media ? section('EKRAN DÜZENİ') : null,
        media ? segmented(Object.fromEntries(Object.entries(LAYOUTS).map(([k, v]) => [k, v[0]])), '', key => applyLayout(clip, key), 'chips') : null,
        button('Dönüşümü sıfırla', () => {
          Object.assign(clip, { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false, blend: 'source-over' });
          clip.keyframes = clip.keyframes.volume ? { volume: clip.keyframes.volume } : {};
          delete clip.tracked;
          done();
        }),
        media && !App.noModel ? section('OTOMATİK KADRAJ') : null,
        media && !App.noModel ? button('Oranı değiştir, kişiyi izle', App.auto.openReframe) : null,
        ...App.motion.controls(clip, { section, button, hint, segmented })
      ];
    },

    crop: clip => [
      section('ORANA GÖRE'),
      segmented({ free: 'Tamamı', '1': '1:1', '0.5625': '9:16', '1.7778': '16:9', '0.8': '4:5', '1.3333': '4:3' }, '', value => {
        if (value === 'free') clip.crop = { l: 0, t: 0, r: 0, b: 0 };
        else cropToRatio(clip, Number(value));
      }, 'chips'),
      section('KENARLAR'),
      percentSlider('Sol', clip.crop, 'l', 0, 49, 0),
      percentSlider('Sağ', clip.crop, 'r', 0, 49, 0),
      percentSlider('Üst', clip.crop, 't', 0, 49, 0),
      percentSlider('Alt', clip.crop, 'b', 0, 49, 0)
    ],

    mask: clip => {
      const m = clip.mask;
      return [
        segmented(App.fx.MASKS, m.type, v => { m.type = v; }, 'chips'),
        ...(m.type === 'none' ? [hint('Maske, görüntünün yalnızca seçilen şeklin içinde kalan kısmını gösterir.')] : [
          m.type === 'linear' ? null : percentSlider('Boyut', m, 'size', 5, 150, 0.7),
          percentSlider('Yatay', m, 'x', -60, 60, 0),
          percentSlider('Dikey', m, 'y', -60, 60, 0),
          rawSlider('Döndür', m, 'rotation', -180, 180, 0, deg),
          rawSlider('Yumuşatma', m, 'feather', 0, 150, 0),
          toggle('Ters', m, 'invert', 'Maskeyi tersine çevir')
        ])
      ];
    },

    chroma: clip => {
      const c = clip.chroma;
      return [
        ...App.matte.controls(clip, { section, button, hint, segmented, rawSlider, color }),
        section('YEŞİL EKRAN'),
        toggle('Durum', c, 'on', c.on ? 'Açık' : 'Kapalı: açmak için bas'),
        color('Silinecek', c, 'color'),
        'EyeDropper' in window ? button('Ekrandan renk seç', async () => {
          try {
            const { sRGBHex } = await new window.EyeDropper().open();
            Object.assign(c, { color: sRGBHex, on: true });
            done();
          } catch { /* vazgeçildi */ }
        }) : null,
        rawSlider('Güç', c, 'strength', 0, 100, 35),
        rawSlider('Yumuşaklık', c, 'softness', 0, 100, 15),
        rawSlider('Renk taşması', c, 'spill', 0, 100, 60),
        hint('Yeşil veya mavi perde önünde çekilen görüntüyü ana parçanın üstündeki bir parçaya koy.')
      ];
    },

    audio: clip => [
      section('SES'),
      animSlider('Ses düzeyi', clip, 'volume', 100, 0, 200, 1),
      rawSlider('Yavaş açıl', clip, 'fadeIn', 0, 5, 0, sec, 0.1),
      rawSlider('Yavaş kapan', clip, 'fadeOut', 0, 5, 0, sec, 0.1),
      section('SES EFEKTİ'),
      segmented(App.audio.VOICE, clip.audioFx, v => {
        clip.audioFx = v;
        setTimeout(() => { App.player.pause(); App.player.seek(clip.start); App.player.play(); });
      }, 'chips'),
      ...(clip.kind === 'audio' ? App.auto.duckControls(clip, { section, button, hint, segmented }) : []),
      section('AKILLI ARAÇLAR'),
      button('Sessizlikleri kes', App.smart.silence),
      button('Gürültü azalt', App.smart.denoise),
      button('Ses düzeyini eşitle', App.smart.normalize),
      clip.kind === 'video' ? button('Sesi ayır', () => detachAudio(clip)) : null,
      clip.kind === 'audio' ? button('Ritmi işaretle', App.tools.markBeats) : null,
      clip.kind === 'audio' ? button('Ters çevir', App.tools.reverse) : null
    ],

    speed: clip => [
      section('SABİT HIZ'),
      slider(clip.curve ? 'Ortalama' : 'Hız', { get: () => clip.speed, set: v => state.setSpeed(clip, v), min: state.SPEED_MIN, max: state.SPEED_MAX, step: 0.05, reset: 1, format: v => `${v.toFixed(2)}x` }),
      segmented(['0.1', '0.25', '0.5', '1', '1.5', '2', '3', '4', '8'].map(v => [v, `${v}x`]), clip.curve ? '' : clip.speed, v => state.setSpeed(clip, Number(v)), 'chips'),
      section('HIZ EĞRİSİ'),
      segmented(Object.fromEntries(Object.entries(App.speed.PRESETS).map(([k, v]) => [k, v[0]])), clip.curve?.preset || 'none', v => App.speed.setCurve(clip, v), 'chips'),
      ...(clip.curve ? curveEditor(clip) : []),
      hint(`Süre: ${clip.duration.toFixed(2)} sn. Hız değişince sesin tonu da değişir.`),
      section('ARAÇLAR'),
      button('Ters oynat', App.tools.reverse),
      clip.kind === 'video' ? button('Bu kareyi dondur', App.tools.freeze) : null
    ],

    quality: clip => App.enhance.controls(clip, { section, button, hint, segmented }),

    censor: clip => {
      const c = clip.censor;
      return [
        section('TÜR'),
        segmented({ pixel: 'Mozaik', blur: 'Bulanık', color: 'Düz renk' }, c.mode, v => { c.mode = v; }),
        section('ŞEKİL'),
        segmented({ ellipse: 'Yuvarlak', rect: 'Köşeli' }, c.shape, v => { c.shape = v; }),
        c.mode === 'color' ? color('Renk', c, 'color') : rawSlider('Güç', c, 'strength', 5, 100, 60, pct),
        percentSlider('Genişlik', c, 'w', 3, 100, 0.28),
        percentSlider('Yükseklik', c, 'h', 3, 100, 0.2),
        hint('Yerini önizlemede sürükle. Hareket eden bir yüzü veya plakayı kapatmak için Konum sekmesinin altından hareket takibi ekle.')
      ];
    },

    filter: clip => {
      const keys = App.render.filtersIn(filterCategory);
      const names = Object.fromEntries(keys.map(k => [k, App.render.FILTERS[k].name]));
      return [
        ...App.enhance.colorTools(clip, { section, button, hint }),
        section('HAZIR FİLTRELER'),
        field('Tür', h('select', { 'aria-label': 'Filtre türü', onchange: e => { filterCategory = e.target.value; render(); } },
          Object.entries(App.render.CATEGORIES).map(([k, v]) => h('option', { value: k, selected: k === filterCategory }, v)))),
        segmented(names, clip.filters.preset, key => { clip.filters = App.render.filtersFor(key); }, 'chips'),
        clip.filters.preset !== 'orig' && App.render.FILTERS[clip.filters.preset] ? slider('Filtre gücü', {
          get: () => clip.filters.amount ?? 100, set: v => { Object.assign(clip.filters, App.render.filtersFor(clip.filters.preset, v)); }, min: 0, max: 100, reset: 100, format: pct
        }) : null,
        ...colorSliders(clip.filters),
        button('Tüm kliplere uygula', () => {
          let count = 0;
          for (const c of S.project.clips) {
            if (c !== clip && (c.kind === 'video' || c.kind === 'image')) { c.filters = { ...clip.filters }; count++; }
          }
          done();
          toast(count ? `Filtre ${count} klibe daha uygulandı.` : 'Uygulanacak başka klip yok.');
        })
      ];
    },

    anim: clip => {
      const names = { ...App.render.ANIMS };
      const loops = { ...App.render.LOOPS };
      if (clip.kind !== 'text') { delete names.typewriter; delete loops.wave; }
      const a = clip.anim;
      const hasPrev = App.render.previousClip(clip);
      const previewAt = t => { App.player.pause(); App.player.seek(t); App.player.play(); };
      return [
        section('GİRİŞ'),
        segmented(names, a.in, v => { a.in = v; if (v !== 'none') setTimeout(() => previewAt(clip.start)); }, 'chips'),
        a.in !== 'none' ? rawSlider('Süre', a, 'inDur', 0.1, 3, 0.5, sec, 0.1) : null,
        section('ÇIKIŞ'),
        segmented(names, a.out, v => { a.out = v; if (v !== 'none') setTimeout(() => previewAt(Math.max(clip.start, state.endOf(clip) - a.outDur - 0.4))); }, 'chips'),
        a.out !== 'none' ? rawSlider('Süre', a, 'outDur', 0.1, 3, 0.5, sec, 0.1) : null,
        section('DÖNGÜ'),
        segmented(loops, a.loop, v => { a.loop = v; if (v !== 'none') setTimeout(() => previewAt(clip.start)); }, 'chips'),
        hasPrev ? section('ÖNCEKİ KLİPTEN GEÇİŞ') : null,
        hasPrev ? segmented(App.render.TRANSITIONS, clip.transition.type, v => { clip.transition.type = v; if (v !== 'none') setTimeout(() => previewAt(Math.max(0, clip.start - 0.5))); }, 'chips') : null,
        hasPrev && clip.transition.type !== 'none' ? rawSlider('Süre', clip.transition, 'dur', 0.2, 2, 0.6, sec, 0.1) : null
      ];
    },

    text: clip => {
      const t = clip.text;
      const area = h('textarea', { id: 'textContent', rows: 3, value: t.content, 'aria-label': 'Metin içeriği' });
      area.addEventListener('input', () => { interacting = true; t.content = area.value; live(); });
      // Paneli yeniden çizmeden kaydet; yoksa kutudan çıkarken basılan düğme kaybolur
      area.addEventListener('change', () => { interacting = true; state.commit(); interacting = false; });
      return [
        area,
        select('Yazı tipi', Object.fromEntries(FONTS.map(f => [f, f])), t.font, v => { t.font = v; }),
        rawSlider('Boyut', t, 'size', 20, 300, 90),
        color('Renk', t, 'color'),
        field('Biçim', h('div', { class: 'seg' },
          h('button', { class: t.bold ? 'active' : '', onclick: () => { t.bold = !t.bold; done(); } }, h('b', {}, 'K')),
          h('button', { class: t.italic ? 'active' : '', onclick: () => { t.italic = !t.italic; done(); } }, h('i', {}, 'T')))),
        field('Hizalama', segmented({ left: 'Sol', center: 'Orta', right: 'Sağ' }, t.align, v => { t.align = v; })),
        rawSlider('Harf aralığı', t, 'spacing', -5, 40, 0),
        rawSlider('Satır arası', t, 'lineHeight', 0.8, 2, 1.22, v => v.toFixed(2), 0.02),
        section('KONTUR'),
        rawSlider('Kalınlık', t, 'stroke', 0, 30, 0),
        color('Renk', t, 'strokeColor'),
        section('ARKA PLAN'),
        rawSlider('Opaklık', t, 'bg', 0, 100, 0, pct),
        color('Renk', t, 'bgColor'),
        section('GÖLGE VE IŞIMA'),
        rawSlider('Gölge', t, 'shadow', 0, 40, 0),
        rawSlider('Işıma', t, 'glow', 0, 80, 0),
        color('Işıma rengi', t, 'glowColor'),
        section('KARAOKE VE ALT YAZI'),
        toggle('Karaoke', t, 'karaoke', 'Kelimeleri sırayla vurgula'),
        t.karaoke ? color('Vurgu rengi', t, 'karaokeColor') : null,
        toggle('Alt yazı', clip, 'caption', 'Alt yazı listesinde')
      ];
    },

    sticker: clip => {
      const s = clip.sticker;
      if (s.drawing) {
        const pen = { color: s.drawing.strokes[0].color, width: s.drawing.strokes[0].width };
        const spread = () => s.drawing.strokes.forEach(stroke => Object.assign(stroke, pen));
        return [
          field('Renk', h('input', { type: 'color', value: pen.color, 'aria-label': 'Çizim rengi', onchange: e => { pen.color = e.target.value; spread(); done(); } })),
          slider('Kalınlık', { get: () => pen.width, set: v => { pen.width = v; spread(); }, min: 4, max: 60 }),
          field('Belirme', segmented({ none: 'Hemen', typewriter: 'Çizilerek' }, clip.anim.in === 'typewriter' ? 'typewriter' : 'none', v => { clip.anim.in = v; clip.anim.inDur = Math.min(2, clip.duration); }))
        ];
      }
      if (s.shape) {
        return [
          segmented(App.fx.SHAPES, s.shape, v => { s.shape = v; }, 'chips'),
          color('Renk', s, 'color')
        ];
      }
      return [h('div', { class: 'emoji-grid' }, App.fx.EMOJIS.map(emoji => h('button', {
        class: emoji === s.emoji ? 'active' : '', onclick: () => { s.emoji = emoji; done(); }
      }, emoji)))];
    },

    effect: clip => {
      const e = clip.effect;
      const names = { adjust: 'Ayar katmanı', ...Object.fromEntries(Object.entries(App.fx.EFFECTS).map(([k, v]) => [k, v[0]])) };
      return [
        segmented(names, e.type, v => { e.type = v; }, 'chips'),
        e.type === 'adjust' || e.type === 'mirror' || e.type === 'grid' ? null : rawSlider('Şiddet', e, 'intensity', 5, 100, 60, pct),
        ...(e.type === 'adjust' ? colorSliders(clip.filters) : []),
        hint('Efekt, zaman çizelgesinde altında kalan bütün parçalara uygulanır.')
      ];
    }
  };

  const colorSliders = f => [
    section('TEMEL AYARLAR'),
    rawSlider('Parlaklık', f, 'brightness', 0, 200, 100, pct),
    rawSlider('Kontrast', f, 'contrast', 0, 200, 100, pct),
    rawSlider('Doygunluk', f, 'saturate', 0, 200, 100, pct),
    rawSlider('Pozlama', f, 'exposure', -100, 100, 0),
    rawSlider('Sıcaklık', f, 'temperature', -100, 100, 0),
    rawSlider('Ton', f, 'tint', -100, 100, 0),
    rawSlider('Açık alanlar', f, 'highlights', -100, 100, 0),
    rawSlider('Gölgeler', f, 'shadows', -100, 100, 0),
    rawSlider('Aydınlanma', f, 'brilliance', -100, 100, 0),
    rawSlider('Beyazlar', f, 'whites', -100, 100, 0),
    rawSlider('Siyahlar', f, 'blacks', -100, 100, 0),
    rawSlider('Keskinlik', f, 'sharpness', 0, 100, 0),
    rawSlider('Netlik', f, 'clarity', 0, 100, 0),
    rawSlider('Tanecik', f, 'grain', 0, 100, 0, pct),
    rawSlider('Soldurma', f, 'fade', 0, 100, 0),
    rawSlider('Vinyet', f, 'vignette', 0, 100, 0, pct),
    section('DİĞER'),
    rawSlider('Renk tonu', f, 'hue', -180, 180, 0, deg),
    rawSlider('Sepya', f, 'sepia', 0, 100, 0, pct),
    rawSlider('Gri ton', f, 'grayscale', 0, 100, 0, pct),
    rawSlider('Bulanıklık', f, 'blur', 0, 40, 0)
  ];

  const curveEditor = clip => {
    const editor = App.speed.editor(clip, () => { interacting = true; live(); }, done);
    updaters.push(editor.paint);
    return [editor.el, hint('Noktaları sürükle: yukarı hızlandırır, aşağı yavaşlatır. Çift tık nokta ekler veya siler.')];
  };

  const detachAudio = clip => {
    if (clip.volume === 0 && !clip.keyframes.volume) return toast('Bu klibin sesi zaten kapalı veya ayrılmış.');
    const audio = App.util.clone(clip);
    audio.id = App.util.uid('clip');
    audio.link = clip.link ||= App.util.uid('link');
    audio.kind = 'audio';
    audio.keyframes = clip.keyframes.volume ? { volume: App.util.clone(clip.keyframes.volume) } : {};
    audio.trackId = S.project.tracks.filter(t => t.type === 'audio').find(t => state.isFree(t.id, clip.start, clip.duration))?.id
      || state.addTrack('audio').id;
    clip.volume = 0;
    delete clip.keyframes.volume;
    S.project.clips.push(audio);
    done();
    toast('Ses ayrı bir parçaya taşındı.');
  };

  /* Birden çok klip seçiliyken toplu işlemler */
  const multiPanel = clips => {
    const lead = clips[0];
    const visual = clips.filter(c => c.kind === 'video' || c.kind === 'image');
    const sounds = clips.filter(state.isMedia);
    const texts = clips.filter(c => c.kind === 'text');
    const applyAll = (list, fn, message) => {
      list.forEach(fn);
      done();
      toast(message);
    };
    return h('div', { class: 'insp-body' },
      h('div', { class: 'insp-title' }, `${clips.length} klip seçili`),
      button('Kopyala', () => state.copy()),
      button('Çoğalt', () => state.duplicate()),
      button('Sil', () => state.remove()),
      sounds.length ? section('SES') : null,
      sounds.length ? button('Ses düzeylerini eşitle', App.smart.normalize) : null,
      sounds.length ? button('Hepsinin sesini kapat', () => applyAll(sounds, c => { c.volume = 0; delete c.keyframes.volume; }, 'Sesler kapatıldı.')) : null,
      visual.length > 1 ? section('GÖRÜNTÜ') : null,
      visual.length > 1 ? button('İlk seçilenin rengini uygula', () => {
        const source = visual[0].filters;
        applyAll(visual.slice(1), c => { c.filters = { ...source }; }, 'Renk ayarı uygulandı.');
      }) : null,
      texts.length > 1 ? section('METİN') : null,
      texts.length > 1 ? button('İlk seçilenin biçimini uygula', () => {
        const source = texts[0].text;
        applyAll(texts.slice(1), c => { c.text = { ...source, content: c.text.content }; }, 'Metin biçimi uygulandı.');
      }) : null,
      hint(`Birlikte taşımak için seçili kliplerden birini sürükle. Seçime eklemek veya çıkarmak için Ctrl ile tıkla. ${lead ? 'Bırakmak için Esc.' : ''}`));
  };

  const projectPanel = () => {
    const p = S.project;
    const keys = [
      ['Boşluk', 'Oynat / duraklat'], ['S', 'Klibi böl'], ['Q / W', 'Solu / sağı sil'], ['M', 'İşaret ekle / kaldır'], ['Delete', 'Sil'],
      ['Ctrl+Z', 'Geri al'], ['Ctrl+Y', 'Yinele'], ['Ctrl+C / V', 'Kopyala / yapıştır'], ['Ctrl+D', 'Çoğalt'],
      ['Ctrl+tık', 'Çoklu seçim'], ['Shift+sürükle', 'Alan seç'], ['Ctrl+A', 'Tümünü seç'],
      ['← →', '1 kare (Shift: 1 sn)'], ['Ctrl+tekerlek', 'Yakınlaştır']
    ];
    return h('div', { class: 'insp-body' },
      h('div', { class: 'insp-title' }, 'Proje ayarları'),
      section('ARKA PLAN'),
      segmented({ color: 'Düz renk', gradient: 'Geçişli', blur: 'Bulanık' }, p.bgMode, v => { p.bgMode = v; }),
      p.bgMode === 'blur' ? null : color('Renk', p, 'background'),
      p.bgMode === 'gradient' ? color('İkinci renk', p, 'background2') : null,
      section('OTOMATİK'),
      button('Otomatik montaj', App.auto.openMontage),
      App.noModel ? null : button('Otomatik kadraj (kişiyi izle)', App.auto.openReframe),
      section('KLAVYE KISAYOLLARI'),
      h('div', { class: 'keys' }, keys.map(([k, v]) => [h('kbd', {}, k), h('span', {}, v)])));
  };

  function render() {
    if (!root) return;
    interacting = false;
    updaters = [];
    const top = root.scrollTop;
    const clip = state.selected();
    if (!clip) {
      root.replaceChildren(projectPanel());
      return;
    }
    if (state.selectionIds().length > 1) {
      root.replaceChildren(multiPanel(state.selection()));
      return;
    }
    const tabs = tabsFor(clip);
    const current = tabs[tab] ? tab : Object.keys(tabs)[0];
    const title = clip.kind === 'text' ? (clip.caption ? 'Alt yazı' : 'Metin katmanı')
      : clip.kind === 'censor' ? 'Kapatma'
      : clip.kind === 'sticker' ? (clip.sticker.drawing ? 'Çizim' : 'Çıkartma')
        : clip.kind === 'effect' ? App.fx.effectName(clip.effect.type)
          : App.media.get(clip.assetId)?.name || 'Eksik medya';
    root.replaceChildren(
      h('nav', { class: 'insp-tabs' }, Object.entries(tabs).map(([key, label]) => h('button', {
        class: key === current ? 'active' : '', onclick: () => { tab = key; render(); root.scrollTop = 0; }
      }, label))),
      h('div', { class: 'insp-body' }, h('div', { class: 'insp-title' }, title), panels[current](clip)));
    root.scrollTop = top;
  }

  return {
    init, render, refresh,
    show: key => { if (key) tab = key; render(); root.scrollTop = 0; },
    focusText: () => {
      tab = 'text';
      render();
      const area = document.getElementById('textContent');
      area?.focus();
      area?.select();
    }
  };
})();
