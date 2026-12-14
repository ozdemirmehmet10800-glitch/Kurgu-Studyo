'use strict';

/* Otomatik alt yazı: Whisper modeli bu bilgisayarda, ekran kartında çalışır.
   Kütüphane ve model yalnızca ilk kullanımda indirilir ve uygulamanın deposunda saklanır.
   Ses hiçbir yere gönderilmez. */
App.stt = (() => {
  const { h, modal, toast, confirmBox } = App.util;
  const state = App.state;
  const S = state.S;

  const MODEL = 'onnx-community/whisper-large-v3-turbo_timestamped';
  const REVISION = 'b3f77bf9a8c4d5ea3415827033d1ffea7955fd9a';
  // Kütüphane kodlayıcının hassasiyetini bir yerde "model", başka bir yerde "encoder_model"
  // anahtarıyla arıyor; ikisi de verilmezse 2,5 GB'lık tam hassasiyetli dosyayı istiyor
  const DTYPE = { model: 'q4', encoder_model: 'q4', decoder_model_merged: 'q4' };
  const TOTAL_BYTES = 791e6;
  const CACHE = 'kurgu-stt';
  const MODEL_CACHE = 'transformers-cache';
  const INSTALLED = 'kurgu-stt-kurulu';

  /* Çalıştırılan kod sabit sürümden alınır ve özeti doğrulanır */
  const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.0-dev.20260914-8d85527a0/dist/';
  const CODE = {
    library: {
      url: 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js',
      sha256: 'i1oxcfiHa6srGCCn1l64dijj0wu16oW53TmOdus03ss=', type: 'text/javascript'
    },
    loader: { url: `${ORT}ort-wasm-simd-threaded.asyncify.mjs`, sha256: 'CWa2EFzZNnREmKpg33oiy9R68zdNvGSpq1YcCKceNhE=', type: 'text/javascript' },
    engine: { url: `${ORT}ort-wasm-simd-threaded.asyncify.wasm`, sha256: 'SYcfWkQJUZeX4SdECGim0ZIzOdkYWQfzAaWyodkK8II=', type: 'application/wasm' }
  };
  /* Modelin kullanılan dosyaları: beklenen boyut ve (ağırlıklar için) özet */
  const FILES = {
    'config.json': { size: 1330 },
    'generation_config.json': { size: 3797 },
    'preprocessor_config.json': { size: 340 },
    'tokenizer.json': { size: 2480645 },
    'tokenizer_config.json': { size: 282843 },
    'onnx/encoder_model_q4.onnx': { size: 425003939, sha256: '41ad35ee01012d68837d142d74de34d3bb32dc040a61817de470011219b1b1eb' },
    'onnx/decoder_model_merged_q4.onnx': { size: 334207912, sha256: '6bf129462f6bc8722726291e3fdbd8bc07000f66336b4ef1387d5d8d636f4186' }
  };
  /* Elle seçilen dosyalardan kurulan modelin deposu */
  const FILE_CACHE = 'kurgu-stt-model';
  const stored = file => `https://kurgu.local/model/${file}`;

  const LANGUAGES = {
    turkish: 'Türkçe', english: 'İngilizce', german: 'Almanca', french: 'Fransızca',
    spanish: 'İspanyolca', italian: 'İtalyanca', russian: 'Rusça', arabic: 'Arapça'
  };

  const installed = () => {
    try { return localStorage.getItem(INSTALLED) === REVISION; }
    catch { return false; }
  };

  const digest = async buffer => new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
  const base64 = bytes => btoa(String.fromCharCode(...bytes));
  const hex = bytes => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');

  /* Kod dosyasını depodan ya da ağdan al, özetini doğrula, bellek adresi döndür */
  const codeUrl = async ({ url, sha256, type }) => {
    const cache = await caches.open(CACHE);
    let response = await cache.match(url);
    const fresh = !response;
    if (fresh) {
      response = await fetch(url);
      if (!response.ok) throw new Error(`İndirilemedi (${response.status}): ${url}`);
    }
    const buffer = await response.arrayBuffer();
    if (base64(await digest(buffer)) !== sha256) {
      await cache.delete(url);
      throw new Error('İndirilen dosyanın özeti beklenenle uyuşmuyor; güvenlik için çalıştırılmadı.');
    }
    if (fresh) await cache.put(url, new Response(buffer, { headers: { 'Content-Type': type } }));
    return URL.createObjectURL(new Blob([buffer], { type }));
  };

  const verifyWeights = async () => {
    const cache = await caches.open(MODEL_CACHE);
    const keys = await cache.keys();
    for (const [file, { sha256: expected }] of Object.entries(FILES)) {
      if (!expected) continue;
      const key = keys.find(k => k.url.includes(REVISION) && k.url.endsWith(file));
      if (!key) throw new Error(`Model dosyası kaydedilemedi: ${file}. Diskte yer olduğundan emin ol.`);
      const buffer = await (await cache.match(key)).arrayBuffer();
      if (hex(await digest(buffer)) !== expected) {
        await cache.delete(key);
        throw new Error(`Model dosyası bozuk indirildi: ${file}. Tekrar dene.`);
      }
    }
  };

  /* Kurulu modeli kütüphaneye sürüm adından bağımsız gösterir. Kütüphane bazı dosyaları
     "main" sürümüyle aradığı için kendi deposunda internetsizken bulamıyor. */
  const modelCache = {
    match: async key => {
      const url = String(key?.url ?? key).split('?')[0];
      const file = Object.keys(FILES).find(f => url.endsWith(`/${f}`));
      if (!file) return undefined;
      const chosen = await (await caches.open(FILE_CACHE)).match(stored(file)); // elle yüklenen
      if (chosen) return chosen;
      const downloaded = await caches.open(MODEL_CACHE);
      const entry = (await downloaded.keys()).find(k => k.url.includes(REVISION) && k.url.endsWith(`/${file}`));
      return entry && downloaded.match(entry);
    },
    put: async () => {}
  };

  /* İndirilmiş dosyaları boyut ve özet denetiminden geçirip depoya al.
     Eksik kalanlar sonradan ayrıca seçilebilir. */
  const importFiles = async (selected, onProgress = () => {}) => {
    const cache = await caches.open(FILE_CACHE);
    // Tarayıcılar aynı adlı indirmelere " (1)" ekler
    const plain = name => name.replace(/ ?\(\d+\)(?=\.\w+$)/, '').toLowerCase();
    const problems = [], missing = [];
    const entries = Object.entries(FILES);
    for (const [i, [file, info]] of entries.entries()) {
      if (await cache.match(stored(file))) continue;
      const name = file.split('/').pop();
      const named = selected.filter(f => plain(f.name) === name);
      const match = named.find(f => f.size === info.size);
      if (!match) {
        if (named.length) problems.push(`${name}: boyutu uyuşmuyor, indirme yarım kalmış olabilir.`);
        else missing.push(name);
        continue;
      }
      onProgress(i / entries.length, `Denetleniyor: ${name}`);
      if (info.sha256 && hex(await digest(await match.arrayBuffer())) !== info.sha256) {
        problems.push(`${name}: dosya özeti uyuşmuyor, yeniden indir.`);
        continue;
      }
      onProgress((i + 0.5) / entries.length, `Kaydediliyor: ${name}`);
      await cache.put(stored(file), new Response(match, {
        headers: { 'Content-Length': String(info.size), 'Content-Type': name.endsWith('.json') ? 'application/json' : 'application/octet-stream' }
      }));
    }
    const complete = !missing.length && !problems.length;
    if (complete) {
      onProgress(0.99, 'Çalıştırma dosyaları hazırlanıyor…');
      for (const part of Object.values(CODE)) URL.revokeObjectURL(await codeUrl(part));
      await navigator.storage.persist?.();
      localStorage.setItem(INSTALLED, REVISION);
      recognizer = null;
    }
    return { complete, missing, problems };
  };

  let recognizer = null;

  /* Modeli hazırla; ilk seferde indirir */
  const load = async (onProgress = () => {}) => {
    if (recognizer) return recognizer;
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) throw new Error('Otomatik alt yazı için ekran kartı desteği (WebGPU) gerekiyor.');
    const first = !installed();
    if (first) await navigator.storage.persist?.();
    onProgress(0, first ? 'Kütüphane indiriliyor…' : 'Model yükleniyor…');

    const library = await import(await codeUrl(CODE.library));
    const { env, pipeline } = library;
    env.useWasmCache = false;
    env.backends.onnx.wasm.wasmPaths = { mjs: await codeUrl(CODE.loader), wasm: await codeUrl(CODE.engine) };
    // Kurulduysa internete hiç çıkmadan depodan yükle
    env.useCustomCache = !first;
    env.customCache = first ? null : modelCache;
    env.useBrowserCache = first;
    // Kütüphane "yalnızca yerel" yüklemede yerel modellere izin verilmesini şart koşuyor
    env.allowLocalModels = !first;
    env.allowRemoteModels = first;

    const files = new Map();
    const created = await pipeline('automatic-speech-recognition', MODEL, {
      revision: REVISION, device: 'webgpu', dtype: DTYPE, local_files_only: !first,
      progress_callback: event => {
        if (event.status !== 'progress' || !event.file) return;
        files.set(event.file, event.loaded);
        const loaded = [...files.values()].reduce((a, b) => a + b, 0);
        onProgress(Math.min(0.99, loaded / TOTAL_BYTES),
          first ? `Model indiriliyor: ${Math.round(loaded / 1e6)} / ${Math.round(TOTAL_BYTES / 1e6)} MB` : 'Model yükleniyor…');
      }
    });
    if (!created.processor) throw new Error('Model eksik yüklendi. "Modeli kaldır" deyip yeniden kur.');
    if (first) {
      onProgress(0.99, 'İndirilen dosyalar doğrulanıyor…');
      await verifyWeights();
      try { localStorage.setItem(INSTALLED, REVISION); } catch { /* depo kapalıysa her seferinde denetlenir */ }
    }
    recognizer = created;
    return recognizer;
  };

  const uninstall = async () => {
    await recognizer?.dispose();
    recognizer = null;
    await caches.delete(CACHE);
    await caches.delete(MODEL_CACHE);
    await caches.delete(FILE_CACHE);
    try { localStorage.removeItem(INSTALLED); } catch { /* yok say */ }
  };

  /* ---------- Ses hazırlığı ---------- */
  const RATE = 16000;
  const FRAME = 480; // 30 ms

  /* Zaman çizelgesinin (veya tek klibin) sesini 16 kHz tek kanal yap */
  const timelineAudio = async clipId => {
    const project = App.util.clone(S.project);
    if (clipId) {
      project.clips = project.clips.filter(c => c.id === clipId);
      project.tracks.forEach(t => { t.muted = false; });
    }
    const mix = await App.exporter.mixAudio(project, state.duration());
    if (!mix) return null;
    const ctx = new OfflineAudioContext(1, Math.ceil(mix.duration * RATE), RATE);
    const source = ctx.createBufferSource();
    source.buffer = mix;
    source.connect(ctx.destination);
    source.start();
    return (await ctx.startRendering()).getChannelData(0);
  };

  /* Konuşma bölümlerini en çok 28 saniyelik, sessiz yerlerden kesilmiş parçalara ayır.
     Tamamen sessiz yerler atlanır; model sessizlikte olmayan cümleler uydurabiliyor. */
  const split = samples => {
    const levels = [];
    for (let i = 0; i < samples.length; i += FRAME) {
      let sum = 0;
      const end = Math.min(samples.length, i + FRAME);
      for (let j = i; j < end; j++) sum += samples[j] * samples[j];
      levels.push(Math.sqrt(sum / (end - i)));
    }
    const loud = levels.slice().sort((a, b) => a - b)[Math.floor(levels.length * 0.95)] || 0;
    const threshold = Math.max(0.004, loud * 0.08);
    const perSecond = RATE / FRAME;
    const parts = [];
    let pos = 0;
    while (pos < levels.length) {
      while (pos < levels.length && levels[pos] < threshold) pos++;
      if (pos >= levels.length) break;
      const from = Math.max(0, pos - Math.round(0.2 * perSecond));
      let to = Math.min(levels.length, from + Math.round(28 * perSecond));
      if (to < levels.length) {
        let quietest = to - 1;
        for (let i = from + Math.round(18 * perSecond); i < to; i++) if (levels[i] < levels[quietest]) quietest = i;
        to = quietest + 1;
      }
      parts.push([from * FRAME, Math.min(samples.length, to * FRAME)]);
      pos = to;
    }
    return parts;
  };

  /* Kelime zamanlarıyla yazıya dök */
  const transcribe = async (samples, language, onProgress = () => {}, signal = {}) => {
    const model = await load(onProgress);
    const parts = split(samples);
    const words = [];
    for (const [i, [from, to]] of parts.entries()) {
      if (signal.cancelled) throw new DOMException('İptal edildi', 'AbortError');
      onProgress(i / parts.length, `Konuşma yazıya dökülüyor: ${i + 1} / ${parts.length}`);
      const output = await model(samples.slice(from, to), { language, task: 'transcribe', return_timestamps: 'word' });
      const offset = from / RATE, length = (to - from) / RATE;
      for (const chunk of output.chunks || []) {
        const text = chunk.text.trim();
        const [a, b] = chunk.timestamp;
        if (!text || a === null || a >= length) continue;
        words.push({ text, start: offset + a, end: offset + Math.min(length, b ?? a + 0.4) });
      }
    }
    return words;
  };

  /* Kelimeleri okunaklı alt yazı satırlarına topla */
  const group = words => {
    const lines = [];
    let line = null;
    for (const word of words) {
      const length = line ? line.words.reduce((n, w) => n + w.text.length + 1, 0) : 0;
      const previous = line?.words[line.words.length - 1];
      const breaks = !line
        || word.start - previous.end > 0.7
        || length + word.text.length > 42
        || word.end - line.words[0].start > 5
        || (/[.?!…]$/.test(previous.text) && length > 12);
      if (breaks) lines.push(line = { words: [] });
      line.words.push(word);
    }
    return lines.map((l, i) => {
      const start = l.words[0].start;
      const next = lines[i + 1]?.words[0].start ?? Infinity;
      const end = Math.min(next, Math.max(start + 0.7, l.words[l.words.length - 1].end + 0.15));
      return { start, end, content: l.words.map(w => w.text).join(' '), words: l.words.map(w => Math.max(0, w.start - start)) };
    });
  };

  const addCaptions = (lines, { karaoke, replace }) => {
    const existing = App.subtitles.list();
    const model = existing[0] ? { text: { ...existing[0].text }, y: existing[0].y }
      : { text: { ...state.TEXT_DEFAULTS, size: 58, bold: true, stroke: 5, bg: 0 }, y: 0.32 };
    if (replace) S.project.clips = S.project.clips.filter(c => !(c.kind === 'text' && c.caption));
    const track = state.addTrack('visual');
    let cursor = 0;
    let added = 0;
    for (const line of lines) {
      const start = Math.max(line.start, cursor);
      if (line.end - start < state.MIN_DUR) continue;
      S.project.clips.push(state.makeClip({
        kind: 'text', caption: true, trackId: track.id, start, duration: line.end - start, y: model.y,
        words: line.words, text: { ...model.text, content: line.content, karaoke }
      }));
      cursor = line.end;
      added++;
    }
    state.select(null);
    state.commit();
    return added;
  };

  /* ---------- Pencere ---------- */
  const open = () => {
    if (!S.project.clips.some(state.isMedia)) return toast('Önce sesli bir video veya ses ekle.');
    App.player.pause();
    const selected = state.selected();
    const clip = selected && state.isMedia(selected) ? selected : null;
    const select = (options, value) => h('select', {}, Object.entries(options).map(([k, label]) => h('option', { value: k, selected: k === value }, label)));
    const language = select(LANGUAGES, 'turkish');
    const source = select(clip ? { clip: 'Seçili klibin sesi', all: 'Tüm sesler' } : { all: 'Tüm sesler' }, clip ? 'clip' : 'all');
    const karaoke = h('input', { type: 'checkbox' });
    const replace = h('input', { type: 'checkbox', checked: true });
    const row = (label, control) => h('div', { class: 'row wide' }, h('label', {}, label), control);
    const check = (box, label) => h('label', { class: 'check' }, box, label);
    const m = modal();
    let notice = '';

    const picker = h('input', {
      type: 'file', multiple: true, accept: '.json,.onnx', hidden: true,
      onchange: async () => {
        const chosen = [...picker.files];
        picker.value = '';
        if (!chosen.length) return;
        try {
          const result = await App.exporter.withProgress(m, 'Model yükleniyor', progress => importFiles(chosen, progress));
          notice = result.complete ? 'Model yüklendi. Başlat düğmesine basabilirsin.'
            : [...result.problems, result.missing.length ? `Eksik dosyalar: ${result.missing.join(', ')}. Bunları seçmek için tekrar "Dosyalardan yükle"ye bas.` : '']
              .filter(Boolean).join(' ');
        } catch (err) {
          console.error(err);
          notice = `Dosyalar yüklenemedi: ${err.message || err}`;
        }
        settings();
      }
    });

    const settings = () => m.el.replaceChildren(...[
      h('h2', {}, 'Otomatik alt yazı'),
      row('Konuşma dili', language), row('Kaynak', source),
      check(karaoke, 'Söylenen kelimeyi vurgula (karaoke)'),
      App.subtitles.list().length ? check(replace, 'Önceki alt yazıları kaldır') : null,
      h('p', { class: 'muted' }, installed()
        ? 'Model kurulu. İşlem bu bilgisayarda yapılır, internet gerekmez.'
        : 'İlk kullanımda yaklaşık 790 MB model gerekir. "İndir ve başlat" bu pencereden indirir. Güvenlik programı engelliyorsa uygulama klasöründeki model-indir.html sayfasını başka bir tarayıcıda açıp dosyaları indir, sonra "Dosyalardan yükle"ye bas.'),
      notice ? h('p', {}, notice) : null,
      picker,
      installed() ? null : h('button', { class: 'btn block', onclick: () => picker.click() }, 'Dosyalardan yükle'),
      h('div', { class: 'actions' },
        installed() ? h('button', {
          class: 'btn ghost', style: 'margin-right:auto',
          onclick: async () => {
            if (!await confirmBox('Model kaldırılsın mı?', 'Yaklaşık 790 MB yer açılır. Tekrar kullanmak için yeniden indirmen gerekir.', 'Kaldır')) return;
            await uninstall();
            settings();
          }
        }, 'Modeli kaldır') : null,
        h('button', { class: 'btn', onclick: m.close }, 'Vazgeç'),
        h('button', { class: 'btn primary', onclick: start }, installed() ? 'Başlat' : 'İndir ve başlat'))
    ].filter(Boolean));

    const start = async () => {
      try {
        const count = await App.exporter.withProgress(m, 'Alt yazı oluşturuluyor', async (progress, signal) => {
          progress(0, 'Ses hazırlanıyor…');
          const samples = await timelineAudio(source.value === 'clip' ? clip.id : null);
          if (!samples) throw new Error('Seçilen kaynakta ses yok.');
          const words = await transcribe(samples, language.value, progress, signal);
          if (signal.cancelled) throw new DOMException('İptal edildi', 'AbortError');
          const lines = group(words);
          return lines.length ? addCaptions(lines, { karaoke: karaoke.checked, replace: replace.checked }) : 0;
        });
        m.close();
        toast(count ? `${count} alt yazı eklendi. Alt yazı sekmesinden düzeltebilirsin.` : 'Konuşma bulunamadı.');
      } catch (err) {
        if (err.name === 'AbortError') return settings();
        console.error(err);
        m.el.replaceChildren(
          h('h2', {}, 'Alt yazı oluşturulamadı'),
          h('p', { class: 'muted' }, err.message === 'Failed to fetch'
            ? 'İndirme sunucusuna ulaşılamadı. Geri dönüp "Dosyalardan yükle" yolunu kullanabilirsin (model-indir.html).'
            : err.message || String(err)),
          h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: m.close }, 'Kapat'), h('button', { class: 'btn primary', onclick: settings }, 'Geri dön')));
      }
    };

    settings();
  };

  return { codeUrl, CODE, open, load, transcribe, timelineAudio, split, group, addCaptions, installed, importFiles, uninstall, FILES, REVISION };
})();
