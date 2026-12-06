"""Select gallery thumbnails from the actual edited video while keeping player posters at the opening performance."""
from pathlib import Path
import io,json,os,subprocess
from PIL import Image,ImageOps

root = Path(__file__).resolve().parents[2] / 'public/performances'
out = root / 'thumbnails'
out.mkdir(exist_ok=True)
ffmpeg = os.environ.get('FFMPEG', 'ffmpeg')
cuts = {
    'one-hand': 9.5, 'first-cut': 5.8, 'loud-soft': 8.8, 'last-ferry': 8.8,
    'launch-day': 9.6, 'clay-foot': 9.6, 'negative-space': 10, 'drum-pocket': 9,
    'turntable': 7.65, 'witness': 10, 'taste-test': 9, 'dirty-audio': 7.7,
    'night-shift': 9.5, 'shape-motion': 6.9, 'studio-tour': 10, 'small-print': 9.5,
    'sound-map': 8.6, 'handoff': 9.6, 'offcut': 10.5, 'open-door': 8.1,
    'loop-point': 9.5, 'prototype': 7.9, 'colour-pass': 8.5, 'closing-time': 9.5,
}
def frame(path, time):
    data = subprocess.check_output([ffmpeg,'-v','error','-ss',str(time),'-i',str(path),'-frames:v','1','-c:v','mjpeg','-f','image2pipe','-'])
    return Image.open(io.BytesIO(data)).convert('RGB')

for film in sorted((root / 'films').glob('*.mp4')):
    slug = film.stem
    if slug in ('late-order', 'soup-ticket'):
        tile = Image.new('RGB',(480,288))
        for side,t in enumerate((2.3,7.8)):
            half = ImageOps.fit(frame(film,t),(240,288),centering=(.5,.32))
            tile.paste(half,(side*240,0))
    else:
        img = frame(film,cuts.get(slug,2.6))
        tile = ImageOps.fit(img,(480,288),centering=(.5,.42 if slug in cuts else .29))
    tile.save(out / (slug+'.jpg'),quality=86,optimize=True)
