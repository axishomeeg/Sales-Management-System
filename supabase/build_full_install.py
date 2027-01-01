"""Regenerates full_install.sql from migrations/*.sql (run after editing any migration)."""
import re, glob, os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
parts = []
for f in sorted(glob.glob('migrations/*.sql')):
    t = open(f, encoding='utf8').read()
    t = re.sub(r'(?m)^\s*begin;\s*$', '', t)
    t = re.sub(r'(?m)^\s*commit;\s*$', '', t)
    t = re.sub(r"(?m)^notify pgrst, 'reload schema';\s*$", '', t)
    parts.append(f"-- ===== {os.path.basename(f)} =====\n" + t.strip() + "\n")
hdr = open('full_install.sql', encoding='utf8').read().split('begin;')[0] + "begin;\n\n"
ftr = "\ncommit;\n\n-- make the API pick up new columns / tables / permissions immediately\nnotify pgrst, 'reload schema';\n"
open('full_install.sql', 'w', encoding='utf8').write(hdr + "\n".join(parts) + ftr)
print('full_install.sql regenerated')
