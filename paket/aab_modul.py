"""aapt2'nin 'proto' biçiminde ürettiği paketi AAB modülüne (base.zip) çevirir:
manifest/ klasörü, dex/ klasörü ve resources.pb bundletool'un beklediği yerlere konur."""
import sys
import zipfile

source, dex, target = sys.argv[1:4]
with zipfile.ZipFile(source) as old, zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as new:
    for info in old.infolist():
        if info.is_dir():
            continue
        name = "manifest/AndroidManifest.xml" if info.filename == "AndroidManifest.xml" else info.filename
        new.writestr(name, old.read(info))
    new.write(dex, "dex/classes.dex")
