'use strict';

/* Kareyi dondurma, ters oynatma ve ritim işaretleme */
App.tools = (() => {
  const { clamp, clone, toast, modal, uid, fileName } = App.util;
  const state = App.state;
  const S = state.S;

  /* Seçili klip istenen türdeyse o, değilse çizginin altındaki ana klip */
  const target = kinds => {
    const selected = state.selected();
    if (selected && kinds.includes(selected.kind)) return selected;
    return state.trackClips(state.mainTrack().id)
      .find(c => kinds.includes(c.kind) && S.time >= c.start && S.time < state.endOf(c)) || null;
  };

  const freeze = async () => {
    const clip = target(['video']);
    if (!clip || S.time < clip.start || S.time > state.endOf(clip)) {
      return toast('Oynatma çizgisini bir video klibinin üzerine getir.');
    }
    App.player.pause();
    const t = clamp(Math.round(S.time * state.FPS) / state.FPS, clip.start, state.endOf(clip) - 1 / state.FPS);
    const asset = App.media.get(clip.assetId);
    const video = await App.exporter.loadVideo(asset.url);
    const sourceTime = App.speed.sourceOf(clip, t - clip.start);
    await App.exporter.seekTo(video, sourceTime + 0.001);
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    App.exporter.dropVideo(video);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const [image] = await App.media.importFiles([new File([blob], `Dondurulmuş ${fileName(asset.name)}.png`, { type: 'image/png' })]);
    if (!image) return;

    const still = state.makeClip({
      kind: 'image', assetId: image.id, trackId: clip.trackId, duration: 3,
      x: App.kf.valueAt(clip, 'x', t - clip.start), y: App.kf.valueAt(clip, 'y', t - clip.start),
      scale: App.kf.valueAt(clip, 'scale', t - clip.start), rotation: App.kf.valueAt(clip, 'rotation', t - clip.start),
      opacity: App.kf.valueAt(clip, 'opacity', t - clip.start),
      flipH: clip.flipH, flipV: clip.flipV, fit: clip.fit, blend: clip.blend,
      crop: { ...clip.crop }, mask: { ...clip.mask }, chroma: { ...clip.chroma }, filters: { ...clip.filters }
    });
    // Sabitlenmiş klipte donan kare aynı konumda kalsın
    const stab = App.motion.stabAt(clip, sourceTime);
    if (stab) still.stab = { fixed: stab };
    // Arka planı silinmiş klipte donan kare de silinmiş kalsın
    if (clip.matte) still.matte = { ...clip.matte, at: sourceTime };
    if (t > clip.start + state.MIN_DUR && t < state.endOf(clip) - state.MIN_DUR) state.cut(clip, t);
    const at = t <= clip.start + state.MIN_DUR ? clip.start : Math.min(t, state.endOf(clip));
    state.insertShift(still, at);
    toast('Dondurulmuş kare 3 saniyelik klip olarak eklendi.');
  };

  const reversedBuffer = (buffer, from, length) => {
    const start = Math.floor(from * buffer.sampleRate);
    const frames = Math.max(1, Math.floor(length * buffer.sampleRate));
    const out = new AudioBuffer({ numberOfChannels: 2, length: frames, sampleRate: buffer.sampleRate });
    for (let ch = 0; ch < 2; ch++) {
      const input = buffer.getChannelData(Math.min(ch, buffer.numberOfChannels - 1));
      const output = out.getChannelData(ch);
      for (let i = 0; i < frames; i++) output[i] = input[start + frames - 1 - i] || 0;
    }
    return out;
  };

  /* Klibin kullandığı bölümü tersten kodlayıp yeni bir medya olarak klibe bağlar */
  const reverse = async () => {
    const clip = target(['video', 'audio']);
    if (!clip) return toast('Ters çevirmek için bir video veya ses klibi seç.');
    App.player.pause();
    const asset = App.media.get(clip.assetId);
    const length = Math.min(App.speed.span(clip), asset.duration - clip.in);
    const m = modal();
    try {
      const file = await App.exporter.withProgress(m, 'Ters çevriliyor', async (progress, signal) => {
        progress(0, 'Ses hazırlanıyor…');
        const decoded = await App.media.decodeAudio(asset);
        const audio = decoded && reversedBuffer(decoded, clip.in, length);
        asset.audioPromise = null;
        const name = `Ters ${fileName(asset.name.replace(/\.\w+$/, ''))}`;
        if (clip.kind === 'audio') {
          if (!audio) throw new Error('Ses okunamadı.');
          return App.audio.wavFile(audio, `${name}.wav`);
        }
        const k = Math.min(1, 1920 / Math.max(asset.width, asset.height));
        const width = Math.round(asset.width * k / 2) * 2, height = Math.round(asset.height * k / 2) * 2;
        const fps = 30, frames = Math.max(1, Math.round(length * fps));
        const video = await App.exporter.loadVideo(asset.url);
        try {
          const { blob } = await App.exporter.encodeSequence({
            width, height, fps, frames, quality: 'high', audio, onProgress: progress, signal,
            drawFrame: async (ctx, i) => {
              await App.exporter.seekTo(video, clamp(clip.in + length - (i + 0.5) / fps, 0, asset.duration - 0.001));
              ctx.drawImage(video, 0, 0, width, height);
            }
          });
          return new File([blob], `${name}.mp4`, { type: 'video/mp4' });
        } finally {
          App.exporter.dropVideo(video);
        }
      });
      const [reversed] = await App.media.importFiles([file]);
      // İş sürerken klip silinmiş olabilir
      const current = state.getClip(clip.id);
      if (reversed && current) {
        current.curve = App.speed.mirror(current, length);
        current.stab = null;
        current.matte = null;
        current.assetId = reversed.id;
        current.in = 0;
        state.commit();
        App.emit('select');
        toast('Klip ters çevrildi. Geri almak için Ctrl+Z.');
      }
    } catch (err) {
      if (err.name !== 'AbortError') { console.error(err); toast(`Ters çevrilemedi: ${err.message}`, true); }
    } finally {
      m.close();
    }
  };

  /* Seçili sesin (yoksa ilk ses klibinin) vuruşlarına işaret koyar */
  const markBeats = async () => {
    const selected = state.selected();
    const clip = selected && state.isMedia(selected) ? selected : S.project.clips.find(c => c.kind === 'audio');
    if (!clip) return toast('Önce bir müzik klibi ekle veya seç.');
    const asset = App.media.get(clip.assetId);
    toast('Ritim aranıyor…');
    const buffer = await App.media.decodeAudio(asset);
    if (!buffer) return toast('Bu klipte ses yok.', true);
    const found = App.audio.beats(buffer, clip.in, clip.in + App.speed.span(clip));
    asset.audioPromise = null;
    if (!found.length) return toast('Belirgin bir ritim bulunamadı.');
    state.addMarkers(found.map(t => clip.start + App.speed.localOf(clip, t)));
    toast(`${found.length} ritim işareti eklendi. Klipler bu işaretlere yapışır.`);
  };

  return { target, freeze, reverse, markBeats };
})();
