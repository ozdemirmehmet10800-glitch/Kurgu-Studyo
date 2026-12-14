# claude.ai uzerindeki linkli surumun dosyalarini hazirlar: paket\cikti\link
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$out = Join-Path $PSScriptRoot 'cikti\link'
if (Test-Path $out) { Remove-Item -LiteralPath $out -Recurse -Force }
New-Item -ItemType Directory -Force $out | Out-Null

# Web arayuzu (model klasoru bilerek konmaz)
Copy-Item "$root\index.html" $out
Copy-Item "$root\css", "$root\js" $out -Recurse
Copy-Item "$PSScriptRoot\link\link.js" "$out\js\link.js"

$utf8 = New-Object System.Text.UTF8Encoding($false)
$page = [IO.File]::ReadAllText("$out\index.html", $utf8)
$app = '<script src="js/app.js"></script>'
$icon = '<link rel="icon" href="app.ico">'
if (-not ($page.Contains($app) -and $page.Contains($icon))) { throw 'index.html beklenen satirlari icermiyor' }
$page = $page.Replace($app, "<script src=`"js/link.js`"></script>`n  $app").Replace("  $icon`r`n", '').Replace("  $icon`n", '').Replace($icon, '')
[IO.File]::WriteAllText("$out\index.html", $page, $utf8)
Get-ChildItem $out -Recurse -File | ForEach-Object { $_.FullName.Substring($out.Length + 1).Replace('\', '/') }
