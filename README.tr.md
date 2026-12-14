# Kurgu Stüdyo

[English](README.md) · **Türkçe**

Açık kaynaklı, tamamen cihazda çalışan video kurgu uygulaması (Windows, Android, web). Kurulum gerektirmez ve dosyaların bilgisayarından dışarı çıkmaz. İnternet yalnızca otomatik alt yazı modelini ilk kez indirirken gerekir.

## Açmak

**Kurgu Stüdyo** kısayoluna çift tıkla. Uygulama adres çubuğu olmayan kendi penceresinde açılır.

- Windows'ta bulunan **Microsoft Edge** motorunu kullanır.
- Kısayol masaüstüne kopyalanabilir; ancak bu klasörü taşırsan veya adını değiştirirsen çalışmaz.
- Projeler `%LOCALAPPDATA%\KurguStudyo` klasöründe saklanır. Bu klasörü silersen projeler de silinir.
- Dışa aktarılan videolar "İndir" ile İndirilenler klasörüne kaydedilir.
- İlk seslendirme kaydında mikrofon izni sorulur.

### KurguStudyo.exe (tek dosyalık sürüm)

Arayüzü içine gömülü, klasörden bağımsız çalışacak şekilde yazılmış sürüm. **Klasördeki exe eski sürümü içerir** ve henüz uçtan uca denenmedi; imzasız ve yeni derlendiği için antivirüs programı incelemeye alıp bekletebilir. Projeleri kısayol sürümününkilerden ayrıdır.

### Geliştirme

Kısayol, bu klasördeki dosyaları doğrudan kullanır. Exe'yi güncellemek için `Derle.bat` çalıştır. Tarayıcıda denemek için `Baslat.bat` (Node.js gerekir) `http://localhost:5178` adresini açar.

## Telefon görünümü

Pencere dar olduğunda (telefon ekranı) uygulama mobil kurgu uygulamalarına benzer bir telefon düzenine geçer: üstte önizleme, ortada sabit oynatma çizgisi olan zaman çizelgesi, altta araç çubuğu, alttan açılan paneller. Bilgisayarda görmek için üst çubuktaki **telefon** simgesine bas; aynı düğmeyle geri dönersin.

- Zaman çizelgesini parmakla kaydırarak gezinilir, iki parmakla yakınlaştırılır.
- Klibe dokununca seçilir; yalnızca seçili klip sürüklenir veya kenarlarından kırpılır.
- Telefon boyutunda ve taklit edilen dokunmayla bilgisayarda denendi; **gerçek bir telefonda denenmedi**. Uygulama henüz telefona kurulamıyor (bunun için bir adreste yayınlanması veya Android uygulamasına çevrilmesi gerekir).

## Cihazdan ses ekleme

**Ses** sekmesi → **Cihazdan ses ekle**: müzik veya ses dosyaları ses parçasına eklenir; video seçilirse yalnızca sesi alınır. Bir video veya fotoğraf klibi seçiliyse ses onunla birlikte, değilse oynatma çizgisinden başlar. Eklenen sesler aynı sekmede **Seslerim** listesinde dinlenip yeniden eklenebilir.

## Filtreler, renk ve kalite

| Araç | Yer |
|---|---|
| 52 hazır filtre, türlere ayrılmış, **Filtre gücü** ayarlı | **Filtre** sekmesi veya klip → **Renk** |
| Yeni ayarlar: Aydınlanma, Beyazlar, Siyahlar, Netlik, Tanecik | Klip → **Renk** |
| Otomatik ayarla, renk düzeltme, renk eşleştirme | Klip → **Renk** veya **Kalite** |
| Otomatik iyileştir, kaliteyi iyileştir, görüntü gürültüsü azaltma, sabitleme, yumuşak ağır çekim | Klip → **Kalite** |

- Akıllı renk araçları görüntüyü ölçüp ayar hesaplar; yapay zekâ modeli kullanmaz.
- Yumuşak ağır çekim kare karıştırmadır (gerçek optik akış değil) ve yalnızca dışa aktarılan videoda görünür.
- Süper çözünürlük, avatar, dudak senkronu, ifade değiştirme ve video çevirmeni gibi yapay zekâ araçları yok; bunlar büyük modeller veya bulut hizmeti gerektirir.

## Şablon, kapatma, çizim, müzik, kapak

