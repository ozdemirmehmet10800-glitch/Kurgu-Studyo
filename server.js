'use strict';

/* Uygulamayı yalnızca bu bilgisayardan erişilebilen küçük bir sunucuyla açar */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const port = Number(process.env.PORT) || 5178;
const url = `http://localhost:${port}`;
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.ico': 'image/x-icon' };

const openBrowser = () => {
  if (process.argv.includes('--no-open')) return;
  const command = process.platform === 'win32' ? 'start ""' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  exec(`${command} "${url}"`);
};

http.createServer((req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, url).pathname); }
  catch { res.writeHead(400); return res.end(); }
  const file = path.join(__dirname, pathname === '/' ? 'index.html' : pathname);
  const relative = path.relative(__dirname, file);
  const type = types[path.extname(file)];
  if (relative.startsWith('..') || path.isAbsolute(relative) || !type) { res.writeHead(404); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-cache' });
    res.end(data);
  });
})
  .on('error', err => {
    if (err.code === 'EADDRINUSE') {
      console.log(`Port ${port} kullanımda; uygulama zaten açık olabilir: ${url}`);
      openBrowser();
    } else console.error(err.message);
  })
  .listen(port, '127.0.0.1', () => {
    console.log(`Kurgu Stüdyo çalışıyor: ${url}`);
    console.log('Kapatmak için bu pencereyi kapat.');
    openBrowser();
  });
