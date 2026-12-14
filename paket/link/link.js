'use strict';

/* Yalnızca claude.ai linkli sürüme eklenir. Sayfa korumalı bir çerçevede çalışır:
   dosya indirme ayrı bir izinle yapılır; kamera, mikrofon ve model indirme kapalıdır. */
App.noModel = true;
App.noMic = true;
(() => {
  const { toast } = App.util;

  /* "İndir" bağlantısının gösterdiği veriyi bulabilmek için adresler izlenir */
  const blobs = new Map();
  const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = object => {
    const url = create(object);
    if (object instanceof Blob) blobs.set(url, object);
    return url;
  };
  URL.revokeObjectURL = url => { blobs.delete(url); revoke(url); };

  let downloads = null;
  const ready = Promise.resolve(window.claude?.use?.('downloads'))
    .then(found => { downloads = found || null; })
    .catch(() => {});

  const save = async (url, name) => {
    const blob = blobs.get(url);
    if (!blob) return toast('Dosya bulunamadı; dışa aktarmayı yeniden yap.', true);
    await ready;
    if (!downloads) return toast('Bu görünümde indirme yapılamıyor. Linki Chrome’da açmayı dene.', true);
    const extension = name.split('.').pop().toLowerCase();
    if (extension === 'wav') return toast('Linkli sürümde yalnız ses (WAV) indirilemiyor. Video (MP4) olarak aktar.', true);
    // Altyazı dosyası bu ortamda yalnızca .txt uzantısıyla verilebiliyor
    const filename = extension === 'srt' ? `${name}.txt` : name;
    try {
      await downloads.save({ filename, data: blob });
      toast('Dosya kaydedildi.');
    } catch (err) {
      if (err.code === 'declined') return;
      console.warn(err);
      toast(err.code === 'host_unavailable' ? 'Bu uygulama dosya kaydedemiyor. Linki Chrome’da aç.'
        : `Kaydedilemedi (${err.code || err.message}).`, true);
    }
  };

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

  const unavailable = what => () => toast(`${what} linkli sürümde kullanılamıyor; bilgisayardaki uygulamada çalışır.`, true);
  App.capture.screen = unavailable('Ekran kaydı');
  App.capture.camera = unavailable('Kamera kaydı');
  App.stt.open = unavailable('Otomatik alt yazı');
})();