| Araç | Yer |
|---|---|
| 6 şablon (Doğum günü, Tatil, Evcil dostum, Tanıtım, Sinema, Anılar) | **Medya** → Şablonlar |
| Mozaik, bulanık veya siyah bantla kapatma; hareket takibiyle birlikte | **Çıkartma** sekmesi → Kapatma |
| El çizimi ve kendi resmini çıkartma yapma | **Çıkartma** sekmesi |
| Uygulamanın ürettiği 5 fon müziği (telifsiz, basit) | **Ses** sekmesi → Hazır müzikler |
| Kapak resmi (PNG) | **Medya** → Kapak yap |
| Dosya boyutu sınırı (16 / 50 / 100 MB) | **Dışa aktar** → Boyut |

## Telefona kurma

### Android: APK

`KurguStudyo.apk` dosyasını telefona gönder (USB, Telegram "Kayıtlı Mesajlar" vb.), telefonda dosyaya dokun ve Android sorarsa o uygulama için "bilinmeyen kaynaklardan yükleme" iznini ver. Android 10 veya üstü gerekir.

- Dışa aktarılan videolar galeride **Movies/Kurgu Studyo** klasörüne, sesler Music, resimler Pictures, altyazılar Downloads altına kaydedilir.
- Bilgisayarda derlendi, imzası ve yapısı denetlendi; **gerçek bir telefonda veya Android benzeticisinde çalıştırılmadı**.
- Android Studio'nun standart hata ayıklama anahtarıyla imzalıdır; mağazaya yüklenemez.
- Yeniden derlemek: `paketderle-apk.ps1` (sürümü artırmak için `-Surum 2`).

### Chrome / Safari: web paketi

`paketweb-hazirla.ps1`, `yayin` klasörünü ve `yayin.zip` dosyasını hazırlar. Bunun telefondan açılabilmesi için bir **https** adresine yüklenmesi gerekir (ör. Netlify, GitHub Pages). Sonra Chrome'da adres açılıp menüden "Ana ekrana ekle / Uygulamayı yükle" seçilir; ilk açılıştan sonra internetsiz de çalışır.

### İki pakette de olmayanlar

- Yapay zekâyla arka plan silme ve otomatik kadraj: modeli GPL-3.0 lisanslı olduğu için paketlere konmadı.
- Otomatik alt yazı pakette durur ama telefonda yaklaşık 790 MB indirir ve ekran kartı desteği ister; çoğu telefonda çalışmayabilir.
- Ekran kaydı telefonlarda desteklenmez.

## Otomatik araçlar

| Araç | Yer | Ne yapar |
|---|---|---|
| Otomatik montaj | **Medya** sekmesi | Seçilen video ve fotoğrafları müziğin vuruşlarında keser; geçiş, yakınlaşma ve başlık ekler (Hareketli, Sakin, Sinematik) |
| Otomatik kadraj | Video veya fotoğraf → **Temel** sekmesinin altı | Oranı değiştirir (ör. 9:16) ve kişiyi çerçevede tutar |
| Müziği konuşmada kıs | Müzik klibi → **Ses** sekmesi | Diğer seslerin duyulduğu yerlerde müziği kısar |
| Prompter | **Kamera kaydı** penceresi | Yazdığın metin kayıt sırasında kameranın üstünde akar; videoya kaydedilmez |

- Montaj zaman çizelgesindekilerin yerine geçer; Ctrl+Z ile geri alınır.
- Otomatik kadraj yalnızca insanları izler ve ana parçadaki kliplerin konum, ölçek ve kırpma ayarını yeniden yapar.
- Müzik kısma, klipler taşınırsa kendiliğinden güncellenmez; düğmeye yeniden bas.
- Bu araçlar yapay test görüntüleri, üretilmiş sesler ve sahte kamerayla denendi; gerçek çekimlerle denenmedi.

## Özellikler

