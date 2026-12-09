const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {chromium} = require('node:module').createRequire(path.join(process.cwd(),'package.json'))('playwright-core');
const [output, ...films] = process.argv.slice(2);
if (!output || !films.length) throw Error('Supply an output directory and one or more local MP4 paths.');
fs.mkdirSync(output,{recursive:true});
(async () => {
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',ignoreDefaultArgs:['--mute-audio'],args:['--autoplay-policy=no-user-gesture-required','--disable-renderer-backgrounding','--disable-background-timer-throttling']});
 try {
  async function watch(file) {
   const bytes=fs.readFileSync(file),sha256=crypto.createHash('sha256').update(bytes).digest('hex'), id=path.basename(file,'.mp4'),page=await browser.newPage();
   try {
    await page.route('https://review.test/**',route=>new URL(route.request().url()).pathname==='/movie.mp4'?route.fulfill({body:bytes,contentType:'video/mp4'}):route.fulfill({body:'<video playsinline controls src="/movie.mp4"></video>',contentType:'text/html'}));
    await page.goto('https://review.test/',{waitUntil:'domcontentloaded'});
    const info=await page.locator('video').evaluate(async v=>{
     const ac=new AudioContext();await ac.resume();v.muted=false;v.volume=1;
     const src=ac.createMediaElementSource(v),meter=ac.createAnalyser(),volume=ac.createGain();meter.fftSize=2048;volume.gain.value=.035;src.connect(meter);meter.connect(volume);volume.connect(ac.destination);
     const frame=new Float32Array(meter.fftSize),bins=[];let samples=0;
     const timer=setInterval(()=>{meter.getFloatTimeDomainData(frame);const bin=Math.floor(v.currentTime/5);let peak=0;for(const x of frame)peak=Math.max(peak,Math.abs(x));bins[bin]=Math.max(bins[bin]||0,peak);samples++},100);
     const ended=new Promise((yes,no)=>{v.onended=yes;v.onerror=()=>no(Error('Media playback error'));setTimeout(()=>no(Error('Playback did not complete')),100000)});
     await v.play();await ended;clearInterval(timer);const frames=v.getVideoPlaybackQuality().totalVideoFrames;const state=ac.state;await ac.close();
     return {duration:v.duration,end:v.currentTime,muted:v.muted,outputGain:.035,audioContext:state,audioBytes:v.webkitAudioDecodedByteCount,frames,samples,peakPerFiveSeconds:bins.slice(0,12)};
    });
    if(info.muted||info.audioContext!=='running'||info.end<59.9||info.frames<1300||info.audioBytes<10000||info.peakPerFiveSeconds.length!==12||info.peakPerFiveSeconds.some((x,i)=>!(x>.0001)&&!(id==='first-cut'&&[8,10].includes(i))))throw Error('Sound or picture absent during '+id+': '+JSON.stringify(info));
    fs.writeFileSync(path.join(output,id+'-'+sha256.slice(0,12)+'.json'),JSON.stringify({id,sha256,...info},null,2)+'\n');console.log('Played with measured audio',id);
   } finally { await page.close(); }
  }
  const pending=[...films];await Promise.all(Array.from({length:Math.min(3,pending.length)},async()=>{while(pending.length)await watch(pending.shift())}));
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
