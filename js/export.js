'use strict';

/* Kare kare dışa aktarma (WebCodecs) ve dışa aktarma penceresi */
App.exporter = (() => {
  const { h, clamp, toast, modal, fmtTime, fileName } = App.util;
  const state = App.state;
  const S = state.S;
  const SAMPLE_RATE = 48000;
  const HD_CODECS = ['avc1.64002A', 'avc1.640033', 'avc1.4D402A', 'avc1.42002A', 'vp09.00.41.08'];
  const UHD_CODECS = ['avc1.640034', 'avc1.640033', 'vp09.00.51.08'];
  const AUDIO_CODECS = ['mp4a.40.2', 'opus'];
  const QUALITY = { low: ['Küçük dosya', 0.07], medium: ['Önerilen', 0.12], high: ['Yüksek', 0.2] };

  const even = v => Math.max(2, Math.round(v / 2) * 2);
  const dimensions = shortSide => {
    const [w, hh] = state.ASPECTS[S.project.aspect];
    const k = shortSide / Math.min(w, hh);
    return [even(w * k), even(hh * k)];
  };

  const supported = async (Encoder, config) => {
    try { return (await Encoder.isConfigSupported(config)).supported; }
    catch { return false; }
  };

  const pickVideo = async base => {
    const codecs = base.width * base.height > 2100000 ? UHD_CODECS : HD_CODECS;
    for (const codec of codecs) {
      const config = { ...base, codec };
      if (codec.startsWith('avc1')) config.avc = { format: 'avc' };
      if (await supported(VideoEncoder, config)) return config;
    }
    throw new Error('Bu çözünürlükte video kodlanamıyor. Daha düşük bir çözünürlük dene.');
  };

  const pickAudio = async (bitrate = 192000) => {
    if (!('AudioEncoder' in window)) return null;
    for (const codec of AUDIO_CODECS) {
      const config = { codec, sampleRate: SAMPLE_RATE, numberOfChannels: 2, bitrate };
      if (await supported(AudioEncoder, config)) return config;
    }
    return null;
  };

  /* Zaman çizelgesindeki bütün sesleri tek tampona karıştır */
  const mixAudio = async (project, total) => {
    const audible = c => (c.volume > 0 || c.keyframes.volume?.some(k => k.v > 0));
    const clips = project.clips.filter(c =>
      state.isMedia(c) && audible(c) && !project.tracks.find(t => t.id === c.trackId)?.muted);
    if (!clips.length) return null;
    const ctx = new OfflineAudioContext(2, Math.ceil(total * SAMPLE_RATE), SAMPLE_RATE);
    let connected = 0;
    for (const clip of clips) {
      const asset = App.media.get(clip.assetId);
      const buffer = asset && await App.media.decodeAudio(asset);
      if (!buffer) continue;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const gain = ctx.createGain();
      const points = Math.max(2, Math.ceil(clip.duration * 100));
      const curve = Float32Array.from({ length: points }, (_, i) => App.render.gainAt(clip, i / (points - 1) * clip.duration));
      gain.gain.setValueCurveAtTime(curve, clip.start, clip.duration);
      const effect = App.audio.chain(ctx, clip.audioFx);
      source.connect(effect.input);
      effect.output.connect(gain).connect(ctx.destination);
      if (clip.curve) {
        const steps = Math.max(2, Math.ceil(clip.duration * 100));
        source.playbackRate.setValueCurveAtTime(Float32Array.from({ length: steps },
          (_, i) => App.speed.speedAt(clip, i / (steps - 1) * clip.duration)), clip.start, clip.duration);
      } else {
        source.playbackRate.value = clip.speed;
      }
      source.start(clip.start, clip.in, App.speed.span(clip));
      source.stop(clip.start + clip.duration);
      connected++;
    }
    return connected ? ctx.startRendering() : null;
  };

  /* Arka plan sekmesinde yavaşlamayan "bir tur bekle" */
  const nextTick = () => new Promise(resolve => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => { channel.port1.close(); resolve(); };
    channel.port2.postMessage(0);
  });

  const collector = () => {
    const out = { samples: [], description: null, error: null };
    out.handlers = {
      output: (chunk, meta) => {
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        out.samples.push({ data, timestamp: chunk.timestamp, us: chunk.duration, key: chunk.type === 'key' });
        const d = meta?.decoderConfig?.description;
        if (d) out.description = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0));
      },
      error: err => { out.error = err; }
    };
    return out;
  };

  const encodeAudio = async (buffer, config, signal) => {
    const result = collector();
    const encoder = new AudioEncoder(result.handlers);
    encoder.configure(config);
    const step = 4800;
    for (let offset = 0; offset < buffer.length; offset += step) {
      if (signal.cancelled || result.error) break;
      const frames = Math.min(step, buffer.length - offset);
      const data = new Float32Array(frames * 2);
      for (let ch = 0; ch < 2; ch++) {
        const channel = buffer.getChannelData(Math.min(ch, buffer.numberOfChannels - 1));
        data.set(channel.subarray(offset, offset + frames), ch * frames);
      }
      const audio = new AudioData({
        format: 'f32-planar', sampleRate: SAMPLE_RATE, numberOfFrames: frames, numberOfChannels: 2,
        timestamp: Math.round(offset / SAMPLE_RATE * 1e6), data
      });
      encoder.encode(audio);
      audio.close();
    }
    if (!result.error) await encoder.flush();
    encoder.close();
    if (result.error) throw result.error;
    return {
      type: 'audio', codec: config.codec, timescale: SAMPLE_RATE, sampleRate: SAMPLE_RATE, channels: 2,
      description: result.description,
      samples: result.samples.map(s => ({
        data: s.data, key: true,
        pts: Math.round(s.timestamp * SAMPLE_RATE / 1e6),
        duration: s.us ? Math.round(s.us * SAMPLE_RATE / 1e6) : (config.codec === 'opus' ? 960 : 1024)
      }))
    };
  };

  const seekTo = (el, time) => new Promise(resolve => {
    if (!el.seeking && Math.abs(el.currentTime - time) < 0.0005 && el.readyState >= 2) return resolve();
    const done = () => { clearTimeout(timer); el.removeEventListener('seeked', done); resolve(); };
    const timer = setTimeout(done, 5000);
    el.addEventListener('seeked', done);
    el.currentTime = time;
  });

  const loadVideo = async url => {
    const el = document.createElement('video');
    el.muted = true;
    el.preload = 'auto';
    const ready = App.media.once(el, 'loadeddata');
    el.src = url;
    await ready;
    return el;
  };
  const dropVideo = el => { el.removeAttribute('src'); el.load(); };

  const check = signal => { if (signal.cancelled) throw new DOMException('İptal edildi', 'AbortError'); };

  /* Kareleri drawFrame ile çizdirip sesle birlikte MP4 yapar */
  const encodeSequence = async ({ width, height, fps, frames, quality = 'medium', videoBitrate, audioBitrate, audio, drawFrame, onProgress = () => {}, signal = {} }) => {
    const bitrate = videoBitrate || Math.round(width * height * fps * QUALITY[quality][1]);
    const videoConfig = await pickVideo({ width, height, framerate: fps, bitrate });
    let audioTrack = null, audioMissing = false;
    if (audio) {
      const audioConfig = await pickAudio(audioBitrate);
      if (audioConfig) audioTrack = await encodeAudio(audio, audioConfig, signal);
      else audioMissing = true;
    }
    check(signal);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });
    const video = collector();
    const encoder = new VideoEncoder(video.handlers);
    try {
      encoder.configure(videoConfig);
      for (let i = 0; i < frames; i++) {
        check(signal);
        if (video.error) throw video.error;
        await drawFrame(ctx, i);
        const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
        encoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
        frame.close();
        while (encoder.encodeQueueSize > 6 && !video.error) {
          await new Promise(resolve => encoder.addEventListener('dequeue', resolve, { once: true }));
        }
        if (i % 3 === 0) {
          onProgress(i / frames, `Kare ${i + 1} / ${frames}`);
          await nextTick();
        }
      }
      onProgress(1, 'Dosya hazırlanıyor…');
      await encoder.flush();
      if (video.error) throw video.error;
    } finally {
      if (encoder.state !== 'closed') encoder.close();
    }

    const videoTrack = {
      type: 'video', codec: videoConfig.codec, timescale: 90000, width, height, description: video.description,
      samples: video.samples.map(s => ({
        data: s.data, key: s.key,
        pts: Math.round(s.timestamp * 90000 / 1e6),
        duration: Math.round(90000 / fps)
      }))
    };
    const blob = App.mp4.build(audioTrack ? [videoTrack, audioTrack] : [videoTrack]);
    return { blob, width, height, videoCodec: videoConfig.codec, audioCodec: audioTrack?.codec || null, audioMissing };
  };

  /* Zaman çizelgesinin t anını verilen tuvale çizen nesne */
  const compositor = (project, width, height) => {
    const videos = new Map(); // klipId -> video öğesi
    const blends = new Map(); // klipId -> yumuşak ağır çekimde karıştırılmış kare
    const rates = new Map();  // medya -> kare hızı
    const free = id => { dropVideo(videos.get(id)); videos.delete(id); blends.delete(id); };
    /* Ağır çekimde iki komşu kaynak karesini, aradaki konuma göre karıştırır */
    const blend = async (el, layer) => {
      const clip = layer.clip;
      if (!rates.has(clip.assetId)) rates.set(clip.assetId, await App.motion.frameRate(el));
      const fps = rates.get(clip.assetId);
      const position = Math.max(0, layer.srcTime * fps);
      const index = Math.floor(position), mix = position - index;
      let canvas = blends.get(clip.id);
      if (!canvas) { canvas = document.createElement('canvas'); blends.set(clip.id, canvas); }
      if (canvas.width !== el.videoWidth) { canvas.width = el.videoWidth; canvas.height = el.videoHeight; }
      const ctx = canvas.getContext('2d');
      ctx.globalAlpha = 1;
      await seekTo(el, Math.min((index + 0.5) / fps, el.duration - 0.001));
      ctx.drawImage(el, 0, 0);
      await seekTo(el, Math.min((index + 1.5) / fps, el.duration - 0.001));
      ctx.globalAlpha = mix;
      ctx.drawImage(el, 0, 0);
    };
    return {
      draw: async (ctx, t) => {
        await App.matte.ready(project);
        for (const item of App.render.layersAt(project, t)) {
          for (const layer of App.render.mediaLayers(item)) {
            if (layer.clip.kind !== 'video' || !App.media.get(layer.clip.assetId)) continue;
            let el = videos.get(layer.clip.id);
            if (!el) {
              el = await loadVideo(App.media.get(layer.clip.assetId).url);
              videos.set(layer.clip.id, el);
            }
            if (layer.clip.smooth && !layer.frozen && App.speed.speedAt(layer.clip, layer.local) < 0.95) {
              await blend(el, layer);
            } else {
              blends.delete(layer.clip.id);
              await seekTo(el, Math.min(layer.srcTime + 0.001, el.duration - 0.001));
            }
          }
        }
        App.render.draw(ctx, width, height, project, t, layer => (layer.clip.kind === 'image'
          ? App.media.get(layer.clip.assetId)?.image
          : blends.get(layer.clip.id) || videos.get(layer.clip.id)));
        for (const id of [...videos.keys()]) {
          if (state.endOf(project.clips.find(c => c.id === id)) < t - 3) free(id);
        }
      },
      dispose: () => [...videos.keys()].forEach(free)
    };
  };

  const releaseAudio = () => { for (const asset of App.media.list()) asset.audioPromise = null; };

  /* Projeyi MP4 Blob'una dönüştür */
  /* Hedef dosya boyutuna (MB) sığacak görüntü bit hızı; kapsayıcı payı bırakılır */
  const bitrateFor = (megabytes, seconds) => Math.round(Math.max(80000, megabytes * 1e6 * 8 * 0.9 / seconds - 128000));

  const render = async ({ shortSide, fps, quality, target }, onProgress = () => {}, signal = {}) => {
    const project = App.util.clone(S.project);
    const total = state.duration();
    const [width, height] = dimensions(shortSide);
    const scene = compositor(project, width, height);
    try {
      onProgress(0, 'Ses hazırlanıyor…');
      const audio = await mixAudio(project, total);
      check(signal);
      return await encodeSequence({
        width, height, fps, quality, audio, onProgress, signal,
        videoBitrate: target ? Math.min(bitrateFor(target, total), Math.round(width * height * fps * QUALITY.high[1])) : undefined,
        audioBitrate: target ? 128000 : undefined,
        frames: Math.max(1, Math.ceil(total * fps - 1e-6)),
        drawFrame: (ctx, i) => scene.draw(ctx, i / fps)
      });
    } finally {
      scene.dispose();
      releaseAudio();
    }
  };

  /* Oynatma çizgisindeki kare (PNG) */
  const renderStill = async (shortSide, t) => {
    const project = App.util.clone(S.project);
    const [width, height] = dimensions(shortSide);
    const scene = compositor(project, width, height);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    try { await scene.draw(canvas.getContext('2d', { alpha: false }), Math.min(t, Math.max(0, state.duration() - 0.001))); }
    finally { scene.dispose(); }
    return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  };

  const renderSound = async () => {
    try {
      const mix = await mixAudio(App.util.clone(S.project), state.duration());
      return mix && App.audio.wavFile(mix, 'ses.wav');
    } finally { releaseAudio(); }
  };

  /* İlerleme çubuğu ve İptal düğmesi olan pencerede uzun bir işi yürüt */
  const withProgress = async (m, title, task) => {
    const signal = { cancelled: false };
    const bar = h('i');
    const status = h('p', { class: 'muted' }, 'Hazırlanıyor…');
    m.el.replaceChildren(
      h('h2', {}, title),
      h('div', { class: 'progress' }, bar), status,
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => { signal.cancelled = true; } }, 'İptal')));
    S.busy = true;
    try {
      return await task((p, text) => {
        bar.style.width = `${clamp(p, 0, 1) * 100}%`;
        status.textContent = `${Math.round(p * 100)}% · ${text}`;
      }, signal);
    } finally {
      S.busy = false;
      App.player.requestRender();
    }
  };

  /* ---------- Pencere ---------- */
  const open = () => {
    if (state.duration() <= 0) return toast('Dışa aktarmak için önce zaman çizelgesine bir şeyler ekle.');
    if (!('VideoEncoder' in window)) return toast('Dışa aktarma için güncel Chrome veya Edge gerekiyor.', true);
    App.player.pause();

    const select = (options, value) => h('select', {}, options.map(([k, label]) => h('option', { value: k, selected: k === value }, label)));
    const kind = select([['video', 'Video (MP4)'], ['sound', 'Yalnız ses (WAV)'], ['still', 'Bu kare (PNG)']], 'video');
    const res = select([['480', '480p'], ['720', '720p'], ['1080', '1080p'], ['1440', '2K (1440p)'], ['2160', '4K (2160p)']], '1080');
    const fps = select([['24', '24 fps'], ['30', '30 fps'], ['50', '50 fps'], ['60', '60 fps']], '30');
    const quality = select(Object.entries(QUALITY).map(([k, v]) => [k, v[0]]), 'medium');
    const target = select([['', 'Sınır yok'], ['16', 'En fazla 16 MB'], ['50', 'En fazla 50 MB'], ['100', 'En fazla 100 MB']], '');
    const info = h('p', { class: 'muted' });
    const row = (label, control) => h('div', { class: 'row wide' }, h('label', {}, label), control);
    const resRow = row('Çözünürlük', res), fpsRow = row('Kare hızı', fps), qualityRow = row('Kalite', quality), targetRow = row('Boyut', target);

    const update = () => {
      const type = kind.value;
      resRow.hidden = type === 'sound';
      fpsRow.hidden = targetRow.hidden = type !== 'video';
      qualityRow.hidden = type !== 'video' || !!target.value;
      const [w, hh] = dimensions(Number(res.value));
      const total = state.duration();
      const mb = (w * hh * Number(fps.value) * QUALITY[quality.value][1] + 192000) * total / 8 / 1e6;
      const low = target.value && bitrateFor(Number(target.value), total) < w * hh * Number(fps.value) * 0.04;
      info.textContent = type === 'video' ? `${w}×${hh} · süre ${fmtTime(total).slice(0, 5)} · ${target.value
        ? `yaklaşık ${target.value} MB’ı geçmeyecek${low ? '. Görüntü bozulabilir; daha düşük çözünürlük seç.' : ''}`
        : `en fazla yaklaşık ${Math.max(0.1, mb).toFixed(1)} MB`}`
        : type === 'still' ? `${w}×${hh} · ${fmtTime(S.time)} anındaki görüntü`
          : `Süre ${fmtTime(total).slice(0, 5)} · yaklaşık ${(total * 192000 / 1e6).toFixed(1)} MB`;
    };
    for (const el of [kind, res, fps, quality, target]) el.addEventListener('change', update);
    update();

    const m = modal();
    const settings = () => m.el.replaceChildren(
      h('h2', {}, 'Dışa aktar'),
      row('Tür', kind), resRow, fpsRow, targetRow, qualityRow, info,
      h('div', { class: 'actions' },
        h('button', { class: 'btn', onclick: m.close }, 'Vazgeç'),
        h('button', { class: 'btn primary', onclick: start }, 'Başlat')));

    const failed = err => m.el.replaceChildren(
      h('h2', {}, 'Dışa aktarılamadı'), h('p', { class: 'muted' }, err.message || String(err)),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: m.close }, 'Kapat'), h('button', { class: 'btn primary', onclick: settings }, 'Geri dön')));

    const start = async () => {
      try {
        const type = kind.value;
        if (type === 'video') {
          const result = await withProgress(m, 'Video oluşturuluyor', (progress, signal) => render(
            { shortSide: Number(res.value), fps: Number(fps.value), quality: quality.value, target: Number(target.value) || 0 }, progress, signal));
          finished(result.blob, 'mp4', result);
        } else {
          const blob = await withProgress(m, 'Hazırlanıyor', () => (type === 'still' ? renderStill(Number(res.value), S.time) : renderSound()));
          if (!blob) throw new Error('Projede dışa aktarılacak ses yok.');
          finished(blob, type === 'still' ? 'png' : 'wav');
        }
      } catch (err) {
        if (err.name === 'AbortError') settings();
        else { console.error(err); failed(err); }
      }
    };

    const finished = (blob, extension, result = {}) => {
      const url = URL.createObjectURL(blob);
      const name = `${fileName(S.project.name)}.${extension}`;
      const preview = extension === 'mp4' ? h('video', { src: url, controls: true })
        : extension === 'wav' ? h('audio', { src: url, controls: true, style: 'width:100%' })
          : h('img', { src: url, alt: 'Dışa aktarılan kare', style: 'max-width:100%;max-height:40vh;object-fit:contain' });
      m.el.replaceChildren(...[
        h('h2', {}, extension === 'mp4' ? 'Videon hazır' : 'Dosyan hazır'),
        preview,
        h('p', { class: 'muted' }, `${name} · ${(blob.size / 1e6).toFixed(1)} MB`),
        result.videoCodec?.startsWith('vp09') ? h('p', { class: 'muted' }, 'Bu çözünürlükte H.264 olmadığı için VP9 kullanıldı. Her oynatıcıda açılmayabilir.') : null,
        result.audioMissing ? h('p', { class: 'muted' }, 'Uyarı: Ses kodlanamadığı için video sessiz oluşturuldu.') : null,
        h('div', { class: 'actions' },
          h('button', { class: 'btn', onclick: () => { URL.revokeObjectURL(url); m.close(); } }, 'Kapat'),
          h('a', { class: 'btn primary', href: url, download: name }, 'İndir'))
      ].filter(Boolean));
    };

    settings();
  };

  return { open, render, renderStill, renderSound, mixAudio, encodeSequence, withProgress, loadVideo, dropVideo, seekTo, compositor };
})();
