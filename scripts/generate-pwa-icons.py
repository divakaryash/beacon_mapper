"""Resize the approved PWA artwork using macOS's built-in image utility."""
from pathlib import Path
import shutil
import subprocess


if __name__ == '__main__':
    root = Path(__file__).resolve().parents[1]
    source = root / 'assets' / 'pwa-icon-source.png'
    folder = root / 'public' / 'icons'
    sips = shutil.which('sips')
    if not sips:
        raise SystemExit('Regenerate icons on macOS using sips; generated PNGs are already included for deployment.')
    folder.mkdir(parents=True, exist_ok=True)
    for size, filename in [(180, 'apple-touch-icon-atom.png'), (192, 'atom-192.png'), (512, 'atom-512.png')]:
        subprocess.run(
            [sips, '--resampleHeightWidth', str(size), str(size), str(source), '--out', str(folder / filename)],
            check=True, capture_output=True,
        )
    shutil.copyfile(folder / 'atom-512.png', folder / 'atom-maskable-512.png')
