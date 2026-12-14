# Chrome'dan acilip ana ekrana kurulabilen web paketini hazirlar: ..\yayin klasoru ve ..\yayin.zip
# Hicbir sey internete gonderilmez; yayinlamak icin klasoru bir https adresine yuklemek gerekir.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$web = Join-Path $PSScriptRoot 'web'
$out = Join-Path $root 'yayin'
if (Test-Path $out) { Remove-Item -LiteralPath $out -Recurse -Force }
New-Item -ItemType Directory -Force $out | Out-Null

# Web arayuzu (model klasoru bilerek konmaz)
Copy-Item "$root\index.html", "$root\app.ico" $out
Copy-Item "$root\css", "$root\js" $out -Recurse
Copy-Item "$web\web.js" "$out\js\web.js"
Copy-Item "$web\manifest.webmanifest", "$web\icon-192.png", "$web\icon-512.png", "$web\icon-maskable.png" $out

$utf8 = New-Object System.Text.UTF8Encoding($false)
$page = [IO.File]::ReadAllText("$out\index.html", $utf8)
$app = '<script src="js/app.js"></script>'
$head = '<link rel="stylesheet" href="css/style.css">'
if (-not ($page.Contains($app) -and $page.Contains($head))) { throw 'index.html beklenen satirlari icermiyor' }
$page = $page.Replace($app, "<script src=`"js/web.js`"></script>`n  $app")
$page = $page.Replace($head, "$head`n  <link rel=`"manifest`" href=`"manifest.webmanifest`">`n  <link rel=`"apple-touch-icon`" href=`"icon-192.png`">`n  <meta name=`"theme-color`" content=`"#151518`">`n  <meta name=`"mobile-web-app-capable`" content=`"yes`">")
[IO.File]::WriteAllText("$out\index.html", $page, $utf8)

# Cevrimdisi calisma: butun dosyalar ilk acilista saklanir; icerik degisirse surum de degisir
$files = Get-ChildItem $out -Recurse -File | Sort-Object FullName
$list = @('./') + ($files | ForEach-Object { $_.FullName.Substring($out.Length + 1).Replace('\', '/') })
$hashes = ($files | ForEach-Object { (Get-FileHash $_.FullName -Algorithm SHA256).Hash }) -join ''
$sha = [Security.Cryptography.SHA256]::Create()
$version = -join ($sha.ComputeHash($utf8.GetBytes($hashes))[0..5] | ForEach-Object { $_.ToString('x2') })
$worker = [IO.File]::ReadAllText("$web\sw.js", $utf8)
$json = '[' + (($list | ForEach-Object { "'$_'" }) -join ', ') + ']'
[IO.File]::WriteAllText("$out\sw.js", $worker.Replace('__VERSION__', $version).Replace('__FILES__', $json), $utf8)

$zip = Join-Path $root 'yayin.zip'
if (Test-Path $zip) { Remove-Item -LiteralPath $zip -Force }
python -I -c "import shutil, sys; shutil.make_archive(sys.argv[1], 'zip', sys.argv[2])" (Join-Path $root 'yayin') $out
if ($LASTEXITCODE -ne 0) { throw 'zip olusturulamadi' }
"Hazir: $out ($($list.Count - 1) dosya, surum $version) ve $zip ($([Math]::Round((Get-Item $zip).Length / 1KB)) KB)"
