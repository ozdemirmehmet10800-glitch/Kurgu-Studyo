'use strict';

/* Medya kitaplığı: içe aktarma, küçük resimler, dalga formu ve IndexedDB */
App.media = (() => {
  const { uid, clamp, toast } = App.util;
  const assets = new Map();
  const THUMB_H = 54;
  const PEAKS_PER_SEC = 50;

  /* ---------- IndexedDB ---------- */
  const db = (() => {
    let opening;
    const open = () => opening ||= new Promise((resolve, reject) => {
      const req = indexedDB.open('kurgu-studyo', 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('kv');
        req.result.createObjectStore('assets', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const run = async (store, mode, op) => {
      const d = await open();
      return new Promise((resolve, reject) => {
        const tx = d.transaction(store, mode);
        const req = op(tx.objectStore(store));
        tx.oncomplete = () => resolve(req?.result);
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
    };
    return {
      get: (store, key) => run(store, 'readonly', s => s.get(key)),
      all: store => run(store, 'readonly', s => s.getAll()),
      put: (store, value, key) => run(store, 'readwrite', s => s.put(value, key)),
      delete: (store, key) => run(store, 'readwrite', s => s.delete(key))
    };
  })();

  const once = (target, event, timeout = 15000) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(reject, new Error('zaman aşımı')), timeout);
    const ok = () => finish(resolve);
    const fail = () => finish(reject, new Error('dosya açılamadı'));
    function finish(fn, value) {
      clearTimeout(timer);
      target.removeEventListener(event, ok);
      target.removeEventListener('error', fail);
      fn(value);
    }
    target.addEventListener(event, ok);
    target.addEventListener('error', fail);
  });

  const kindOf = file => {
    const type = file.type || '';
    if (type.startsWith('video/')) return 'video';
    if (type.startsWith('audio/')) return 'audio';
    if (type.startsWith('image/')) return 'image';
    const ext = file.name.split('.').pop().toLowerCase();
    if (['mp4', 'webm', 'mov', 'mkv', 'm4v', 'ogv'].includes(ext)) return 'video';
    if (['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus'].includes(ext)) return 'audio';
    if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'avif'].includes(ext)) return 'image';
    return null;
  };

  const thumbCanvas = (source, w, h) => {
    const canvas = document.createElement('canvas');
    canvas.height = THUMB_H;
    canvas.width = Math.max(1, Math.round(THUMB_H * w / h));
    canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas;
  };

  /* Bir medya kaydını belleğe yükle ve özelliklerini oku */
  const open = async record => {
    const asset = {
      id: record.id, name: record.name, kind: record.kind, blob: record.blob,
      url: URL.createObjectURL(record.blob), added: record.added || 0,
      duration: 0, width: 0, height: 0, thumbs: [], peaks: null, image: null
    };
    try {
      if (asset.kind === 'image') {
        const img = new Image();
        img.src = asset.url;
        await img.decode();
        asset.image = img;
        asset.width = img.naturalWidth || 1000;
        asset.height = img.naturalHeight || 1000;
        asset.thumbs = [thumbCanvas(img, asset.width, asset.height)];
      } else {
        const el = document.createElement(asset.kind);
        el.preload = 'auto';
        el.muted = true;
        const ready = once(el, 'loadedmetadata');
        el.src = asset.url;
        await ready;
        if (!Number.isFinite(el.duration)) {
          // Tarayıcıda kaydedilmiş WebM dosyalarında süre bilgisi eksik olabiliyor
          const changed = once(el, 'durationchange');
          el.currentTime = 1e7;
          await changed;
          el.currentTime = 0;
        }
        asset.duration = el.duration;
        if (!(asset.duration > 0) || !Number.isFinite(asset.duration)) throw new Error('süre okunamadı');
        if (asset.kind === 'video') {
          if (!el.videoWidth) asset.kind = 'audio';
          else {
            asset.width = el.videoWidth;
            asset.height = el.videoHeight;
          }
        }
        el.removeAttribute('src');
        el.load();
      }
    } catch (err) {
      URL.revokeObjectURL(asset.url);
      throw err;
    }
    assets.set(asset.id, asset);
    analyse(asset);
    return asset;
  };

  /* Küçük resim ve dalga formu arka planda hazırlanır */
  const analyse = async asset => {
    try {
      if (asset.kind === 'video') await makeThumbs(asset);
      if (asset.kind !== 'image' && asset.blob.size < 400e6) await makePeaks(asset);
    } catch (err) {
      console.warn('Medya analizi tamamlanamadı:', asset.name, err);
    }
  };

  const makeThumbs = async asset => {
    const video = document.createElement('video');
    video.muted = true;
    video.preload = 'auto';
    const ready = once(video, 'loadeddata');
    video.src = asset.url;
    await ready;
    const count = clamp(Math.ceil(asset.duration), 6, 40);
    const list = [];
    for (let i = 0; i < count; i++) {
      if (!assets.has(asset.id)) break;
      const seeked = once(video, 'seeked', 5000);
      video.currentTime = Math.min(asset.duration - 0.05, (i + 0.5) * asset.duration / count);
      await seeked;
      list.push(thumbCanvas(video, asset.width, asset.height));
      if (i === 0 || i === count - 1 || i % 8 === 7) {
        asset.thumbs = list.slice();
        App.emit('assets');
      }
    }
    video.removeAttribute('src');
    video.load();
  };

  /* Sesi çöz (dalga formu, ritim bulma ve dışa aktarma kullanır) */
  const decodeAudio = asset => asset.audioPromise ||= (async () => {
    try {
      const ctx = new OfflineAudioContext(2, 1, 48000);
      return await ctx.decodeAudioData(await asset.blob.arrayBuffer());
    } catch {
      return null; // ses izi yok
    }
  })();

  const makePeaks = async asset => {
    const buffer = await decodeAudio(asset);
    if (!buffer) return;
    const data = buffer.getChannelData(0);
    const step = Math.floor(buffer.sampleRate / PEAKS_PER_SEC);
    const peaks = new Float32Array(Math.ceil(data.length / step));
    for (let i = 0; i < peaks.length; i++) {
      let max = 0;
      for (let j = i * step, end = Math.min(data.length, j + step); j < end; j += 4) {
        const v = Math.abs(data[j]);
        if (v > max) max = v;
      }
      peaks[i] = max;
    }
    asset.peaks = peaks;
    asset.audioPromise = null; // belleği boşalt
    App.emit('assets');
  };

  /* Dosyaları açık projeye ekle */
  const importFiles = async files => {
    const added = [];
    for (const file of files) {
      if (/\.(srt|vtt)$/i.test(file.name)) { await App.subtitles.importFile(file); continue; }
      const kind = kindOf(file);
      if (!kind) { toast(`Desteklenmeyen dosya: ${file.name}`, true); continue; }
      const record = { id: uid('asset'), name: file.name, kind, blob: file, added: Date.now(), projects: [App.state.S.project.id] };
      try {
        const asset = await open(record);
        record.kind = asset.kind;
        added.push(asset);
        App.emit('assets');
        db.put('assets', record).catch(() => toast(`${file.name} kalıcı olarak kaydedilemedi (depolama dolu olabilir).`, true));
      } catch (err) {
        console.warn(err);
        toast(`${file.name} açılamadı. Tarayıcı bu codec'i desteklemiyor olabilir.`, true);
      }
    }
    return added;
  };

  /* Bellekteki medyayı bırak (depolamaya dokunmaz) */
  const unload = (id) => {
    const asset = assets.get(id);
    if (!asset) return;
    App.player?.release(id);
    URL.revokeObjectURL(asset.url);
    assets.delete(id);
  };

  /* Bir projenin medyasını belleğe al */
  const restore = async projectId => {
    for (const id of [...assets.keys()]) unload(id);
    const records = (await db.all('assets')).filter(r => r.projects?.includes(projectId));
    await Promise.all(records.map(record =>
      open(record).catch(err => console.warn('Yüklenemedi:', record.name, err))));
    App.emit('assets');
  };

  /* Medyayı bir projeden çıkar; başka proje kullanmıyorsa depodan sil */
  const detach = async (record, projectId) => {
    record.projects = (record.projects || []).filter(p => p !== projectId);
    if (record.projects.length) await db.put('assets', record);
    else {
      await db.delete('assets', record.id);
      await App.matte.dropAsset(record.id);
    }
  };

  const remove = id => {
    unload(id);
    const projectId = App.state.S.project.id;
    db.get('assets', id).then(record => record && detach(record, projectId)).catch(console.warn);
    App.emit('assets');
  };

  /* Proje kopyalanırken veya silinirken medya üyelikleri */
  const shareWith = async (fromProject, toProject) => {
    for (const record of await db.all('assets')) {
      if (record.projects?.includes(fromProject)) {
        record.projects.push(toProject);
        await db.put('assets', record);
      }
    }
  };
  const dropProject = async projectId => {
    for (const record of await db.all('assets')) {
      if (record.projects?.includes(projectId)) await detach(record, projectId);
    }
  };

  return {
    PEAKS_PER_SEC, db, once,
    get: id => assets.get(id),
    list: () => [...assets.values()].sort((a, b) => a.added - b.added),
    importFiles, restore, remove, shareWith, dropProject, decodeAudio
  };
})();