- **Kurgu:** çok parçalı zaman çizelgesi, taşıma, kırpma, bölme, solu/sağı silme (Q/W), mıknatıs, işaretler, kareyi dondurma, ters oynatma, 0.1x–8x hız
- **Hız eğrisi:** altı hazır eğri (Montaj, Kahraman, Mermi…) ve noktaları sürüklenebilen özel eğri
- **Çoklu seçim:** Ctrl+tık, Shift ile alan seçimi, Ctrl+A; birlikte taşıma, kopyalama, silme
- **Hareket:** videodaki bir noktayı izleyen yazı/çıkartma/üst katman (hareket takibi), görüntü sabitleme
- **Kayıt:** ekran kaydı (mikrofonla) ve kamera kaydı
- **Arka plan silme:** yapay zekâyla, yeşil perde olmadan (yalnızca insanlar); silinen yeri şeffaf, bulanık veya düz renk yapma
- **Görüntü:** anahtar kare, kırpma, ekran düzeni (yarım ekran, köşe), maske, yeşil ekran, karışım modları, 22 filtre ve ayrıntılı renk ayarları
- **Efekt ve hareket:** 21 video efekti, ayar katmanı, 23 geçiş, giriş/çıkış ve döngü animasyonları
- **Metin:** hazır stiller, karaoke vurgusu, harf ve satır aralığı, emoji ve şekil çıkartmaları
- **Alt yazı:** otomatik alt yazı (aşağıya bak), liste halinde düzenleme, SRT/VTT içe aktarma, SRT dışa aktarma
- **Ses:** seslendirme kaydı, ses efektleri (yankı, telefon, robot vb.), 14 hazır efekt sesi, ritim bulma, yavaş açılma/kapanma, sesi ayırma
- **Akıllı ses araçları:** sessizlikleri kesme (alt yazılar da birlikte kayar), gürültü azaltma, ses düzeyini eşitleme
- **Proje:** birden çok proje, otomatik kayıt, geri al / yinele
- **Dışa aktarma:** MP4 (480p–4K, 24–60 fps), WAV ses, PNG kare

## Otomatik alt yazı

Alt yazı sekmesindeki **Otomatik alt yazı** düğmesi, Whisper large-v3-turbo modelini bu bilgisayarda, ekran kartında çalıştırır; ses hiçbir yere gönderilmez. İlk kullanımda yaklaşık 790 MB indirir (huggingface.co ve cdn.jsdelivr.net), dosyaların özetini doğrular ve uygulamanın deposunda saklar.

Edge siteye ulaşamıyorsa: `model-indir.html` sayfasını başka bir tarayıcıda aç, yedi dosyayı indir, sonra aynı pencerede **Dosyalardan yükle** ile seç.

Bu bilgisayarda model kuruldu ve denendi (RTX 3050): Windows'un Türkçe sentetik sesiyle üretilen 134 kelimede 2 hata; internet kapalıyken de çalıştı; 74 saniyelik ses yaklaşık 24 saniyede yazıya döküldü. Gerçek insan sesinde, gürültülü veya müzikli kayıtta hata daha fazla olur.

Not: Bu bilgisayarda Bitdefender, Edge'in huggingface.co bağlantısını kesiyordu. Dosyadan yükleme yolu gerçek dosyalarla denenmedi.

Lisanslar: model MIT (OpenAI Whisper), kütüphane Apache-2.0 (Hugging Face Transformers.js).

## Yeni araçlar nerede

| Araç | Yer |
|---|---|
| Hız eğrisi | Klibi seç → sağda **Hız** |
| Sessizlikleri kes, gürültü azalt, ses eşitle | Klibi seç → sağda **Ses** → Akıllı araçlar |
| Görüntü sabitleme | Video klibini seç → **Temel** sekmesinin altı |
| Hareket takibi | Yazı/çıkartmayı seç → **Konum** sekmesinin altı → noktayı seç |
| Ekran ve kamera kaydı | Soldaki **Medya** sekmesi |
| Arka plan silme | Video veya fotoğrafı seç → **Arka plan** sekmesi |

Bu araçlar yapay test videoları, üretilmiş sesler ve sahte kamerayla denendi; gerçek çekimlerde sonuç görüntü ve ses kalitesine göre değişir.

- Sessizlik kesme, arkada müzik veya yüksek gürültü varsa boşluk bulamayabilir.
- Gürültü azaltma sürekli sesler (fan, uğultu, hışırtı) içindir; konuşma arasında hiç boşluk yoksa daha zayıf ve riskli çalışır.
- Hareket takibi, hedef kapanır, hızla döner veya çok büyüyüp küçülürse kaybedebilir.
- Sabitleme görüntüyü en çok %25 büyütür; hızlı sarsıntıyı tamamen gideremez.

## Arka plan silme

Klibi seçip **Arka plan** sekmesinde **Arka planı sil**e bas. Klip bir kez kare kare işlenir; sonrasında önizleme ve dışa aktarma hazır maskeyi kullanır. Her şey bu bilgisayarda çalışır, internet gerekmez (çalışma motoru otomatik alt yazıyla ortaktır; yoksa uygulama indirmeden önce sorar).

