import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {mkdtemp,readFile,stat,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {Readable} from 'node:stream';
import {spawnSync} from 'node:child_process';
import {InjectableFFmpegAdapter,InjectableFFprobeAdapter} from '../dist/media/ffmpeg.js';
import {ChildProcessCommandRunner} from '../dist/media/command-runner.js';
import {mergeMovie,cleanupMovieWork} from '../dist/movie/merge.js';
const directory=await mkdtemp(join(tmpdir(),'finalframe-movie-thirty-minute-'));const runner=new ChildProcessCommandRunner();const durations=[];let commandCount=0;
const measure='import sys,subprocess,resource,time,json\nstart=time.monotonic()\nresult=subprocess.run(sys.argv[3:],timeout=float(sys.argv[2]))\nusage=resource.getrusage(resource.RUSAGE_CHILDREN)\nwith open(sys.argv[1],"w") as output: json.dump({"rssKiB":usage.ru_maxrss//1024 if sys.platform=="darwin" else usage.ru_maxrss,"seconds":time.monotonic()-start},output)\nsys.exit(result.returncode)';
const measuredRunner={run:async(command,args,options)=>{const report=join(directory,`resource-${++commandCount}.json`);const start=performance.now();const result=await runner.run('python3',['-c',measure,report,String(Math.max(1,(options?.timeoutMs??900000)/1000-1)),command,...args],options);const {rssKiB,seconds}=JSON.parse(await readFile(report,'utf8'));durations.push({command,rssKiB,seconds,observedSeconds:(performance.now()-start)/1000});return result;}};
const ffmpeg=new InjectableFFmpegAdapter({runner:measuredRunner});const ffprobe=new InjectableFFprobeAdapter();
const fps=24;const frames=60*fps;const palette=['red','blue','green','yellow','magenta','cyan'];const parts=[];const sources=[];const began=performance.now();
const sourceDirectory=process.env.FINALFRAME_MOVIE_FIXTURE_SOURCE_DIR?resolve(process.env.FINALFRAME_MOVIE_FIXTURE_SOURCE_DIR):directory;
for(let index=0;index<10;index++){
 const file=join(sourceDirectory,`original-minute-${String(index+1).padStart(2,'0')}.mp4`);const frequency=330+index*20;
 // Each minute has a unique position marker. A second marker moves halfway
 // through so swapped edges fail too. This needs no system fonts or fontconfig.
 const markers = [
   `drawbox=x=${5+index*14}:y=5:w=10:h=10:color=white:t=fill`,
   "drawbox=x=5:y=70:w=18:h=12:color=black:t=fill:enable='lt(t,30)'",
   "drawbox=x=137:y=70:w=18:h=12:color=black:t=fill:enable='gte(t,30)'",
 ].join(',');
 if(sourceDirectory===directory)await ffmpeg.execute(['-hide_banner','-loglevel','error','-y','-f','lavfi','-i',`color=c=${palette[index%palette.length]}:s=160x90:r=${fps}:d=60`,'-f','lavfi','-i',`aevalsrc=0.12*sin(2*PI*${frequency}*t)+0.04*sin(2*PI*220*t):s=48000:d=60`,'-map','0:v','-map','1:a','-vf',markers,'-c:v','libx264','-preset','medium','-crf','18','-threads','1','-filter_threads','1','-pix_fmt','yuv420p','-ac','2','-c:a','aac','-b:a','192k','-t','60',file],{timeoutMs:60000,maxOutputBytes:8192});
 const probe=await ffprobe.probe(file);assert.equal(Number(probe.format.duration),60);assert.equal(Number(probe.streams.find(stream=>stream.codec_type==='video').nb_frames),1440);
 const hash=createHash('sha256');for await(const chunk of createReadStream(file))hash.update(chunk);sources.push({file,frequency,checksum:hash.digest('hex'),byteSize:(await stat(file)).size});
}
for(let index=0;index<30;index++){const sourceIndex=index%10;const source=sources[sourceIndex];parts.push({partId:'minute-part-'+index,componentId:'minute-component-'+index,orderIndex:index,sourceManifestId:'minute-manifest-'+sourceIndex,sourceManifestSha256:createHash('sha256').update('original-canonical-v5-reference-'+sourceIndex).digest('hex'),renderJobId:'completed-render-'+sourceIndex,storageId:'original-storage-'+sourceIndex,checksum:source.checksum,byteSize:source.byteSize,url:'https://fixture.convex.cloud/api/storage/'+sourceIndex,sourceDurationInFrames:frames,sourceStartFrame:0,durationInFrames:frames,outputStartFrame:index*frames});}
console.log('Prepared ten original one-minute sources, reused as thirty occurrence-qualified components (three cycles).');
const request={version:1,kind:'finalframe.movie-merge',mediaAbi:'fixture-pcm-v1',jobId:'actual-thirty-minute',projectId:'original-local-fixtures',movieVersionId:'movie-thirty-minute-version',movieExportId:'movie-thirty-minute-export',planHash:'a'.repeat(64),idempotencyKey:'original-thirty-minute',attempt:1,leaseId:'original-thirty-minute-lease',callbackUrl:'https://fixture.convex.site/renderer/movie-callback',heartbeatUrl:'https://fixture.convex.site/renderer/movie-heartbeat',storageUploadUrl:'https://fixture.convex.cloud/api/storage/upload',output:{width:160,height:90,fps,durationInFrames:1800*fps,codec:'h264',audioSampleRate:48000,audioChannels:2},parts};
let downloads=0;const mergeBegan=performance.now();const result=await mergeMovie(request,{allowedHosts:['fixture.convex.cloud'],workRoot:join(directory,'private-work'),outputPath:join(directory,'actual-thirty-minute.mp4'),ffmpeg,ffprobe,allowRamFilesystem:true,maxOutputBytes:128*1024*1024,fetch:async(url,init)=>{assert.equal(init.redirect,'error');downloads++;const index=Number(String(url).split('/').at(-1));return new Response(Readable.toWeb(createReadStream(sources[index%10].file)),{headers:{'content-length':String(sources[index].byteSize)}});}});const mergeSeconds=(performance.now()-mergeBegan)/1000;
const probe=await ffprobe.probe(result.outputPath);assert.equal(Number(probe.format.duration),1800);assert.equal(Number(probe.streams.find(stream=>stream.codec_type==='video').duration),1800);assert.equal(Number(probe.streams.find(stream=>stream.codec_type==='audio').duration),1800);assert.ok(probe.streams.every(stream=>Number(stream.start_time)===0));assert.equal(Number(probe.streams.find(stream=>stream.codec_type==='video').nb_frames),43200);assert.equal(downloads,10);
function command(binary,args,maxBuffer=1024*1024){const result=spawnSync(binary,args,{timeout:900000,maxBuffer});assert.equal(result.status,0,result.stderr?.toString());return result.stdout;}
const counted=JSON.parse(command('ffprobe',['-v','error','-threads','1','-count_frames','-select_streams','v:0','-show_entries','stream=nb_read_frames','-of','json',result.outputPath]).toString());assert.equal(Number(counted.streams[0].nb_read_frames),43200,'actually decode/count the full thirty-minute picture');
function pixels(file,time){return command('ffmpeg',['-hide_banner','-loglevel','error','-ss',String(time),'-i',file,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','-threads','1','pipe:1']);}
function amplitude(bytes,frequency){const samples=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);let x=0,y=0;for(let at=0;at<samples.length;at++){const angle=2*Math.PI*frequency*at/48000;x+=samples[at]*Math.cos(angle);y+=samples[at]*Math.sin(angle);}return 2*Math.hypot(x,y)/samples.length;}
for(let index=0;index<30;index++){
 assert.deepEqual(pixels(result.outputPath,index*60+.25),pixels(sources[index%10].file,.25),'first picture of component '+index);assert.deepEqual(pixels(result.outputPath,(index+1)*60-.25),pixels(sources[index%10].file,59.75),'last picture of component '+index);
 const sound=command('ffmpeg',['-hide_banner','-loglevel','error','-ss',String(index*60+30),'-i',result.outputPath,'-t','0.2','-map','0:a:0','-ac','1','-ar','48000','-f','f32le','pipe:1']);assert.ok(amplitude(sound,sources[index%10].frequency)>.08,'native tone at minute '+index);assert.ok(amplitude(sound,220)>.025,'independent music at minute '+index);
}
await cleanupMovieWork(request,join(directory,'private-work'));
const report={fixtureOnly:true,paidCalls:0,databaseCalls:0,networkCalls:0,components:30,uniqueOriginalSources:10,reuseCycles:3,sourceDirectory,seconds:1800,fps,actualDecodedFrames:43200,downloads,outputBytes:(await stat(result.outputPath)).size,outputSha256:result.checksum,uniqueInputBytes:sources.reduce((sum,source)=>sum+source.byteSize,0),occurrenceInputBytes:parts.reduce((sum,part)=>sum+part.byteSize,0),mergeSeconds,totalSeconds:(performance.now()-began)/1000,nodeMaxRssKiB:process.resourceUsage().maxRSS,ffmpegPeakRssKiB:Math.max(...durations.map(value=>value.rssKiB)),ffmpegCpuThreads:1,canonicalPcmBytes:1800*48000*2*2,privateScratchRemoved:true,verification:result.verification,resources:durations};
await writeFile(join(directory,'thirty-minute-verification.json'),JSON.stringify(report,null,2));console.log('PASS actual thirty-minute frame count, all60 component-edge pixel checks, all30 native/music tone checks and exact stream timestamps.');console.log(JSON.stringify({directory,outputBytes:report.outputBytes,mergeSeconds,totalSeconds:report.totalSeconds,nodeMaxRssKiB:report.nodeMaxRssKiB,ffmpegPeakRssKiB:report.ffmpegPeakRssKiB}));
