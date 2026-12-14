'use strict';

/* Yapay zekâyla arka plan silme (yalnızca insanlar). Model: Robust Video Matting (GPL-3.0),
   bu bilgisayarda çalışır; görüntü hiçbir yere gönderilmez.
   Klip bir kez kare kare işlenir, her karenin saydamlık maskesi sıkıştırılıp saklanır.
   Önizleme ve dışa aktarma bu hazır maskeleri kullanır.
   clip.matte = { id, background: 'none' | 'blur' | 'color', color, blur, edge } */
App.matte = (() => {
  const { clamp, toast, modal, confirmBox, uid } = App.util;
  const state = App.state;
  const LONG = 768;       // modele verilen karenin uzun kenarı
  const INNER = 512;      // modelin iç çalışma boyutu
  const HASH = {
    ort: '7c93a51e9906b246af505bbfbfa4e5806ebe70a081ab0ca0d34e1180293f4f8d',
    model: '6a0d5ce6cc17702613be548559879b4521ed424cfe14ddc48d1acaa44d616f64'
  };

  /* ---------- Motor ---------- */
  const loadData = () => new Promise((resolve, reject) => {
    if (App.matteData) return resolve();
    const script = document.createElement('script');
    script.src = 'model/matte-data.js';
    script.onload = resolve;
    script.onerror = () => reject(new Error('Model dosyası bulunamadı (model/matte-data.js).'));
    document.head.append(script);
  });

  /* Gömülü dosyayı aç ve indirildiği andaki özetle karşılaştır */
  const unpack = async name => {
    const text = atob(App.matteData[name]);
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
      .map(b => b.toString(16).padStart(2, '0')).join('');
    if (digest !== HASH[name]) throw new Error('Model dosyası değişmiş; güvenlik için çalıştırılmadı.');
    return bytes;
  };

  /* Çalışma motoru otomatik alt yazıyla ortaktır; depoda yoksa indirilir */
  const engineStored = async () => {
    const cache = await caches.open('kurgu-stt');
    return !!(await cache.match(App.stt.CODE.engine.url)) && !!(await cache.match(App.stt.CODE.loader.url));
  };

  let loading = null;
  const load = () => loading ||= (async () => {
    await loadData();
    const code = await unpack('ort');
    const ort = await import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    ort.env.wasm.wasmPaths = { mjs: await App.stt.codeUrl(App.stt.CODE.loader), wasm: await App.stt.codeUrl(App.stt.CODE.engine) };
    ort.env.logLevel = 'error';
    const model = await unpack('model');
    App.matteData = null; // metin kopyaları belleği boşuna tutmasın
    // Kareler arasında taşınan bellek ekran kartında kalır; her karede geri okunmaz
    const onGpu = Object.fromEntries(['r1o', 'r2o', 'r3o', 'r4o'].map(name => [name, 'gpu-buffer']));
    const attempt = async (provider, options = provider, extra = {}) => ({
      ort, provider,
      session: await ort.InferenceSession.create(model.slice(), { executionProviders: [options], logSeverityLevel: 3, ...extra })
    });
    if (await navigator.gpu?.requestAdapter()) {
      // NCHW şart: motorun varsayılan NHWC dönüşümü bu modelde hata vermeden yanlış maske üretiyor
      try { return await attempt('webgpu', { name: 'webgpu', preferredLayout: 'NCHW' }, { preferredOutputLocation: onGpu }); }
      catch (err) { console.warn('Ekran kartında açılamadı, işlemci kullanılacak:', err); }
    }
    return attempt('wasm');
  })().catch(err => { loading = null; throw err; });

  /* ---------- 16 bitlik ondalık sayılar ---------- */
  const toHalf = value => {
    if (value === 0) return 0;
    const exponent = Math.floor(Math.log2(value));
    const mantissa = Math.round((value / 2 ** exponent - 1) * 1024);
    return ((exponent + 15) << 10) + mantissa;
  };
  const BYTE_AS_HALF = Uint16Array.from({ length: 256 }, (_, i) => toHalf(i / 255));
  const fromHalf = bits => {
    const sign = bits & 0x8000 ? -1 : 1, exponent = (bits >> 10) & 31, mantissa = bits & 1023;
    return sign * (exponent ? 2 ** (exponent - 15) * (1 + mantissa / 1024) : 2 ** -14 * (mantissa / 1024));
  };
  const halfTensor = (ort, bits, dims) => new ort.Tensor('float16',
    typeof Float16Array === 'function' ? new Float16Array(bits.buffer, bits.byteOffset, bits.length) : bits, dims);

  /* Art arda kareleri işleyen nesne: model önceki karelerden bilgi taşır */
  const createMatter = ({ ort, session }, w, h) => {
    const input = new Uint16Array(w * h * 3);
    const ratio = new ort.Tensor('float32', Float32Array.of(Math.min(1, INNER / Math.max(w, h))), [1]);
    const zero = () => halfTensor(ort, new Uint16Array(1), [1, 1, 1, 1]);
    let memory = [zero(), zero(), zero(), zero()];
    const release = () => memory.forEach(tensor => tensor.dispose());
    const matte = async rgba => {
      for (let i = 0, n = w * h; i < n; i++) {
        input[i] = BYTE_AS_HALF[rgba[i * 4]];
        input[n + i] = BYTE_AS_HALF[rgba[i * 4 + 1]];
        input[2 * n + i] = BYTE_AS_HALF[rgba[i * 4 + 2]];
      }
      const out = await session.run({
        src: halfTensor(ort, input, [1, 3, h, w]),
        r1i: memory[0], r2i: memory[1], r3i: memory[2], r4i: memory[3], downsample_ratio: ratio
      }, ['pha', 'r1o', 'r2o', 'r3o', 'r4o']);
      release();
      memory = [out.r1o, out.r2o, out.r3o, out.r4o];
      const raw = out.pha.data;
      const decode = raw instanceof Uint16Array;
      const alpha = new Uint8Array(w * h);
      for (let i = 0; i < alpha.length; i++) {
        const v = Math.round((decode ? fromHalf(raw[i]) : raw[i]) * 255);
        // Neredeyse tam saydam ve tam dolu değerler yuvarlanır: temiz ve küçük maske
        alpha[i] = v < 6 ? 0 : v > 249 ? 255 : v;
      }
      return alpha;
    };
    return Object.assign(matte, { release });
  };

  /* ---------- Sıkıştırma: [değer, tekrar] çiftleri ---------- */
  const pack = alpha => {
    const out = new Uint8Array(alpha.length * 2);
    let n = 0;
    for (let i = 0; i < alpha.length;) {
      const value = alpha[i];
      let run = 1;
      while (run < 255 && i + run < alpha.length && alpha[i + run] === value) run++;
      out[n++] = value;
      out[n++] = run;
      i += run;
    }
    return out.slice(0, n);
  };

  /* Kenar ayarı: artı değer maskeyi genişletir, eksi daraltır */
  const curve = edge => {
    const e = clamp(edge, -50, 50) / 50;
    const centre = 0.5 - 0.4 * e, spread = 0.5 - 0.35 * Math.abs(e);
    const low = Math.max(0, centre - spread), high = Math.min(1, centre + spread);
    return Uint8ClampedArray.from({ length: 256 }, (_, i) => 255 * clamp((i / 255 - low) / (high - low), 0, 1));
  };

  /* ---------- Saklanan maskeler ---------- */
  const store = new Map();   // id -> veri, yoksa null
  const pending = new Map();
  const key = id => `matte:${id}`;

  const fetchData = id => {
    if (store.has(id)) return Promise.resolve();
    if (!pending.has(id)) {
      pending.set(id, App.media.db.get('kv', key(id))
        .then(data => { store.set(id, data || null); })
        .catch(err => console.warn('Maske okunamadı:', err))
        .finally(() => pending.delete(id)));
    }
    return pending.get(id);
  };
  const missing = project => project.clips.filter(c => c.matte && !store.has(c.matte.id)).map(c => c.matte.id);
  /* Projedeki bütün maskeler bellekte olana kadar bekle */
  const ready = project => Promise.all(missing(project).map(fetchData));

  const views = new Map();   // id -> { canvas, index, edge }
  /* Klibin kaynak zamanındaki maskesi (saydamlık kanalında); yoksa null */
  const maskFor = (clip, source) => {
    const matte = clip.matte;
    const data = matte && store.get(matte.id);
    if (!data) return null;
    const at = matte.at ?? source;
    const index = clamp(Math.floor((at + 0.001 - data.start) * data.fps), 0, data.frames.length - 1);
    let view = views.get(matte.id);
    if (!view) {
      const canvas = document.createElement('canvas');
      canvas.width = data.w;
      canvas.height = data.h;
      view = { canvas, ctx: canvas.getContext('2d'), image: null, index: -1, edge: null };
      views.set(matte.id, view);
    }
    if (view.index !== index || view.edge !== matte.edge) {
      view.image ||= view.ctx.createImageData(data.w, data.h);
      const pixels = view.image.data;
      const lut = curve(matte.edge);
      const frame = data.frames[index];
      for (let i = 0, p = 3; i < frame.length; i += 2) {
        const value = lut[frame[i]];
        for (let n = frame[i + 1]; n > 0; n--, p += 4) pixels[p] = value;
      }
      view.ctx.putImageData(view.image, 0, 0);
      view.index = index;
      view.edge = matte.edge;
    }
    return view.canvas;
  };

  /* Görüntüyü maskeyle ayır; istenirse arkasına bulanık hali veya düz renk koy */
  const compose = (image, width, height, mask, matte) => {
    const k = Math.min(1, 2160 / Math.max(width, height));
    const w = Math.round(width * k), h = Math.round(height * k);
    const person = App.fx.buffer('matte-person', w, h);
    person.ctx.drawImage(image, 0, 0, w, h);
    person.ctx.globalCompositeOperation = 'destination-in';
    person.ctx.drawImage(mask, 0, 0, w, h);
    if (matte.background === 'none') return person.canvas;
    const out = App.fx.buffer('matte-out', w, h);
    if (matte.background === 'color') {
      out.ctx.fillStyle = matte.color;
      out.ctx.fillRect(0, 0, w, h);
    } else {
      const radius = Math.max(w, h) * matte.blur / 2000;
      const edge = radius * 2; // bulanıklık kenarlarda koyu çerçeve bırakmasın
      out.ctx.filter = `blur(${radius.toFixed(1)}px)`;
      out.ctx.drawImage(image, -edge, -edge, w + edge * 2, h + edge * 2);
      out.ctx.filter = 'none';
    }
    out.ctx.drawImage(person.canvas, 0, 0);
    return out.canvas;
  };

  /* Medya silinince ona ait maskeler de silinir */
  const dropAsset = assetId => App.media.db.delete('kv', IDBKeyRange.bound(key(`${assetId}:`), key(`${assetId}:￿`)))
    .catch(err => console.warn('Maske silinemedi:', err));

  /* ---------- İşleme ---------- */
  const covers = clip => {
    const data = clip.matte && store.get(clip.matte.id);
    if (!data) return false;
    if (clip.kind === 'image' || clip.matte.at !== undefined) return true;
    return data.start <= clip.in + 0.05 && data.start + data.frames.length / data.fps >= clip.in + App.speed.span(clip) - 0.1;
  };

  const analyse = async (clip, progress = () => {}, signal = {}) => {
    const asset = App.media.get(clip.assetId);
    if (!asset) throw new Error('Medya bulunamadı.');
    progress(0, 'Model hazırlanıyor…');
    const engine = await load();
    const k = Math.min(1, LONG / Math.max(asset.width, asset.height));
    // Model kenarların 4'ün katı olmasını bekler
    const w = Math.max(64, Math.round(asset.width * k / 4) * 4), h = Math.max(64, Math.round(asset.height * k / 4) * 4);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const matter = createMatter(engine, w, h);
    const pixels = source => { ctx.drawImage(source, 0, 0, w, h); return ctx.getImageData(0, 0, w, h).data; };
    const check = () => { if (signal.cancelled) throw new DOMException('İptal edildi', 'AbortError'); };

    if (asset.kind === 'image') {
      const data = pixels(asset.image);
      let alpha;
      try {
        // Aynı kareyi birkaç kez vermek sonucu oturtur
        for (let i = 0; i < 4; i++) { check(); alpha = await matter(data); progress((i + 1) / 4, 'Fotoğraf işleniyor…'); }
      } finally { matter.release(); }
      return { w, h, start: 0, fps: 1, frames: [pack(alpha)], provider: engine.provider };
    }

    const video = await App.exporter.loadVideo(asset.url);
    try {
      const fps = await App.motion.frameRate(video);
      const start = Math.floor(clip.in * fps + 1e-3) / fps;
      const end = Math.min(asset.duration, clip.in + App.speed.span(clip));
      const count = Math.max(1, Math.ceil((end - start) * fps - 1e-3));
      const frames = [];
      const began = performance.now();
      for (let i = 0; i < count; i++) {
        check();
        await App.exporter.seekTo(video, Math.min(asset.duration - 0.001, start + (i + 0.5) / fps));
        frames.push(pack(await matter(pixels(video))));
        if (i % 3 === 0) {
          const left = (performance.now() - began) / (i + 1) * (count - i) / 1000;
          progress(i / count, `Kare ${i + 1} / ${count}${i > 10 ? ` · yaklaşık ${Math.ceil(left)} sn kaldı` : ''}`);
        }
      }
      return { w, h, start, fps, frames, provider: engine.provider };
    } finally {
      matter.release();
      App.exporter.dropVideo(video);
    }
  };

  /* Motor depoda yoksa indirmeden önce sor */
  const ensureEngine = async () => (await engineStored()) || confirmBox('Motor dosyası indirilsin mi?',
    'İnsan tanıma motoru bu bilgisayarda yok. cdn.jsdelivr.net adresinden yaklaşık 27 MB indirilecek.', 'İndir');
  /* Verilen boyuttaki art arda kareler için maske üretici */
  const matterFor = async (w, h_) => createMatter(await load(), w, h_);

  const remove = async clipId => {
    const clip = state.getClip(clipId);
    if (!clip || !App.media.get(clip.assetId)) return;
    App.player.pause();
    if (!(await ensureEngine())) return;
    const m = modal();
    try {
      const data = await App.exporter.withProgress(m, 'Arka plan siliniyor',
        (progress, signal) => analyse(state.getClip(clipId), progress, signal));
      const current = state.getClip(clipId);
      if (!current || current.assetId !== clip.assetId) return;
      const id = `${current.assetId}:${uid('m')}`;
      store.set(id, data);
      await App.media.db.put('kv', data, key(id))
        .catch(() => toast('Maske kalıcı olarak kaydedilemedi (depolama dolu olabilir).', true));
      current.matte = { background: 'none', color: '#1b2a6b', blur: 30, edge: 0, ...current.matte, id };
      delete current.matte.at;
      state.commit();
      toast(data.provider === 'webgpu' ? 'Arka plan silindi. Geri almak için Ctrl+Z.'
        : 'Arka plan silindi (ekran kartı kullanılamadığı için işlemciyle).');
    } catch (err) {
      if (err.name !== 'AbortError') { console.error(err); toast(`Arka plan silinemedi: ${err.message || err}`, true); }
    } finally {
      m.close();
    }
  };

  /* Sağ paneldeki arka plan bölümü */
  const controls = (clip, { section, button, hint, segmented, rawSlider, color }) => {
    if (App.noModel) return []; // telefon ve web paketlerinde model yok
    const matte = clip.matte;
    const out = [section('YAPAY ZEKÂYLA ARKA PLAN SİLME')];
    if (!matte) {
      out.push(button('Arka planı sil', () => remove(clip.id), 'btn primary block'),
        hint('Yalnızca insanları ayırır. Klip kare kare işlenir; uzun videolarda birkaç dakika sürebilir.'));
      return out;
    }
    if (store.has(matte.id) && !covers(clip)) {
      out.push(button(store.get(matte.id) ? 'Yeni bölümü de işle' : 'Maske bulunamadı: yeniden işle', () => remove(clip.id), 'btn primary block'));
    }
    out.push(
      segmented({ none: 'Şeffaf', blur: 'Bulanık', color: 'Renk' }, matte.background, v => { matte.background = v; }),
      matte.background === 'blur' ? rawSlider('Bulanıklık', matte, 'blur', 5, 100, 30) : null,
      matte.background === 'color' ? color('Arka renk', matte, 'color') : null,
      rawSlider('Kenar', matte, 'edge', -50, 50, 0),
      button('Arka planı geri getir', () => { clip.matte = null; state.commit(); App.player.requestRender(); }),
      matte.background === 'none' ? hint('Silinen yerde alttaki parça, yoksa proje arka planı görünür.') : null);
    return out;
  };

  /* Açılan projenin maskeleri arka planda yüklenir */
  App.on('change', () => {
    if (!missing(state.S.project).length) return;
    ready(state.S.project).then(() => { App.player.requestRender(); App.inspector.render(); });
  });

  return { ensureEngine, matterFor, controls, remove, analyse, load, maskFor, compose, ready, covers, dropAsset, pack, curve, store };
})();
