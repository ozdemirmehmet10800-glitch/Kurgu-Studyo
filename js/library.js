'use strict';

/* Sol panel: medya, ses, metin, alt yazı, çıkartma, efekt, filtre ve geçiş */
App.library = (() => {
  const { h, icon, toast, confirmBox, fmtTime, fileName } = App.util;
  const state = App.state;
  const S = state.S;
  let body, tabs;
  let active = 'media';

  const TABS = {
    media: 'Medya', audio: 'Ses', text: 'Metin', caption: 'Alt yazı',
    sticker: 'Çıkartma', effect: 'Efekt', filter: 'Filtre', transition: 'Geçiş'
  };

  const TEXT_PRESETS = [
    { name: 'Düz', style: { shadow: 8 }, css: 'font-weight:700' },
    { name: 'Başlık', style: { content: 'BAŞLIK', font: 'Arial Black', size: 130, stroke: 7 }, css: 'font-family:Arial Black;-webkit-text-stroke:1px #000' },
    { name: 'Alt şerit', style: { content: 'İsim Soyisim', size: 56, bg: 60, y: 0.36 }, css: 'background:#000a;border-radius:4px;font-size:13px;padding:2px 8px' },
    { name: 'Neon', style: { content: 'NEON', size: 120, glow: 40, glowColor: '#00e5ff' }, css: 'font-weight:800;text-shadow:0 0 8px #00e5ff,0 0 16px #00e5ff' },
    { name: 'Vurgu', style: { content: 'Vurgu', size: 90, color: '#111111', bg: 100, bgColor: '#ffd60a' }, css: 'background:#ffd60a;color:#111;font-weight:800;border-radius:4px;padding:0 8px' },
    { name: 'Sinema', style: { content: 'Bir hikâye', font: 'Georgia', size: 84, bold: false, italic: true, color: '#f4e4c1', shadow: 14 }, css: 'font-family:Georgia;font-style:italic;color:#f4e4c1' },
    { name: 'Daktilo', style: { content: 'Yazılıyor...', font: 'Courier New', size: 70, shadow: 6 }, anim: { in: 'typewriter', inDur: 1.5 }, css: 'font-family:Courier New;font-weight:700;font-size:14px' },
    { name: 'Patlama', style: { content: 'VAY!', font: 'Impact', size: 160, color: '#ff3d6e', stroke: 9, strokeColor: '#ffffff' }, anim: { in: 'pop', inDur: 0.5 }, css: 'font-family:Impact;color:#ff3d6e;-webkit-text-stroke:1px #fff;font-size:24px' },
    { name: 'Karaoke', style: { content: 'Kelimeler sırayla parlar', size: 72, stroke: 6, karaoke: true, y: 0.3 }, css: 'font-weight:800;font-size:13px;color:#ffd60a' },
    { name: 'Dalga', style: { content: 'Dalgalanan', size: 110, color: '#7df9ff', stroke: 6, strokeColor: '#102a56' }, anim: { loop: 'wave' }, css: 'font-weight:800;color:#7df9ff;font-style:italic' },
    { name: 'El yazısı', style: { content: 'Merhaba', font: 'Segoe Script', size: 110, shadow: 10 }, anim: { in: 'fade', inDur: 0.8 }, css: 'font-family:Segoe Script' },
    { name: 'Aralıklı', style: { content: 'S İ N E M A', font: 'Bahnschrift', size: 80, spacing: 16, bold: false }, anim: { in: 'zoomOut', inDur: 0.8 }, css: 'font-family:Bahnschrift;letter-spacing:4px;font-size:12px' }
  ];

  const pickFiles = () => document.getElementById('fileInput').click();

  /* Cihazdan dosya seçtir */
  const choose = (accept, onFiles) => {
    const input = h('input', { type: 'file', multiple: true, accept, hidden: true, class: 'chooser' });
    input.addEventListener('change', async () => {
      const files = [...input.files];
      input.remove();
      await onFiles(files);
    });
    input.addEventListener('cancel', () => input.remove());
    document.body.querySelectorAll('input.chooser').forEach(old => old.remove());
    document.body.append(input);
    input.click();
  };

  /* Seçilen video ve fotoğrafları doğrudan zaman çizelgesine ekler */
  const pickMedia = () => choose('video/*,image/*,.mkv,.mov', async files => {
    for (const asset of await App.media.importFiles(files)) state.addFromAsset(asset.id);
  });

  /* Cihazdaki ses dosyaları (veya videoların sesi) ses parçasına eklenir */
  const addSounds = async files => {
    const anchor = state.selected();
    // Görüntü klibi seçiliyse ses onunla birlikte başlar
    let at = anchor && (anchor.kind === 'video' || anchor.kind === 'image') ? anchor.start : S.time;
    for (const file of files) {
      let source = file;
      if (file.type.startsWith('video/') || /\.(mp4|m4v|mov|mkv|webm)$/i.test(file.name)) {
        toast(`${file.name}: sesi alınıyor…`);
        try {
          const buffer = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await file.arrayBuffer());
          source = App.audio.wavFile(buffer, `${fileName(file.name.replace(/\.\w+$/, ''))} (ses).wav`);
        } catch (err) {
          console.warn(err);
          toast(`${file.name} içindeki ses alınamadı.`, true);
          continue;
        }
      }
      const [asset] = await App.media.importFiles([source]);
      if (!asset) continue;
      if (asset.kind !== 'audio') {
        App.media.remove(asset.id);
        toast(`${file.name} bir ses dosyası değil.`, true);
        continue;
      }
      const clip = state.addFromAsset(asset.id, { time: at });
      if (clip) at = state.endOf(clip);
    }
  };
  const pickSounds = () => choose('audio/*,video/*,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac,.mkv,.mov', addSounds);

  /* Listedeki sesi dinleme */
  let sample = null;
  const stopSample = () => {
    if (!sample) return;
    sample.audio.pause();
    sample = null;
    if (active === 'audio') render();
  };
  const listen = asset => {
    const same = sample?.id === asset.id;
    stopSample();
    if (same) return;
    App.player.pause();
    sample = { id: asset.id, audio: new Audio(asset.url) };
    sample.audio.addEventListener('ended', stopSample);
    sample.audio.play().catch(() => toast('Ses çalınamadı.', true));
    render();
  };
  const soundRow = asset => h('div', { class: 'sound-row' },
    h('button', { class: 'play', title: 'Dinle', onclick: () => listen(asset), html: icon(sample?.id === asset.id ? 'pause' : 'play') }),
    h('div', { class: 'info' }, h('b', {}, asset.name), h('span', { class: 'muted' }, fmtTime(asset.duration).slice(0, 5))),
    h('button', { class: 'btn', title: 'Zaman çizelgesine ekle', onclick: () => { stopSample(); state.addFromAsset(asset.id, { time: S.time }); } }, '+'));

  const mediaCard = asset => {
    const thumb = h('div', { class: 'thumb' });
    if (asset.thumbs[0]) {
      const source = asset.thumbs[0];
      const copy = h('canvas', { width: source.width, height: source.height });
      copy.getContext('2d').drawImage(source, 0, 0);
      thumb.append(copy);
    } else {
      thumb.append(h('span', { html: icon(asset.kind === 'audio' ? 'audio' : 'video') }));
    }
    if (asset.kind !== 'image') thumb.append(h('span', { class: 'badge' }, fmtTime(asset.duration).slice(0, 5)));

    return h('div', {
      class: 'card', draggable: true, title: `${asset.name}\nÇift tıkla veya zaman çizelgesine sürükle`,
      ondragstart: e => e.dataTransfer.setData('application/x-asset', asset.id),
      ondblclick: () => { if (!App.mobile.active()) state.addFromAsset(asset.id); },
      // Dokunmatik görünümde karta bir kez dokunmak ekler
      onclick: e => { if (App.mobile.active() && !e.target.closest('button')) state.addFromAsset(asset.id); }
    },
      thumb,
      h('div', { class: 'name' }, asset.name),
      h('button', { class: 'mini add', title: 'Zaman çizelgesine ekle', onclick: () => state.addFromAsset(asset.id), ondblclick: e => e.stopPropagation() }, '+'),
      h('button', {
        class: 'mini del', title: 'Medyayı projeden sil',
        onclick: async () => {
          const used = S.project.clips.some(c => c.assetId === asset.id);
          if (used && !await confirmBox('Medya silinsin mi?', `"${asset.name}" zaman çizelgesinde kullanılıyor. Silersen o klipler de kaldırılır ve geri alınamaz.`, 'Sil')) return;
          state.removeAsset(asset.id);
        }
      }, '×'));
  };

  /* Tıklanınca bir şey ekleyen küçük kart */
  const tile = (name, content, onclick, selected) => h('div', { class: 'card' + (selected ? ' active' : ''), onclick, title: name },
    h('div', { class: 'thumb' }, content), h('div', { class: 'name' }, name));

  /* Filtre ve geçişlerin uygulanacağı klip: seçili olan, yoksa çizginin altındaki ana klip */
  const targetClip = () => App.tools.target(['video', 'image']);

  let category = 'featured';
  const applyFilter = (clip, key) => { clip.filters = App.render.filtersFor(key); };

  /* Seçili filtrenin gücü */
  const strength = clip => {
    if (!clip || !App.render.FILTERS[clip.filters.preset] || clip.filters.preset === 'orig') return null;
    const input = h('input', { type: 'range', min: 0, max: 100, value: clip.filters.amount ?? 100, 'aria-label': 'Filtre gücü' });
    const out = h('output', {}, `${input.value}%`);
    const id = clip.id;
    input.addEventListener('input', () => {
      const current = state.getClip(id);
      if (!current) return;
      current.filters = App.render.filtersFor(current.filters.preset, Number(input.value));
      out.textContent = `${input.value}%`;
      App.player.requestRender();
    });
    input.addEventListener('change', () => state.commit());
    return h('div', { class: 'row', style: 'margin-bottom:10px' }, h('label', {}, 'Filtre gücü'), input, out);
  };

  const addMusic = async key => {
    toast('Müzik hazırlanıyor…');
    const existing = App.media.list().find(a => a.name === `${App.audio.MUSIC[key][0]} müzik.wav`);
    const asset = existing || (await App.media.importFiles([await App.audio.musicFile(key)]))[0];
    if (asset) state.addFromAsset(asset.id, { time: S.time });
  };

  /* ---------- Seslendirme ---------- */
  let recordStart = 0;
  const toggleRecording = async () => {
    if (App.audio.isRecording()) {
      App.player.pause();
      const file = await App.audio.stopRecording();
      render();
      const [asset] = await App.media.importFiles([file]);
      if (asset) state.addFromAsset(asset.id, { time: recordStart });
      return;
    }
    if (App.noMic) return toast('Bu sürümde mikrofon kullanılamıyor.', true);
    try {
      App.player.pause();
      recordStart = S.time;
      await App.audio.startRecording();
      render();
      if (state.duration() > recordStart) App.player.play();
    } catch (err) {
      console.warn(err);
      toast('Mikrofon açılamadı. Mikrofon iznini kontrol et.', true);
    }
  };

  const addSound = async key => {
    const existing = App.media.list().find(a => a.name === `${App.audio.SFX[key][0]}.wav`);
    const asset = existing || (await App.media.importFiles([await App.audio.sfxFile(key)]))[0];
    if (asset) state.addFromAsset(asset.id, { time: S.time });
  };

  /* ---------- Alt yazı ---------- */
  const captionRow = clip => {
    const area = h('textarea', { rows: 2, value: clip.text.content, 'aria-label': 'Alt yazı metni' });
    area.addEventListener('input', () => {
      const current = state.getClip(clip.id);
      if (!current) return;
      current.text.content = area.value;
      App.player.requestRender();
    });
    area.addEventListener('change', () => state.commit());
    area.addEventListener('focus', () => {
      state.select(clip.id);
      if (S.time < clip.start || S.time >= state.endOf(clip)) App.player.seek(clip.start + 0.01);
    });
    return h('div', { class: 'caption-row', 'data-caption': clip.id },
      h('div', { class: 'caption-head' },
        h('button', { onclick: () => { state.select(clip.id); App.player.seek(clip.start + 0.01); } },
          `${fmtTime(clip.start).slice(0, 5)} → ${fmtTime(state.endOf(clip)).slice(0, 5)}`),
        h('button', { title: 'Sil', onclick: () => state.remove(clip.id), html: icon('trash') })),
      area);
  };

  const views = {
    media: () => {
      const list = App.media.list();
      return [
        h('button', { class: 'dropzone', onclick: pickFiles },
          h('span', { html: icon('upload') }),
          h('b', {}, 'İçe aktar'),
          h('span', { class: 'muted' }, App.mobile.active() ? 'Video, fotoğraf veya ses seç' : 'Video, fotoğraf veya ses dosyalarını sürükle')),
        h('button', { class: 'btn block', style: 'margin-top:8px', onclick: App.auto.openMontage }, '🎬 Otomatik montaj'),
        h('div', { class: 'seg', style: 'margin-top:8px' },
          h('button', { onclick: App.create.openTemplates }, '🧩 Şablonlar'),
          h('button', { onclick: App.create.openCover }, '🖼️ Kapak yap')),
        h('div', { class: 'seg', style: 'margin-top:8px' },
          h('button', { onclick: App.capture.screen }, '🖥️ Ekran kaydı'),
          h('button', { onclick: App.capture.camera }, '📷 Kamera kaydı')),
        h('div', { class: 'grid' }, list.map(mediaCard)),
        list.length ? h('p', { class: 'hint' }, App.mobile.active() ? 'Eklemek için karta dokun.' : 'Eklemek için + düğmesine bas ya da zaman çizelgesine sürükle.') : null
      ];
    },
    audio: () => {
      const recording = App.audio.isRecording();
      const sounds = App.media.list().filter(a => a.kind === 'audio');
      return [
        h('button', { class: 'btn primary block', onclick: pickSounds }, '📁 Cihazdan ses ekle'),
        h('p', { class: 'hint' }, 'Müzik veya ses dosyası seç. Video seçersen yalnızca sesi alınır.'),
        sounds.length ? h('div', { class: 'section' }, 'SESLERİM') : null,
        sounds.length ? h('div', { class: 'sound-list' }, sounds.map(soundRow)) : null,
        h('div', { class: 'section' }, 'HAZIR MÜZİKLER'),
        h('div', { class: 'grid' }, Object.entries(App.audio.MUSIC).map(([key, [name, emoji]]) =>
          tile(name, h('span', { class: 'emoji' }, emoji), () => addMusic(key)))),
        h('p', { class: 'hint' }, 'Uygulamanın kendi ürettiği, telifsiz basit fon müzikleri.'),
        h('div', { class: 'section' }, 'SESLENDİRME'),
        h('button', { class: 'btn block ' + (recording ? 'danger recording' : ''), onclick: toggleRecording },
          recording ? '■ Kaydı bitir' : '● Seslendirme kaydet'),
        h('p', { class: 'hint' }, 'Kayıt oynatma çizgisinden başlar. Yankı olmaması için kulaklık kullan.'),
        h('div', { class: 'section' }, 'SES EFEKTLERİ'),
        h('div', { class: 'grid' }, Object.entries(App.audio.SFX).map(([key, [name, emoji]]) =>
          tile(name, h('span', { class: 'emoji' }, emoji), () => addSound(key)))),
        h('div', { class: 'section' }, 'RİTİM'),
        h('div', { class: 'seg' },
          h('button', { onclick: App.tools.markBeats }, 'Ritmi işaretle'),
          h('button', { onclick: () => state.clearMarkers() }, 'İşaretleri temizle')),
        h('p', { class: 'hint' }, 'Müzik klibini seçip "Ritmi işaretle"ye bas.')
      ];
    },
    text: () => [
      h('button', { class: 'btn primary block', onclick: () => state.addText({ shadow: 8 }) }, '+ Metin ekle'),
      h('div', { class: 'grid' }, TEXT_PRESETS.map(p => tile(p.name, h('span', { class: 'text-sample', style: p.css }, p.name), () => {
        const clip = state.addText(p.style);
        if (p.anim) {
          Object.assign(clip.anim, p.anim);
          state.commit();
        }
        App.player.requestRender();
      }))),
      h('p', { class: 'hint' }, 'Metin, oynatma çizgisinin olduğu yere eklenir.')
    ],
    caption: () => {
      const list = App.subtitles.list();
      const selected = state.selected();
      const file = h('input', { type: 'file', accept: '.srt,.vtt', hidden: true, onchange: async e => { if (e.target.files[0]) await App.subtitles.importFile(e.target.files[0]); } });
      return [
        h('button', { class: 'btn primary block', onclick: App.stt.open }, '✨ Otomatik alt yazı'),
        h('button', { class: 'btn block', style: 'margin-top:8px', onclick: App.subtitles.add }, '+ Elle alt yazı ekle'),
        h('div', { class: 'seg', style: 'margin-top:8px' },
          h('button', { onclick: () => file.click() }, 'SRT içe aktar'),
          h('button', { onclick: App.subtitles.download }, 'SRT indir')),
        file,
        selected?.caption && list.length > 1 ? h('button', { class: 'btn block', style: 'margin-top:8px', onclick: () => App.subtitles.styleAll(selected) }, 'Seçili biçimi tümüne uygula') : null,
        h('div', { class: 'caption-list' }, list.map(captionRow)),
        h('p', { class: 'hint' }, 'Otomatik alt yazı hata yapabilir; satırları buradan düzeltebilirsin.')
      ];
    },
    sticker: () => [
      h('div', { class: 'seg' },
        h('button', { onclick: App.create.draw }, '✏️ Çizim yap'),
        h('button', { onclick: App.create.ownSticker }, '🖼️ Kendi çıkartmam')),
      h('div', { class: 'section', style: 'margin-top:14px' }, 'KAPATMA (MOZAİK / BULANIK)'),
      h('div', { class: 'grid' },
        tile('Mozaik', h('span', { class: 'emoji' }, '🟪'), () => App.create.censor({ mode: 'pixel' })),
        tile('Bulanık', h('span', { class: 'emoji' }, '🌫️'), () => App.create.censor({ mode: 'blur' })),
        tile('Siyah bant', h('span', { class: 'emoji' }, '⬛'), () => App.create.censor({ mode: 'color', shape: 'rect', color: '#000000', h: 0.08, w: 0.45 }))),
      h('div', { class: 'section', style: 'margin-top:14px' }, 'ŞEKİLLER'),
      h('div', { class: 'grid' }, Object.entries(App.fx.SHAPES).map(([shape, name]) => {
        const preview = h('canvas', { width: 96, height: 72 });
        const ctx = preview.getContext('2d');
        ctx.translate(48, 36);
        App.fx.drawShape(ctx, shape, 22, '#ffd60a');
        return tile(name, preview, () => state.addSticker({ shape, color: '#ffd60a' }));
      })),
      h('div', { class: 'section', style: 'margin-top:14px' }, 'EMOJİ'),
      h('div', { class: 'emoji-grid' }, App.fx.EMOJIS.map(emoji =>
        h('button', { title: 'Ekle', onclick: () => state.addSticker({ emoji }) }, emoji)))
    ],
    effect: () => [
      h('div', { class: 'grid', style: 'margin-top:0' },
        tile('Ayar katmanı', h('span', { class: 'emoji' }, '🎚️'), () => state.addEffect('adjust')),
        Object.entries(App.fx.EFFECTS).map(([key, [name, emoji]]) =>
          tile(name, h('span', { class: 'emoji' }, emoji), () => state.addEffect(key)))),
      h('p', { class: 'hint' }, 'Efekt, oynatma çizgisine ayrı bir klip olarak eklenir ve altındaki her şeye uygulanır. Süresini kenarlarından ayarla.')
    ],
    filter: () => {
      const clip = targetClip();
      const asset = clip && App.media.get(clip.assetId);
      const sample = asset?.thumbs[0] || App.media.list().find(a => a.thumbs.length)?.thumbs[0];
      return [
        h('div', { class: 'cats' }, Object.entries(App.render.CATEGORIES).map(([key, label]) =>
          h('button', { class: key === category ? 'active' : '', onclick: () => { category = key; body.scrollTop = 0; render(); } }, label))),
        strength(clip),
        h('div', { class: 'grid', style: 'margin-top:0' }, App.render.filtersIn(category).map(key => {
          const f = App.render.FILTERS[key];
          const filters = Object.assign(state.defaultFilters(), f.v);
          const source = h('canvas', { width: 96, height: 72 });
          const sourceCtx = source.getContext('2d');
          if (sample) {
            const k = Math.max(96 / sample.width, 72 / sample.height);
            sourceCtx.drawImage(sample, (96 - sample.width * k) / 2, (72 - sample.height * k) / 2, sample.width * k, sample.height * k);
          } else {
            const g = sourceCtx.createLinearGradient(0, 0, 96, 72);
            g.addColorStop(0, '#ff8a4c'); g.addColorStop(0.5, '#b84fd6'); g.addColorStop(1, '#2cb5c9');
            sourceCtx.fillStyle = g;
            sourceCtx.fillRect(0, 0, 96, 72);
          }
          const preview = h('canvas', { width: 96, height: 72 });
          const ctx = preview.getContext('2d');
          ctx.filter = App.render.filterString(filters, 0, 1);
          ctx.drawImage(App.fx.needsProcessing(filters) ? App.fx.process(source, 96, 72, filters) : source, 0, 0, 96, 72);
          return tile(f.name, preview, () => {
            const target = targetClip();
            if (!target) return toast('Önce bir video veya fotoğraf klibi seç.');
            applyFilter(target, key);
            state.select(target.id);
            state.commit();
            App.emit('select');
          }, clip?.filters.preset === key);
        })),
        h('p', { class: 'hint' }, 'Filtre seçili klibe uygulanır. İnce ayar için sağdaki Renk sekmesini kullan.')
      ];
    },
    transition: () => {
      const clip = targetClip();
      return [
        h('div', { class: 'grid', style: 'margin-top:0' }, Object.entries(App.render.TRANSITIONS).map(([key, name]) =>
          tile(name, h('span', { html: icon('transition') }), () => {
            const target = targetClip();
            if (!target) return toast('Önce bir klip seç.');
            if (key !== 'none' && !App.render.previousClip(target)) {
              return toast('Geçiş, hemen öncesinde klip olan ikinci klibe eklenir. İki klibi yan yana koyup ikincisini seç.');
            }
            target.transition.type = key;
            state.select(target.id);
            state.commit();
            App.emit('select');
            if (key !== 'none') { App.player.pause(); App.player.seek(Math.max(0, target.start - 0.5)); App.player.play(); }
          }, clip?.transition.type === key))),
        h('p', { class: 'hint' }, 'Geçiş, seçili klip ile ondan önceki klip arasına uygulanır.')
      ];
    }
  };

  const render = () => {
    const top = body.scrollTop;
    tabs.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.tab === active));
    body.replaceChildren(...views[active]().flat().filter(Boolean));
    body.scrollTop = top;
  };

  const editing = () => body.contains(document.activeElement) && document.activeElement.tagName === 'TEXTAREA';

  /* tab verilmezse açık sekme yeniden çizilir */
  function show(tab = active) {
    if (tab !== 'audio') stopSample();
    active = tab;
    body.scrollTop = 0;
    render();
  }

  const init = () => {
    body = document.getElementById('libBody');
    tabs = document.getElementById('libTabs');
    for (const [key, label] of Object.entries(TABS)) {
      tabs.append(h('button', { 'data-tab': key, onclick: () => show(key) },
        h('span', { html: icon(key) }), label));
    }
    App.on('assets', () => { if (['media', 'filter', 'audio'].includes(active)) render(); });
    App.on('playstate', () => { if (S.playing) stopSample(); });
    const refresh = () => { if (['filter', 'transition', 'caption'].includes(active) && !editing()) render(); };
    App.on('select', refresh);
    App.on('change', refresh);
    render();
  };

  return { init, pickFiles, pickMedia, pickSounds, addSounds, stopSample, show };
})();
