'use strict';

/* Akıllı ses araçları: sessizlikleri kesme, gürültü azaltma ve ses düzeyini eşitleme */
App.smart = (() => {
  const { h, clamp, toast, modal, fileName } = App.util;
  const state = App.state;
  const S = state.S;
  const FRAME = 0.02;

  /* Klibin kaynak sesini çöz; yoksa kullanıcıyı uyar */
  const load = async clip => {
    const asset = clip && App.media.get(clip.assetId);
    if (!asset) { toast('Önce sesi olan bir klip seç.'); return null; }
    const buffer = await App.media.decodeAudio(asset);
    asset.audioPromise = null; // belleği boşalt
    if (!buffer) { toast('Bu klipte ses yok.', true); return null; }
    const from = clip.in;
    const to = Math.min(buffer.duration, clip.in + App.speed.span(clip));
    if (to - from < 0.2) { toast('Klip bu işlem için çok kısa.', true); return null; }
    return { asset, buffer, from, to };
  };

  /* Verilen aralığı eşit karelere bölüp her karenin ortalama gücünü hesaplar */
  const powers = (buffer, from, to, length = FRAME) => {
    const rate = buffer.sampleRate;
    const size = Math.round(length * rate);
    const first = Math.round(from * rate), last = Math.min(buffer.length, Math.round(to * rate));
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, ch) => buffer.getChannelData(ch));
    const out = [];
    for (let at = first; at + size / 2 < last; at += size) {
      const end = Math.min(last, at + size);
      let sum = 0;
      for (const data of channels) for (let i = at; i < end; i++) sum += data[i] * data[i];
      out.push(sum / ((end - at) * channels.length));
    }
    return out;
  };

  const decibels = power => 10 * Math.log10(power + 1e-12);

  /* ---------- Sessizlikler ---------- */
  const SENSITIVITY = { low: 0.2, mid: 0.35, high: 0.5 };

  /* Aralığın başına göre saniye olarak [başlangıç, bitiş] listesi döndürür */
  const findSilences = (db, { sensitivity = 'mid', minimum = 0.5, padding = 0.1 } = {}) => {
    if (!db.length) return [];
    const sorted = [...db].sort((a, b) => a - b);
    const at = p => sorted[Math.floor(p * (sorted.length - 1))];
    const quiet = at(0.1), loud = at(0.95);
    if (loud < -65) return [];            // klibin tamamı sessiz: kesilecek konuşma yok
    if (loud - quiet < 10) return [];     // belirgin bir boşluk yok
    const threshold = clamp(quiet + (loud - quiet) * SENSITIVITY[sensitivity], loud - 45, loud - 8);

    const runs = [];
    let start = null;
    for (let i = 0; i <= db.length; i++) {
      const silent = i < db.length && db[i] < threshold;
      if (silent && start === null) start = i;
      if (!silent && start !== null) {
        const previous = runs[runs.length - 1];
        // Sessizliğin ortasındaki çok kısa tıkırtılar bölmesin
        if (previous && start - previous[1] <= 3) previous[1] = i;
        else runs.push([start, i]);
        start = null;
      }
    }
    return runs.flatMap(([a, b]) => {
      if ((b - a) * FRAME < minimum) return [];
      // Konuşmanın başı ve sonu kırpılmasın diye iki yanda pay bırak
      const left = a === 0 ? 0 : a * FRAME + padding;
      const right = b === db.length ? b * FRAME : b * FRAME - padding;
      return right - left >= 0.1 ? [[left, right]] : [];
    });
  };

  /* Kaynak aralıklarını klip içi zaman aralıklarına çevir; artakalan kırıntıları da kes */
  const localRanges = (clip, ranges, from) => {
    const out = [];
    for (const [a, b] of ranges) {
      let start = clamp(App.speed.localOf(clip, from + a), 0, clip.duration);
      let end = clamp(App.speed.localOf(clip, from + b), 0, clip.duration);
      const previous = out[out.length - 1];
      if (start < state.MIN_DUR) start = 0;
      if (clip.duration - end < state.MIN_DUR) end = clip.duration;
      if (previous && start - previous[1] < state.MIN_DUR) previous[1] = end;
      else if (end - start > 0.05) out.push([start, end]);
    }
    return out;
  };

  /* Klip içi aralıkları siler, sonrasını kaydırır; alt yazı ve işaretler de birlikte kayar */
  const removeRanges = (clip, ranges) => {
    const origin = clip.start;
    const near = (a, b) => Math.abs(a - b) < 0.02;
    // Sesi ayrılmış (veya temizlenmiş) videonun eşi de aynı yerden kesilir
    const paired = c => (clip.link && c.link === clip.link) || (c.assetId === clip.assetId && near(c.in, clip.in));
    const targets = [clip, ...S.project.clips.filter(c => c !== clip && state.isMedia(c) && paired(c)
      && near(c.start, clip.start) && near(c.duration, clip.duration))];
    const cuts = ranges.map(([a, b]) => [origin + a, origin + b]);
    const moved = t => t - cuts.reduce((sum, [a, b]) => sum + clamp(t - a, 0, b - a), 0);
    const tracks = new Set(targets.map(c => c.trackId));
    const drop = doomed => { S.project.clips = S.project.clips.filter(c => c !== doomed); };
    const kept = [];

    for (const target of targets) {
      let rest = target;
      for (const [a, b] of cuts) {
        if (!rest) break;
        if (a > rest.start + 0.02) {
          const right = state.cut(rest, a);
          kept.push(rest);
          rest = right;
        }
        const after = b < state.endOf(rest) - 0.02 ? state.cut(rest, b) : null;
        drop(rest);
        rest = after;
      }
      if (rest) kept.push(rest);
    }

    for (const c of [...S.project.clips]) {
      if (c.caption) {
        const start = moved(c.start), end = moved(state.endOf(c));
        if (end - start < state.MIN_DUR) { drop(c); continue; }
        if (c.words) c.words = c.words.map(w => Math.max(0, moved(c.start + w) - start));
        c.start = start;
        c.duration = end - start;
      } else if (tracks.has(c.trackId) && c.start >= origin - 1e-3) {
        c.start = moved(c.start);
      }
    }
    S.project.markers = S.project.markers.map(moved).filter((m, i, all) => !i || m - all[i - 1] > 0.08);
    state.selectMany(kept.filter(c => c.trackId === clip.trackId).slice(0, 1).map(c => c.id));
    state.commit();
    App.emit('select');
    return kept;
  };

  const silence = async () => {
    const clip = state.selected();
    App.player.pause();
    const source = await load(clip);
    if (!source) return;
    const db = powers(source.buffer, source.from, source.to).map(decibels);

    const select = (options, value) => h('select', {}, options.map(([k, label]) => h('option', { value: k, selected: k === value }, label)));
    const sensitivity = select([['low', 'Az (yalnız tam sessizlik)'], ['mid', 'Orta'], ['high', 'Çok (kısık sesleri de keser)']], 'mid');
    const minimum = select([['0.3', '0,3 sn'], ['0.5', '0,5 sn'], ['0.8', '0,8 sn'], ['1.2', '1,2 sn'], ['2', '2 sn']], '0.5');
    const info = h('p', { class: 'muted' });
    const apply = h('button', { class: 'btn primary' }, 'Kes');
    const row = (label, control) => h('div', { class: 'row wide' }, h('label', {}, label), control);
    let ranges = [];

    const update = () => {
      const current = state.getClip(clip.id);
      ranges = current ? localRanges(current, findSilences(db, { sensitivity: sensitivity.value, minimum: Number(minimum.value) }), source.from) : [];
      const total = ranges.reduce((sum, [a, b]) => sum + b - a, 0);
      if (current && total > current.duration - state.MIN_DUR) ranges = [];
      info.textContent = ranges.length
        ? `${ranges.length} sessiz bölüm bulundu. Klip ${current.duration.toFixed(1)} sn → ${(current.duration - total).toFixed(1)} sn olacak.`
        : 'Bu ayarlarla kesilecek sessizlik bulunamadı.';
      apply.disabled = !ranges.length;
    };
    sensitivity.addEventListener('change', update);
    minimum.addEventListener('change', update);

    const m = modal();
    apply.addEventListener('click', () => {
      const current = state.getClip(clip.id);
      m.close();
      if (!current) return;
      removeRanges(current, ranges);
      toast(`${ranges.length} sessiz bölüm kesildi. Geri almak için Ctrl+Z.`);
    });
    m.el.append(
      h('h2', {}, 'Sessizlikleri kes'),
      row('Hassasiyet', sensitivity), row('En kısa', minimum), info,
      h('p', { class: 'muted' }, 'Arkada müzik veya yüksek gürültü varsa sessizlik bulunamayabilir.'),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: m.close }, 'Vazgeç'), apply));
    update();
  };

  /* ---------- Gürültü azaltma (spektral kazanç) ---------- */
  const SIZE = 2048, HOP = 512, HALF = SIZE / 2;
  const hann = Float32Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / SIZE));
  const cos = Float32Array.from({ length: HALF }, (_, i) => Math.cos(2 * Math.PI * i / SIZE));
  const sin = Float32Array.from({ length: HALF }, (_, i) => Math.sin(2 * Math.PI * i / SIZE));
  const LEVELS = { low: { over: 1, floor: 0.25 }, mid: { over: 2, floor: 0.1 }, high: { over: 3.5, floor: 0.04 } };

  /* Yerinde karmaşık FFT; inverse için işaret ters çevrilir */
  const fft = (re, im, inverse) => {
    for (let i = 1, j = 0; i < SIZE; i++) {
      let bit = HALF;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let len = 2; len <= SIZE; len <<= 1) {
      const step = SIZE / len;
      for (let i = 0; i < SIZE; i += len) {
        for (let k = 0; k < len / 2; k++) {
          const wr = cos[k * step], wi = inverse ? sin[k * step] : -sin[k * step];
          const a = i + k, b = a + len / 2;
          const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr; im[b] = im[a] - xi;
          re[a] += xr; im[a] += xi;
        }
      }
    }
  };

  /* Her frekanstaki sürekli gürültünün gücü: örnek karelerin sessiz dilimine bakılır */
  const noiseProfile = channels => {
    const length = channels[0].length;
    const count = Math.min(1500, Math.max(1, Math.floor((length - SIZE) / HOP)));
    const stride = Math.max(HOP, (length - SIZE) / count);
    const re = new Float32Array(SIZE), im = new Float32Array(SIZE);
    const frames = [];
    for (let n = 0; n < count; n++) {
      const at = Math.floor(n * stride);
      for (let i = 0; i < SIZE; i++) {
        let v = 0;
        for (const data of channels) v += data[at + i] || 0;
        re[i] = v / channels.length * hann[i];
        im[i] = 0;
      }
      // Tam sessiz kareler de sayılır: öyle bir kayıtta gürültü yoktur, ses bozulmamalı
      fft(re, im);
      const power = new Float32Array(HALF + 1);
      for (let k = 0; k <= HALF; k++) power[k] = re[k] * re[k] + im[k] * im[k];
      frames.push(power);
    }
    const noise = new Float32Array(HALF + 1);
    const column = new Float32Array(frames.length);
    for (let k = 0; k <= HALF; k++) {
      for (let n = 0; n < frames.length; n++) column[n] = frames[n][k];
      column.sort();
      // Gürültü gücünün %20'lik dilimi ortalamasının yaklaşık 0,22 katıdır
      noise[k] = column[Math.floor(0.2 * (frames.length - 1))] / 0.223;
    }
    return noise;
  };

  const denoiseBuffer = async (buffer, from, to, level, onProgress = () => {}, signal = {}) => {
    const rate = buffer.sampleRate;
    const first = Math.round(from * rate), length = Math.max(1, Math.round((to - from) * rate));
    const inputs = Array.from({ length: Math.min(2, buffer.numberOfChannels) },
      (_, ch) => buffer.getChannelData(ch).subarray(first, first + length));
    const noise = noiseProfile(inputs);
    const { over, floor } = LEVELS[level];
    const out = new AudioBuffer({ numberOfChannels: inputs.length, length, sampleRate: rate });
    const re = new Float32Array(SIZE), im = new Float32Array(SIZE);

    for (let ch = 0; ch < inputs.length; ch++) {
      const input = inputs[ch], output = out.getChannelData(ch);
      const memory = new Float32Array(HALF + 1);
      const gains = new Float32Array(HALF + 1);
      let frame = 0;
      for (let at = HOP - SIZE; at < length; at += HOP, frame++) {
        for (let i = 0; i < SIZE; i++) {
          const j = at + i;
          re[i] = j >= 0 && j < input.length ? input[j] * hann[i] : 0;
          im[i] = 0;
        }
        fft(re, im);
        for (let k = 0; k <= HALF; k++) {
          const snr = (re[k] * re[k] + im[k] * im[k]) / (noise[k] * over + 1e-12);
          // Bir önceki kareyle yumuşatılan sinyal/gürültü tahmini "müzikli" artıkları önler
          const prior = 0.96 * memory[k] + 0.04 * Math.max(snr - 1, 0);
          gains[k] = Math.max(floor, prior / (1 + prior));
          memory[k] = gains[k] * gains[k] * snr;
        }
        for (let k = 0; k <= HALF; k++) {
          re[k] *= gains[k]; im[k] *= gains[k];
          if (k > 0 && k < HALF) { re[SIZE - k] *= gains[k]; im[SIZE - k] *= gains[k]; }
        }
        fft(re, im, true);
        // Üst üste binen Hann pencerelerinin karelerinin toplamı 1,5'tir
        for (let i = 0; i < SIZE; i++) {
          const j = at + i;
          if (j >= 0 && j < length) output[j] += re[i] / SIZE * hann[i] / 1.5;
        }
        if (frame % 400 === 399) {
          if (signal.cancelled) throw new DOMException('İptal edildi', 'AbortError');
          onProgress((ch + Math.max(0, at) / length) / inputs.length, 'Gürültü temizleniyor…');
          await new Promise(resolve => setTimeout(resolve));
        }
      }
    }
    return out;
  };

  const runDenoise = async (clip, level) => {
    const source = await load(clip);
    if (!source) return;
    const m = modal();
    try {
      const file = await App.exporter.withProgress(m, 'Gürültü azaltılıyor', async (progress, signal) => {
        const cleaned = await denoiseBuffer(source.buffer, source.from, source.to, level, progress, signal);
        const name = fileName(source.asset.name.replace(/\.\w+$/, '')).replace(/^Temiz /, '');
        return App.audio.wavFile(cleaned, `Temiz ${name}.wav`);
      });
      const [asset] = await App.media.importFiles([file]);
      const current = state.getClip(clip.id);
      if (!asset || !current || current.assetId !== source.asset.id) return;
      // Eğri noktaları kaynak saniyesine bağlı olduğundan yeni sese göre kaydırılır
      const curve = current.curve && { ...current.curve, points: current.curve.points.map(([s, v]) => [s - source.from, v]) };
      const start = current.in - source.from;
      if (current.kind === 'audio') {
        Object.assign(current, { assetId: asset.id, in: start, curve });
      } else {
        const audio = App.util.clone(current);
        audio.link = current.link ||= App.util.uid('link');
        Object.assign(audio, {
          id: App.util.uid('clip'), kind: 'audio', assetId: asset.id, in: start, curve, stab: null,
          keyframes: current.keyframes.volume ? { volume: App.util.clone(current.keyframes.volume) } : {},
          trackId: S.project.tracks.filter(t => t.type === 'audio').find(t => state.isFree(t.id, current.start, current.duration))?.id
            || state.addTrack('audio').id
        });
        current.volume = 0;
        delete current.keyframes.volume;
        S.project.clips.push(audio);
        state.selectMany([audio.id]);
      }
      state.commit();
      App.emit('select');
      toast(current.kind === 'audio' ? 'Ses temizlendi. Geri almak için Ctrl+Z.' : 'Temizlenen ses ayrı parçaya kondu, videonun kendi sesi kapatıldı.');
    } catch (err) {
      if (err.name !== 'AbortError') { console.error(err); toast(`Gürültü azaltılamadı: ${err.message}`, true); }
    } finally {
      m.close();
    }
  };

  const denoise = () => {
    const clip = state.selected();
    if (!clip) return toast('Önce sesi olan bir klip seç.');
    if (clip.volume === 0 && !clip.keyframes.volume) return toast('Bu klibin sesi kapalı veya ayrılmış. Ses klibini seç.');
    App.player.pause();
    const m = modal();
    const pick = level => { m.close(); runDenoise(clip, level); };
    m.el.append(
      h('h2', {}, 'Gürültü azalt'),
      h('p', { class: 'muted' }, 'Fan, uğultu, hışırtı gibi sürekli gürültüleri azaltır. Kapı sesi veya arkadaki konuşma gibi anlık sesleri silmez.'),
      h('div', { class: 'seg' },
        h('button', { onclick: () => pick('low') }, 'Hafif'),
        h('button', { onclick: () => pick('mid') }, 'Orta'),
        h('button', { onclick: () => pick('high') }, 'Güçlü')),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: m.close }, 'Vazgeç')));
  };

  /* ---------- Ses düzeyini eşitleme ---------- */
  const TARGET = -16;

  /* Sessiz anları saymadan ortalama düzey (dB) */
  const loudness = (buffer, from, to) => {
    const blocks = powers(buffer, from, to, 0.4).filter(p => decibels(p) > -55);
    if (!blocks.length) return null;
    const mean = list => list.reduce((a, b) => a + b, 0) / list.length;
    const gate = decibels(mean(blocks)) - 10;
    return decibels(mean(blocks.filter(p => decibels(p) > gate)));
  };

  const normalize = async () => {
    const clips = state.selection().filter(state.isMedia);
    if (!clips.length) return toast('Önce sesi olan bir klip seç.');
    const results = [];
    for (const clip of clips) {
      if (clip.keyframes.volume) { toast('Ses anahtar karesi olan klip atlandı.'); continue; }
      const source = await load(clip);
      if (!source) continue;
      const level = loudness(source.buffer, source.from, source.to);
      if (level === null) continue;
      let peak = 0;
      for (let ch = 0; ch < source.buffer.numberOfChannels; ch++) {
        const data = source.buffer.getChannelData(ch);
        for (let i = Math.floor(source.from * source.buffer.sampleRate), end = Math.min(data.length, source.to * source.buffer.sampleRate); i < end; i++) {
          peak = Math.max(peak, Math.abs(data[i]));
        }
      }
      const wanted = Math.pow(10, (TARGET - level) / 20);
      // Tepe noktaları patlamasın ve kaydırıcının sınırı aşılmasın
      const gain = Math.min(wanted, 0.98 / (peak || 1), 2);
      clip.volume = Math.max(0.01, Math.round(gain * 100) / 100);
      results.push({ volume: clip.volume, limited: gain < wanted - 0.01 });
    }
    if (!results.length) return;
    state.commit();
    App.emit('select');
    toast(results.length > 1 ? `${results.length} klibin ses düzeyi eşitlendi.`
      : `Ses düzeyi %${Math.round(results[0].volume * 100)} yapıldı${results[0].limited ? ' (daha fazlası sesi patlatır)' : ''}.`);
  };

  return { silence, denoise, normalize, findSilences, removeRanges, localRanges, denoiseBuffer, loudness, powers };
})();