- **Şeffaf / Bulanık / Renk:** silinen yerde ne görüneceği. **Kenar** kaydırıcısı kişiyi biraz daraltır veya genişletir.
- Yalnızca **insanları** ayırır; eşya, hayvan veya ürün için uygun değildir.
- Hız (RTX 3050, 720p test videosu): 3 saniyelik video yaklaşık 9 saniyede işlendi, yani 1 dakikalık video için yaklaşık 3 dakika. Gerçek videolarda farklı olabilir.
- Yalnızca **yapay çizilmiş bir insan figürüyle** denendi; gerçek insan görüntüsüyle kalite ölçülmedi.
- Model: [Robust Video Matting](https://github.com/PeterL1n/RobustVideoMatting) (MobileNetV3), **GPL-3.0** lisanslı. Uygulamayı bu modelle birlikte başkalarına dağıtırsan GPL-3.0 koşulları geçerli olur. Motor: ONNX Runtime Web (MIT).
- Model GPL-3.0 lisanslı olduğundan depoda yoktur. Arka plan silmeyi kullanmak için bir kez `node model/hazirla.js` çalıştır: model resmi sürümden indirilir, özeti doğrulanır ve `model/matte-data.js` üretilir.

## Sınırlar

- Henüz olmayanlar: metinden sese, müzik ve şablon kitaplığı, bileşik klip, bulut ve telefon sürümü.
- Bazı dosyalar (ör. HEVC/H.265 kodlu MOV) tarayıcıda açılamayabilir.
- Ters oynatma yeni bir video dosyası üretir; uzun kliplerde zaman alır.
- Efekt, yeşil ekran ve 4K zayıf bilgisayarlarda önizlemeyi yavaşlatabilir.
- Çok uzun videolarda ses işleme fazla bellek kullanır.

## Dosyalar

| Dosya | Görevi |
|---|---|
| `js/state.js` | Proje modeli, düzenleme işlemleri, geri al |
| `js/render.js` | Kare birleştirme, filtre, animasyon, geçiş |
| `js/fx.js` | Video efektleri, yeşil ekran, renk, maske, şekiller |
| `js/keyframes.js` | Anahtar kareler |
| `js/player.js` | Önizleme oynatma ve ses |
| `js/audio.js` | Ses efektleri, ritim bulma, mikrofon kaydı |
| `js/subtitles.js` | Alt yazılar |
| `js/stt.js` | Otomatik alt yazı (konuşma tanıma) |
| `js/speed.js` | Hız eğrisi ve zaman dönüşümü |
| `js/smart.js` | Sessizlik kesme, gürültü azaltma, ses eşitleme |
| `js/motion.js` | Hareket takibi ve görüntü sabitleme |
| `js/capture.js` | Ekran ve kamera kaydı |
| `js/matte.js`, `model/` | Arka plan silme ve modeli |
| `js/mobile.js` | Telefon görünümü |
| `js/auto.js` | Otomatik montaj, otomatik kadraj, müzik kısma |
| `js/enhance.js` | Akıllı renk ve video kalitesi |
| `js/create.js` | Kapatma, çizim, şablonlar, kapak |
| `paket/` | APK ve web paketi derleme dosyaları |
| `js/tools.js` | Kare dondurma, ters oynatma |
| `js/projects.js` | Projeler |
| `js/timeline.js` | Zaman çizelgesi |
| `js/export.js`, `js/mp4.js` | Dışa aktarma |
| `masaustu/Program.cs` | Windows uygulaması (pencere ve yerel sunucu) |

## Google Play paketi

```powershell
powershell -ExecutionPolicy Bypass -File paket\derle-apk.ps1 -Surum 4 -Magaza
```

- `-Surum` her yüklemede bir artmalıdır (Play aynı sürüm numarasını iki kez kabul etmez).
- Çıktı: `KurguStudyo.apk` (kendi dağıtımın için, hata ayıklama anahtarıyla imzalı) ve `KurguStudyo.aab` (Play'e yüklenecek).
- Hedef sürüm Android 16 (API 36). Android 15+ cihazlarda uygulama tam ekrana çizilir; boşluklar `MainActivity.java` içinde ayarlanır.
- Yayın anahtarı `paket/anahtar/` klasöründe ilk çalıştırmada üretilir. **Bu klasörü yedekle ve kimseyle paylaşma.** Kaybedilirse Play'de güncelleme yüklenemez (Play Console'dan anahtar sıfırlama istenebilir).
- AAB'yi üretmek için Gradle gerekmez; bundletool, Android Studio'nun Gradle önbelleğinden kullanılır.
- `magaza/` klasöründe gizlilik politikası, mağaza metinleri, simge, tanıtım görseli ve ekran görüntüleri bulunur.
