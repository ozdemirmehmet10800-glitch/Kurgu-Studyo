'use strict';

/* Akıllı renk araçları ve video kalitesi: görüntüyü ölçüp ayar değerlerini hesaplar.
   Her şey bu bilgisayarda yapılır; yapay zekâ modeli kullanılmaz. */
App.enhance = (() => {
  const { h, clamp, toast } = App.util;
  const state = App.state;
  const S = state.S;
  const W = 96, H = 54;

  /* ---------- Ölçüm ---------- */
  const measure = frames => {
    const luma = [];
    let r = 0, g = 0, b = 0, chroma = 0, n = 0;
    for (const data of frames) {
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 128) continue;
        const R = data[i] / 255, G = data[i + 1] / 255, B = data[i + 2] / 255;
        luma.push(0.299 * R + 0.587 * G + 0.114 * B);
        r += R; g += G; b += B;
        chroma += Math.max(R, G, B) - Math.min(R, G, B);
        n++;
      }
    }
    if (!n) return null;
    luma.sort((x, y) => x - y);
    const at = p => luma[Math.floor(p * (luma.length - 1))];
    r /= n; g /= n; b /= n;
    return { low: at(0.02), mid: at(0.5), high: at(0.98), r, g, b, l: 0.299 * r + 0.587 * g + 0.114 * b, chroma: chroma / n };
  };

  /* Klibin kullandığı bölümden üç kare alıp ölçer. shown: klibin renk ayarları uygulanmış hali */
  const stats = async (clip, shown = false) => {
    const asset = App.media.get(clip.assetId);
    if (!asset) return null;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const grab = source => {
      ctx.clearRect(0, 0, W, H);
      let image = source;
      if (shown) {
        ctx.filter = App.render.filterString(clip.filters, 0, 1);
        if (App.fx.needsProcessing(clip.filters)) {
          const small = document.createElement('canvas');
          small.width = W;
          small.height = H;
          small.getContext('2d').drawImage(source, 0, 0, W, H);
          image = App.fx.process(small, W, H, clip.filters);
        }
      }
      ctx.drawImage(image, 0, 0, W, H);
      ctx.filter = 'none';
      return ctx.getImageData(0, 0, W, H).data;
    };
    if (asset.kind === 'image') return measure([grab(asset.image)]);
    const video = await App.exporter.loadVideo(asset.url);
    try {
      const frames = [];
      for (const f of [0.2, 0.5, 0.8]) {
        await App.exporter.seekTo(video, clamp(App.speed.sourceOf(clip, f * clip.duration), 0, asset.duration - 0.01));
        frames.push(grab(video));
      }
      return measure(frames);
    } finally {
      App.exporter.dropVideo(video);
    }
  };

  /* Kanal çarpanları (yüzde olarak artış) */
  const gains = (r, g, b) => ({ gainR: Math.round((r - 1) * 100), gainG: Math.round((g - 1) * 100), gainB: Math.round((b - 1) * 100), temperature: 0, tint: 0 });

  /* Gri dünya varsayımı: kanal ortalamaları birbirine yaklaştırılır */
  const balance = (s, strength) => {
    const mean = (s.r + s.g + s.b) / 3;
    const toward = value => 1 + (clamp(mean / Math.max(0.03, value), 0.5, 2) - 1) * strength;
    return gains(toward(s.r), toward(s.g), toward(s.b));
  };

  /* Otomatik ayarla: pozlama, karşıtlık, renk dengesi ve soluk görüntüde doygunluk */
  const autoValues = s => {
    const stops = clamp(Math.log2(0.46 / Math.max(0.04, s.mid)) * 0.6, -0.6, 0.8);
    const range = s.high - s.low;
    return {
      exposure: Math.round(stops * 100),
      contrast: Math.round(range < 0.8 ? Math.min(135, 100 + (0.8 - range) * 55) : 100),
      saturate: s.chroma > 0.015 && s.chroma < 0.12 ? 118 : 100,
      ...balance(s, 0.65)
    };
  };

  /* Her kanalın ortalaması örnek klibinkine getirilir; karşıtlık ve doygunluk da yaklaştırılır */
  const matchValues = (reference, s) => {
    const toward = (want, have) => clamp(Math.max(0.01, want) / Math.max(0.03, have), 0.35, 2.4);
    const overall = toward(reference.l, s.l);
    return {
      exposure: 0,
      contrast: Math.round(clamp((reference.high - reference.low) / Math.max(0.05, (s.high - s.low) * overall) * 100, 80, 125)),
      saturate: Math.round(clamp(reference.chroma / Math.max(0.02, s.chroma * overall) * 100, 70, 135)),
      ...gains(toward(reference.r, s.r), toward(reference.g, s.g), toward(reference.b, s.b))
    };
  };

  /* ---------- İşlemler ---------- */
  let busy = false;
  const apply = async (clipId, compute, message) => {
    const clip = state.getClip(clipId);
    if (!clip || busy) return;
    busy = true;
    App.player.pause();
    try {
      const values = await compute(clip);
      const current = state.getClip(clipId);
      if (!current || !values) return;
      Object.assign(current.filters, values);
      state.commit();
      App.player.requestRender();
      toast(`${message} Geri almak için Ctrl+Z.`);
    } catch (err) {
      console.error(err);
      toast(`İşlem yapılamadı: ${err.message}`, true);
    } finally {
      busy = false;
    }
  };

  const reset = { preset: 'orig', amount: 100 };
  const autoAdjust = id => apply(id, async clip => ({ ...reset, ...autoValues(await stats(clip)) }), 'Renk ve ışık ayarlandı.');
  const colorCorrect = id => apply(id, async clip => {
    const s = await stats(clip);
    return { ...reset, ...balance(s, 0.9) };
  }, 'Renk dengesi düzeltildi.');
  const colorMatch = (id, referenceId) => apply(id, async clip => {
    const reference = state.getClip(referenceId);
    if (!reference) return null;
    return { ...reset, ...matchValues(await stats(reference, true), await stats(clip)) };
  }, 'Renkler eşleştirildi.');
  const autoEnhance = id => apply(id, async clip => ({ ...reset, ...autoValues(await stats(clip)), sharpness: 25, denoise: 25, clarity: 15 }), 'Görüntü iyileştirildi.');

  const QUALITY = { clarity: 35, sharpness: 35, denoise: 20 };

  /* ---------- Panel bölümleri ---------- */
  const colorTools = (clip, { section, button, hint }) => {
    const others = S.project.clips.filter(c => c.id !== clip.id && (c.kind === 'video' || c.kind === 'image') && App.media.get(c.assetId));
    const select = h('select', { 'aria-label': 'Örnek alınacak klip' }, others.map(c =>
      h('option', { value: c.id }, `${App.util.fmtTime(c.start).slice(0, 5)} · ${App.media.get(c.assetId).name}`)));
    return [
      section('AKILLI RENK'),
      button('✨ Otomatik ayarla', () => autoAdjust(clip.id)),
      button('Renk düzeltme (renk dengesi)', () => colorCorrect(clip.id)),
      others.length ? h('div', { class: 'row wide' }, h('label', {}, 'Örnek klip'), select) : null,
      others.length ? button('Renk eşleştir', () => colorMatch(clip.id, select.value)) : hint('Renk eşleştirmek için zaman çizelgesinde ikinci bir görüntü olmalı.')
    ];
  };

  const controls = (clip, ui) => {
    const { section, button, hint, segmented } = ui;
    const f = clip.filters;
    const boosted = Object.entries(QUALITY).every(([k, v]) => f[k] === v);
    const level = f.denoise >= 70 ? 'high' : f.denoise >= 40 ? 'mid' : f.denoise > 0 ? 'low' : 'off';
    return [
      button('✨ Otomatik iyileştir', () => autoEnhance(clip.id), 'btn primary block'),
      button(boosted ? 'Kalite iyileştirmeyi kapat' : 'Kaliteyi iyileştir', () => {
        Object.assign(clip.filters, boosted ? { clarity: 0, sharpness: 0, denoise: 0 } : QUALITY);
        state.commit();
        App.player.requestRender();
      }),
      section('GÖRÜNTÜ GÜRÜLTÜSÜNÜ AZALT'),
      segmented({ off: 'Kapalı', low: 'Az', mid: 'Orta', high: 'Çok' }, level, v => { clip.filters.denoise = { off: 0, low: 25, mid: 50, high: 80 }[v]; }),
      ...(clip.kind === 'video' ? [
        section('SABİTLE'),
        segmented({ off: 'Kapalı', low: 'Az', mid: 'Orta', high: 'Çok' }, clip.stab?.strength || 'off', v => App.motion.stabilize(clip.id, v)),
        section('AĞIR ÇEKİM'),
        segmented({ off: 'Normal', on: 'Yumuşak (kare karıştırma)' }, clip.smooth ? 'on' : 'off', v => { clip.smooth = v === 'on'; }),
        hint('Hızı 1x’in altındaki klipte ara kareleri iki komşu kareyi karıştırarak üretir. Etkisi dışa aktarılan videoda görünür.')
      ] : []),
      ...colorTools(clip, ui),
      button('Kalite ayarlarını sıfırla', () => {
        Object.assign(clip.filters, { clarity: 0, sharpness: 0, denoise: 0 });
        clip.smooth = false;
        state.commit();
        App.player.requestRender();
      })
    ];
  };

  return { controls, colorTools, measure, stats, autoValues, matchValues, balance, autoAdjust, colorCorrect, colorMatch, autoEnhance };
})();
