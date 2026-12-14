# Android uygulamasini (KurguStudyo.apk) derler. Gradle veya internet gerekmez;
# Android Studio'nun SDK'si, Java'si ve standart hata ayiklama anahtari kullanilir.
param([int]$Surum = 1, [switch]$Magaza)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$app = Join-Path $PSScriptRoot 'android'
$build = Join-Path $PSScriptRoot 'cikti\android'
$sdk = "$env:LOCALAPPDATA\Android\Sdk"
$tools = (Get-ChildItem "$sdk\build-tools" -Directory | Sort-Object { [version]$_.Name } | Select-Object -Last 1).FullName
# Play, yeni uygulamalarin Android 16'yi (API 36) hedeflemesini ister; derleme icin kurulu en yeni platform kullanilir
$platform = (Get-ChildItem "$sdk\platforms" -Directory | Where-Object { $_.Name -match '^android-(\d+)' -and [int]$Matches[1] -ge 36 } | Sort-Object { [int]($_.Name -replace '^android-(\d+).*', '$1') } | Select-Object -Last 1 | ForEach-Object { "$($_.FullName)\android.jar" })
$hedef = 36
$jdk = "$env:ProgramFiles\Android\Android Studio\jbr"
$key = "$env:USERPROFILE\.android\debug.keystore"
foreach ($need in $tools, $platform, "$jdk\bin\javac.exe", $key) { if (-not (Test-Path $need)) { throw "Bulunamadi: $need" } }
$env:JAVA_HOME = $jdk

function Invoke-Step($name, $block) { & $block; if ($LASTEXITCODE -ne 0) { throw "$name basarisiz ($LASTEXITCODE)" } }

if (Test-Path $build) { Remove-Item -LiteralPath $build -Recurse -Force }
$www = "$build\assets\www"
New-Item -ItemType Directory -Force $www, "$build\classes", "$build\dex" | Out-Null

