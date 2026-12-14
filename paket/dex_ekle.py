"""aapt2'nin ürettiği paketi baştan yazıp classes.dex ekler (başlıklar tutarlı kalsın diye)."""
import sys
import zipfile

source, dex, target = sys.argv[1:4]
with zipfile.ZipFile(source) as old, zipfile.ZipFile(target, "w") as new:
    for info in old.infolist():
        clean = zipfile.ZipInfo(info.filename, info.date_time)
        clean.compress_type = info.compress_type  # resources.arsc sıkıştırılmadan kalmalı
        new.writestr(clean, old.read(info))
    new.write(dex, "classes.dex", zipfile.ZIP_DEFLATED)
