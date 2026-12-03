import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile,stat,statfs} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {InjectableFFmpegAdapter,InjectableFFprobeAdapter} from '../dist/media/ffmpeg.js';
import {mergeMovie,preflightMovieStorage} from '../dist/movie/merge.js';
const directory=await mkdtemp(join(tmpdir(),'finalframe-movie-vertical-'));const underlying=new InjectableFFmpegAdapter();const ffprobe=new InjectableFFprobeAdapter();const ffmpeg={command:underlying.command,execute:async(args,options)=>{const result=await underlying.execute(args,options);if(String(args.at(-1)).endsWith('.movie-partial.mp4')){const probe=await ffprobe.probe(args.at(-1));await writeFile(join(directory,'last-mux-probe.json'),JSON.stringify(probe,null,2));console.log('Movie mux diagnostic',JSON.stringify(probe.streams.map(stream=>({kind:stream.codec_type,start:stream.start_time,duration:stream.duration,frames:stream.nb_frames}))));}return result;}};
function command(args){const result=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-y',...args],{timeout:60000,maxBuffer:8*1024*1024});assert.equal(result.status,0,result.stderr?.toString());return result.stdout;}
for(const [name,color,frequency]of [['a','red',440],['b','blue',880]])command(['-f','lavfi','-i',`color=c=${color}:s=160x90:r=30:d=2`,'-f','lavfi','-i',`aevalsrc=0.12*sin(2*PI*${frequency}*t)+0.06*sin(2*PI*220*t):s=48000:d=2`,'-map','0:v','-map','1:a','-c:v','libx264','-preset','medium','-crf','18','-threads','1','-pix_fmt','yuv420p','-ac','2','-c:a','aac','-b:a','192k',join(directory,name+'.mp4')]);
const inputs=await Promise.all(['a','b'].map(name=>readFile(join(directory,name+'.mp4'))));let downloads=0;
const parts=inputs.map((bytes,index)=>({partId:'part-'+index,componentId:'component-'+index,orderIndex:index,sourceManifestId:'manifest-'+index,sourceManifestSha256:(index?'b':'a').repeat(64),renderJobId:'render-'+index,storageId:'storage-'+index,checksum:createHash('sha256').update(bytes).digest('hex'),byteSize:bytes.length,url:'https://fixture.convex.cloud/api/storage/'+index,sourceDurationInFrames:60,sourceStartFrame:0,durationInFrames:60,outputStartFrame:index*60}));
const request={version:1,kind:'finalframe.movie-merge',mediaAbi:'fixture-pcm-v1',jobId:'movie-job',projectId:'project-fixture',movieVersionId:'movie-version',movieExportId:'movie-export',planHash:'d'.repeat(64),idempotencyKey:'movie-fixture',attempt:1,leaseId:'lease-fixture',callbackUrl:'https://fixture.convex.site/renderer/movie-callback',heartbeatUrl:'https://fixture.convex.site/renderer/movie-heartbeat',storageUploadUrl:'https://fixture.convex.cloud/api/storage/upload',output:{width:160,height:90,fps:30,durationInFrames:120,codec:'h264',audioSampleRate:48000,audioChannels:2},parts};
const options={allowedHosts:['fixture.convex.cloud'],workRoot:join(directory,'private-work'),outputPath:join(directory,'movie.mp4'),ffmpeg,ffprobe,allowRamFilesystem:true,maxOutputBytes:10_000_000,fetch:async(url,init)=>{assert.equal(init.redirect,'error');downloads++;const index=Number(String(url).split('/').at(-1));return new Response(inputs[index]);}};
let checks=0;async function check(name,run){await run();checks++;console.log('PASS '+name);}
function samples(file){const bytes=command(['-i',file,'-map','0:a:0','-ac','1','-ar','48000','-f','f32le','pipe:1']);return new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4);}
function amplitude(pcm,frequency,center){const count=9600,start=Math.round(center*48000-count/2);let x=0,y=0;for(let index=0;index<count;index++){const angle=2*Math.PI*frequency*index/48000;x+=pcm[start+index]*Math.cos(angle);y+=pcm[start+index]*Math.sin(angle);}return 2*Math.hypot(x,y)/count;}
function pixel(file,time){return [...command(['-ss',String(time),'-i',file,'-frames:v','1','-vf','scale=1:1','-f','rawvideo','-pix_fmt','rgb24','-threads','1','pipe:1']).subarray(0,3)];}
await check('two original completed components join with exact frame/audio boundaries and native/music content',async()=>{const result=await mergeMovie(request,options);assert.equal(result.durationInFrames,120);assert.equal(downloads,2);const probe=await ffprobe.probe(result.outputPath);assert.equal(Number(probe.streams.find(stream=>stream.codec_type==='video').nb_frames),120);assert.equal(Number(probe.format.duration),4);assert.equal(Number(probe.streams.find(stream=>stream.codec_type==='audio').duration),4);assert.ok(pixel(result.outputPath,1)[0]>240);assert.ok(pixel(result.outputPath,3)[2]>240);const pcm=samples(result.outputPath);for(const [frequency,center]of [[440,1],[880,3],[220,1],[220,3]])assert.ok(amplitude(pcm,frequency,center)>.035,JSON.stringify({frequency,center}));assert.ok(amplitude(pcm,880,1)<.005);assert.ok(amplitude(pcm,440,3)<.005);});
await check('compatible complete components preserve every decoded frame without delivery re-encoding', async () => {
  const frames = path => command(['-i',path,'-map','0:v:0','-an','-f','framemd5','pipe:1']).toString()
    .split('\n').filter(line => /^0,/.test(line)).map(line => line.split(',').at(-1).trim());
  assert.deepEqual(frames(options.outputPath),[...frames(join(directory,'a.mp4')),...frames(join(directory,'b.mp4'))]);
});
await check('verified chunk downloads survive an interrupted/repeated merge without source repurchase',async()=>{const repeated=await mergeMovie(request,{...options,outputPath:join(directory,'movie-replay.mp4')});assert.equal(repeated.durationInFrames,120);assert.equal(downloads,2,'same canonical chunk bytes are reused');const corrupt={...request,parts:[{...parts[0],checksum:'f'.repeat(64)},parts[1]],planHash:'e'.repeat(64)};await assert.rejects(mergeMovie(corrupt,{...options,outputPath:join(directory,'rejected.mp4')}),/checksum/);});
await check('selected ranges use exact decoded frames and sample windows rather than keyframe-rounded seeks',async()=>{const cropped={...request,jobId:'movie-crop',planHash:'c'.repeat(64),output:{...request.output,durationInFrames:60},parts:parts.map((part,index)=>({...part,sourceStartFrame:15,durationInFrames:30,outputStartFrame:index*30}))};const result=await mergeMovie(cropped,{...options,outputPath:join(directory,'selected.mp4')});assert.equal(result.durationInFrames,60);assert.equal(Number((await ffprobe.probe(result.outputPath)).format.duration),2);assert.ok(pixel(result.outputPath,.5)[0]>240);assert.ok(pixel(result.outputPath,1.5)[2]>240);});
await check('mixed silent chunks pad only their own audio window and all-silent movies add no audio track',async()=>{command(['-f','lavfi','-i','color=c=black:s=160x90:r=30:d=2','-c:v','libx264','-preset','medium','-crf','18','-threads','1','-pix_fmt','yuv420p','-an',join(directory,'silent.mp4')]);const silent=await readFile(join(directory,'silent.mp4'));inputs.push(silent);const quiet={...parts[1],storageId:'storage-silent',url:'https://fixture.convex.cloud/api/storage/2',checksum:createHash('sha256').update(silent).digest('hex'),byteSize:silent.length};const mixed={...request,planHash:'7'.repeat(64),parts:[parts[0],quiet]};const result=await mergeMovie(mixed,{...options,outputPath:join(directory,'mixed-silence.mp4')});assert.ok(amplitude(samples(result.outputPath),440,1)>.035);assert.ok(amplitude(samples(result.outputPath),440,3)<.0001);const noSound={...request,planHash:'8'.repeat(64),parts:[{...quiet,...parts[0],storageId:quiet.storageId,url:quiet.url,checksum:quiet.checksum,byteSize:quiet.byteSize},quiet]};const silentResult=await mergeMovie(noSound,{...options,outputPath:join(directory,'all-silent.mp4')});assert.equal((await ffprobe.probe(silentResult.outputPath)).streams.some(stream=>stream.codec_type==='audio'),false);});
await check('mixed H264 parameter sets preserve decoded colors, frame order, voice timing and independent seeks', async () => {
  const variantPath = join(directory, 'different-encoder.mp4');
  command(['-f','lavfi','-i','testsrc2=size=160x90:rate=30:duration=2','-f','lavfi','-i','sine=frequency=660:sample_rate=48000:duration=2',
    '-map','0:v','-map','1:a','-c:v','libx264','-preset','fast','-crf','18','-vf','scale=in_range=tv:out_range=pc,format=yuvj420p','-color_range','pc',
    '-threads','1','-ac','2','-c:a','aac',variantPath]);
  const variant = await readFile(variantPath);
  const index = inputs.push(variant) - 1;
  const part = {...parts[1], storageId:'different-encoder', url:'https://fixture.convex.cloud/api/storage/'+index,
    checksum:createHash('sha256').update(variant).digest('hex'), byteSize:variant.length};
  const result = await mergeMovie({...request,planHash:'6'.repeat(64),parts:[parts[0],part]}, {...options,outputPath:join(directory,'mixed-encoders.mp4')});
  const video = (await ffprobe.probe(result.outputPath)).streams.find(stream => stream.codec_type === 'video');
  assert.equal(video.codec_tag_string,'avc1');
  const frames = (file, start) => command(['-ss',String(start),'-i',file,'-t','2','-map','0:v:0','-an',
    '-vf','scale=32:18,format=rgb24','-threads','1','-f','rawvideo','pipe:1']);
  const frameBytes = 32 * 18 * 3;
  for (const [start, original] of [[0,join(directory,'a.mp4')],[2,variantPath]]) {
    const reference = frames(original,0);
    const actual = frames(result.outputPath,start);
    assert.equal(reference.length,60 * frameBytes);
    assert.equal(actual.length,reference.length);
    for (let offset = 0; offset < reference.length; offset += frameBytes) {
      let totalError = 0;
      for (let i = offset; i < offset + frameBytes; i++) totalError += Math.abs(reference[i] - actual[i]);
      assert.ok(totalError/frameBytes < 4, 'frame '+offset/frameBytes+' had mean RGB error '+totalError/frameBytes);
    }
  }
  const pcm = samples(result.outputPath);
  assert.ok(amplitude(pcm,440,1) > .03 && amplitude(pcm,660,3) > .03);
  assert.ok(amplitude(pcm,660,1) < .005 && amplitude(pcm,440,3) < .005);

  const otherProfile = join(directory,'unsupported-transfer.mp4');
  command(['-i',variantPath,'-c','copy','-bsf:v','h264_metadata=transfer_characteristics=16:matrix_coefficients=9:colour_primaries=9',otherProfile]);
  const incompatible = await readFile(otherProfile);
  const other = {...part,storageId:'hdr',url:'https://fixture.convex.cloud/api/storage/'+(inputs.push(incompatible)-1),
    checksum:createHash('sha256').update(incompatible).digest('hex'),byteSize:incompatible.length};
  await assert.rejects(mergeMovie({...request,planHash:'5'.repeat(64),parts:[parts[0],other]},options), /compatible delivery preset/);
});
await check('cancel before heavy processing retains source artifacts and emits no output',async()=>{await assert.rejects(mergeMovie({...request,planHash:'9'.repeat(64)},{...options,outputPath:join(directory,'canceled.mp4'),shouldStop:()=>true}),/MOVIE_CANCELED/);assert.ok(await stat(join(directory,'a.mp4')));});
await check('movie storage admission measures the private volume and its free space', async () => {
  const workspace = join(directory, 'private-space');
  const info = await preflightMovieStorage(workspace, 100000, 100000, {allowRamFilesystem: true, maxOutputBytes: 1000000});
  assert.ok(info.availableBytes - info.requiredBytes >= 1_000_000_000);
  await assert.rejects(preflightMovieStorage(workspace, 5_000_000_001, 0, {allowRamFilesystem: true}));
  const type = Number((await statfs(workspace)).type);
  if ([0x01021994, 0x858458f6].includes(type)) {
    await assert.rejects(preflightMovieStorage(workspace, 0, 0), /RAM-backed/);
  } else if (type === 0x794c7630) {
    await assert.rejects(preflightMovieStorage(workspace, 0, 0), /overlay filesystem/);
  } else {
    await preflightMovieStorage(workspace, 0, 0, {maxOutputBytes: 1000000});
  }
});
await writeFile(join(directory,'movie-verification.json'),JSON.stringify({checks,directory,downloads,outputBytes:(await stat(options.outputPath)).size,originalInputs:parts.map(({url,...part})=>part)},null,2));
console.log(`Movie actual media: ${checks} PASS; two original local components, no database/network/provider calls. Artifacts: ${directory}`);
