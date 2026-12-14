'use strict';

/* Yalnızca Android uygulamasına eklenir: dosya kaydetme ve geri tuşu */
App.noModel = true; // arka plan silme modeli pakete konmadı
(() => {
  if (!window.KurguAndroid) return;
  const { toast } = App.util;
  const CHUNK = 384 * 1024;
  const TYPES = { mp4: 'video/mp4', wav: 'audio/wav', png: 'image/png', srt: 'text/plain' };

  const base64 = bytes => {
    let text = '';
    for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
    return btoa(text);
  };

  const save = async (url, name) => {
    let id = 0;
    try {
      const blob = await (await fetch(url)).blob();
      const type = blob.type.split(';')[0] || TYPES[name.split('.').pop().toLowerCase()] || 'application/octet-stream';
      id = window.KurguAndroid.begin(name, type);
      if (!id) throw new Error('dosya oluşturulamadı');
      toast('Kaydediliyor…');
      for (let at = 0; at < blob.size; at += CHUNK) {
        const bytes = new Uint8Array(await blob.slice(at, at + CHUNK).arrayBuffer());
        if (!window.KurguAndroid.write(id, base64(bytes))) throw new Error('yazılamadı');
        await new Promise(resolve => setTimeout(resolve));
      }
      const folder = window.KurguAndroid.finish(id, true);
      id = 0;
      if (!folder) throw new Error('tamamlanamadı');
      toast(`Kaydedildi: ${folder}`);
    } catch (err) {
      console.warn(err);
      if (id) window.KurguAndroid.finish(id, false);
      toast('Dosya kaydedilemedi. Telefonda yer olduğundan emin ol.', true);
    }
  };

  /* Android penceresi tarayıcı indirmesi yapamadığı için "indir" bağlantıları buraya yönlendirilir */
  const isSave = a => a?.hasAttribute('download') && a.href.startsWith('blob:');
  document.addEventListener('click', e => {
    const link = e.target.closest?.('a');
    if (!isSave(link)) return;
    e.preventDefault();
    save(link.href, link.download);
  }, true);
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (isSave(this) && !this.isConnected) return void save(this.href, this.download);
    return click.call(this);
  };

  window.KurguBack = () => {
    if (App.preview.picking()) { App.preview.cancelPick(); return true; }
    const modal = [...document.querySelectorAll('.modal-bg')].pop();
    if (modal) {
      [...modal.querySelectorAll('button')].find(b => /^(Vazgeç|Kapat|İptal|İptal et)$/.test(b.textContent.trim()))?.click();
      return true;
    }
    if (document.body.classList.contains('sheet-open')) { App.mobile.close(); return true; }
    if (App.state.selected()) { App.state.select(null); return true; }
    return false;
  };
})();
