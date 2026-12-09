"""Verify that each promoted file is byte-identical to the master reviewed with audio."""
import hashlib,json,re
from pathlib import Path
here=Path(__file__).resolve().parent
media=here.parents[2]/'public/performances/remasters'
catalog=json.loads((here/'catalog.json').read_text())
queue=json.loads((here/'review-queue.json').read_text())
assert len(set(queue))==len(queue)
for slug,r in catalog.items():
    assert slug in queue and re.fullmatch(r'[0-9a-f]{12}',r['revision']),slug
    folder=media/slug/r['revision']
    actual=hashlib.sha256((folder/'films.mp4').read_bytes()).hexdigest()
    evidence=json.loads((here/'evidence'/f'{slug}.json').read_text())
    report,play=evidence['audiovisualReview'],evidence['playback']
    assert actual==play['sha256']==report['sha256'] and actual.startswith(r['revision']),slug
    assert report['verdict']=='PASS' and report['audio'] and report['observations'],slug
    assert not play['muted'] and play['audioBytes']>0 and play['frames']>0,slug
    assert abs(play['end']-r['seconds'])<0.2 and abs(play['duration']-r['seconds'])<0.2,slug
    if 'audioOutput' in evidence:
        output=evidence['audioOutput']
        assert output['sha256']==actual and not output['muted'] and output['audioContext']=='running',slug
        assert output['audioBytes']>0 and output['outputGain']>0 and abs(output['end']-r['seconds'])<0.2,slug
        assert len(output['peakPerFiveSeconds'])==12 and output['samples']>=400,slug
        for index,peak in enumerate(output['peakPerFiveSeconds']):
            # The cut-timing lesson deliberately leaves its two example passages silent.
            assert peak>0.0001 or (slug=='first-cut' and index in (8,10)),(slug,index)
    if play.get('captionSha256'):
        assert hashlib.sha256((folder/'captions.vtt').read_bytes()).hexdigest()==play['captionSha256'],slug
    assert play['cues']>0 and r['transcript'].strip() and r['credits'],slug
    for name in ['captions.vtt','posters.jpg','thumbnails.jpg']:
        assert (folder/name).stat().st_size>0,slug
print(f'{len(catalog)} gallery replacements verified')
