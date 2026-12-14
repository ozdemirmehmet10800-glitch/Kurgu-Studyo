'use strict';

/* Yalnızca web paketine eklenir: çevrimdışı çalışma ve "ana ekrana ekle" */
App.noModel = true; // arka plan silme modeli pakete konmadı
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(err => console.warn('Çevrimdışı kurulum yapılamadı:', err));
}