# Web arayuzu (model klasoru bilerek konmaz)
Copy-Item "$root\index.html", "$root\app.ico" $www
Copy-Item "$root\css", "$root\js" $www -Recurse
Copy-Item "$app\android.js" "$www\js\android.js"
$utf8 = New-Object System.Text.UTF8Encoding($false)
$page = [IO.File]::ReadAllText("$www\index.html", $utf8)
$marker = '<script src="js/app.js"></script>'
if (-not $page.Contains($marker)) { throw 'index.html icinde app.js satiri bulunamadi' }
$page = $page.Replace($marker, "<script src=`"js/android.js`"></script>`n  $marker")
[IO.File]::WriteAllText("$www\index.html", $page, $utf8)

Invoke-Step 'kaynak derleme' { & "$tools\aapt2.exe" compile --dir "$app\res" -o "$build\res.zip" }
Invoke-Step 'paketleme' { & "$tools\aapt2.exe" link -o "$build\unsigned.apk" -I $platform --manifest "$app\AndroidManifest.xml" -A "$build\assets" --min-sdk-version 29 --target-sdk-version $hedef --version-code $Surum --version-name "1.$Surum" "$build\res.zip" }
$sources = (Get-ChildItem "$app\src" -Recurse -Filter *.java).FullName
Invoke-Step 'java' { & "$jdk\bin\javac.exe" -nowarn -Xlint:-options -encoding utf-8 -source 8 -target 8 -classpath $platform -d "$build\classes" $sources }
$classes = (Get-ChildItem "$build\classes" -Recurse -Filter *.class).FullName
Invoke-Step 'dex' { & "$tools\d8.bat" --lib $platform --min-api 29 --output "$build\dex" $classes }
Invoke-Step 'dex ekleme' { python -I "$PSScriptRoot\dex_ekle.py" "$build\unsigned.apk" "$build\dex\classes.dex" "$build\full.apk" }
Invoke-Step 'hizalama' { & "$tools\zipalign.exe" -f 4 "$build\full.apk" "$build\aligned.apk" }
# "android" parolasi, Android'in herkesce bilinen standart hata ayiklama anahtarina aittir
Invoke-Step 'imzalama' { & "$tools\apksigner.bat" sign --ks $key --ks-pass pass:android --key-pass pass:android --v4-signing-enabled false --out "$root\KurguStudyo.apk" "$build\aligned.apk" }
Invoke-Step 'imza denetimi' { & "$tools\apksigner.bat" verify "$root\KurguStudyo.apk" }
"Hazir: $root\KurguStudyo.apk ($([Math]::Round((Get-Item "$root\KurguStudyo.apk").Length / 1KB)) KB)"

if ($Magaza) {
  # ---- Google Play icin AAB (yayin anahtariyla imzali) ----
  $keyDir = Join-Path $PSScriptRoot 'anahtar'
  $store = "$keyDir\yukleme-anahtari.jks"
  $info = "$keyDir\anahtar-bilgisi.txt"
  if (-not (Test-Path $store)) {
    New-Item -ItemType Directory -Force $keyDir | Out-Null
    $chars = [char[]]('abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789')
    $pass = -join (1..28 | ForEach-Object { $chars | Get-Random })
    Invoke-Step 'anahtar uretme' { & "$jdk\bin\keytool.exe" -genkeypair -v -keystore $store -alias kurgu -keyalg RSA -keysize 4096 -validity 10950 -storepass $pass -keypass $pass -dname 'CN=Kurgu Studyo, O=Kurgu Studyo' }
    "Anahtar dosyasi: yukleme-anahtari.jks`r`nTakma ad (alias): kurgu`r`nParola (anahtar ve depo ayni): $pass`r`n`r`nBu iki dosyayi (jks + bu metin) guvenli bir yere yedekle. Kaybedersen Play'de guncelleme yukleyemezsin." | Set-Content -Encoding utf8 $info
  }
  $pass = ((Get-Content $info | Where-Object { $_ -like 'Parola*' }) -split ': ', 2)[1].Trim()

  Invoke-Step 'proto paketleme' { & "$tools\aapt2.exe" link --proto-format -o "$build\proto.apk" -I $platform --manifest "$app\AndroidManifest.xml" -A "$build\assets" --min-sdk-version 29 --target-sdk-version $hedef --version-code $Surum --version-name "1.$Surum" --auto-add-overlay "$build\res.zip" }
  Invoke-Step 'modul' { python -I "$PSScriptRoot\aab_modul.py" "$build\proto.apk" "$build\dex\classes.dex" "$build\base.zip" }
  $cache = "$env:USERPROFILE\.gradle\caches\modules-2\files-2.1"
  $libs = 'bundletool', 'protobuf-java', 'guava', 'failureaccess', 'gson', 'bcprov-jdk18on', 'bcpkix-jdk18on', 'jimfs', 'dagger', 'javax.inject', 'aapt2-proto', 'apksig', 'zipflinger', 'jsr305', 'checker-qual', 'error_prone_annotations', 'jaxb-runtime'
  $cp = foreach ($lib in $libs) { (Get-ChildItem $cache -Recurse -Filter "$lib-*.jar" | Where-Object { $_.Name -notmatch 'sources|javadoc' -and $_.Name -match "^$([regex]::Escape($lib))-\d" } | Select-Object -Last 1).FullName }
  $cp = ($cp | Where-Object { $_ }) -join ';'
  $aab = "$root\KurguStudyo.aab"
  if (Test-Path $aab) { Remove-Item -LiteralPath $aab -Force }
  Invoke-Step 'aab' { & "$jdk\bin\java.exe" -cp $cp com.android.tools.build.bundletool.BundleToolMain build-bundle "--modules=$build\base.zip" "--output=$aab" }
  Invoke-Step 'aab imza' { & "$jdk\bin\jarsigner.exe" -keystore $store -storepass $pass -sigalg SHA256withRSA -digestalg SHA256 $aab kurgu }
  "Play paketi hazir: $aab ($([Math]::Round((Get-Item $aab).Length / 1KB)) KB)"
}
