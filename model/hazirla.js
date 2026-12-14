'use strict';
/* model/matte-data.js dosyasını üretir (arka plan silme için gerekli).
   Robust Video Matting modeli GPL-3.0 lisanslı olduğundan depoya konmaz; bu betik
   resmi sürümden indirir, SHA-256 özetini doğrular ve gömülü dosyayı yazar.
   Kullanım:  node model/hazirla.js */
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');

const DIR = __dirname;
const FILES = {
  ort: {
    file: path.join(DIR, 'ort', 'ort.webgpu.bundle.min.mjs'),
    sha256: '7c93a51e9906b246af505bbfbfa4e5806ebe70a081ab0ca0d34e1180293f4f8d'
  },
  model: {
    file: path.join(DIR, 'rvm', 'rvm_mobilenetv3_fp16.onnx'),
    url: 'https://github.com/PeterL1n/RobustVideoMatting/releases/download/v1.0.0/rvm_mobilenetv3_fp16.onnx',
    sha256: '6a0d5ce6cc17702613be548559879b4521ed424cfe14ddc48d1acaa44d616f64'
  }
};

const download = (url, dest, hops = 5) => new Promise((resolve, reject) => {
  https.get(url, { headers: { 'User-Agent': 'kurgu-studyo-model-setup' } }, res => {
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops > 0) {
      res.resume();
      return resolve(download(new URL(res.headers.location, url).href, dest, hops - 1));
    }
    if (res.statusCode !== 200) { res.resume(); return reject(new Error(`${url}: HTTP ${res.statusCode}`)); }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const out = fs.createWriteStream(dest + '.part');
    res.pipe(out);
    out.on('finish', () => out.close(() => { fs.renameSync(dest + '.part', dest); resolve(); }));
    out.on('error', reject);
  }).on('error', reject);
});

(async () => {
  const data = {};
  for (const [name, spec] of Object.entries(FILES)) {
    if (!fs.existsSync(spec.file)) {
      if (!spec.url) throw new Error(`Eksik dosya: ${spec.file}`);
      console.log(`İndiriliyor: ${spec.url}`);
      await download(spec.url, spec.file);
    }
    const bytes = fs.readFileSync(spec.file);
    const digest = crypto.createHash('sha256').update(bytes).digest('hex');
    if (digest !== spec.sha256) throw new Error(`${path.basename(spec.file)} özeti uyuşmuyor (${digest}).`);
    data[name] = bytes.toString('base64');
  }
  const header = `'use strict';
/* Bu dosya üretilmiştir; elle düzenleme. Gömülü dosyalar:
   - rvm_mobilenetv3_fp16.onnx: Robust Video Matting v1.0.0, GPL-3.0, github.com/PeterL1n/RobustVideoMatting
   - ort.webgpu.bundle.min.mjs: ONNX Runtime Web, MIT, github.com/microsoft/onnxruntime */
`;
  const body = `App.matteData = {\n  ort: '${data.ort}',\n  model: '${data.model}'\n};\n`;
  const outFile = path.join(DIR, 'matte-data.js');
  fs.writeFileSync(outFile, header + body);
  console.log(`Hazır: ${outFile}`);
})().catch(err => { console.error(err.message); process.exit(1); });
