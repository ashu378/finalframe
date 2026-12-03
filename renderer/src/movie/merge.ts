import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { appendFile, lstat, mkdir, open, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { FFmpegAdapter, FFprobeAdapter, FFprobeResult } from '../media/ffmpeg.js';
import { ChildProcessCommandRunner } from '../media/command-runner.js';
import { assertProbeUrl } from '../media/remote-probe.js';
import { validateOutputProbe } from '../media/probe.js';
import type { RenderResult } from '../renderer.js';
import { assertMovieOutput, MOVIE_LIMITS, type MovieOutput } from './contracts.js';

export interface MovieMergePart { partId:string;componentId:string;orderIndex:number;sourceManifestId:string;sourceManifestSha256:string;renderJobId:string;storageId:string;checksum:string;byteSize:number;url:string;sourceDurationInFrames:number;sourceStartFrame:number;durationInFrames:number;outputStartFrame:number }
export interface MovieMergeRequest { version:1;kind:'finalframe.movie-merge';mediaAbi:string;jobId:string;projectId:string;movieVersionId:string;movieExportId:string;planHash:string;idempotencyKey:string;attempt:number;leaseId:string;callbackUrl:string;heartbeatUrl:string;storageUploadUrl:string;output:MovieOutput&{durationInFrames:number};parts:MovieMergePart[] }
export function movieArtifactId(request:Pick<MovieMergeRequest,'movieVersionId'|'movieExportId'|'planHash'>){return `movie:${request.movieVersionId}:${request.movieExportId}:${request.planHash}`;}
export async function cleanupMovieWork(request:Pick<MovieMergeRequest,'projectId'|'planHash'>,workRoot:string){if(!/^[a-f0-9]{64}$/.test(request.planHash))throw new Error('Invalid movie work identity.');const key=createHash('sha256').update(request.projectId+':'+request.planHash).digest('hex');await rm(join(workRoot,key),{recursive:true,force:true});}
export function assertMovieMergeRequest(value:unknown,allowedHosts:readonly string[]):MovieMergeRequest{
  if(!value||typeof value!=='object'||Array.isArray(value)||new TextEncoder().encode(JSON.stringify(value)).length>384*1024)throw new Error('Invalid bounded movie merge request.');const request=value as MovieMergeRequest;
  assertMovieOutput(request.output);
  for(const field of ['jobId','projectId','movieVersionId','movieExportId','leaseId','idempotencyKey'] as const)if(typeof request[field]!=='string'||!/^[a-zA-Z0-9:._-]{1,200}$/.test(request[field]))throw new Error('Movie merge identity is invalid.');
  if(typeof request.mediaAbi!=='string'||!/^[a-zA-Z0-9._-]{1,128}$/.test(request.mediaAbi)||request.version!==1||request.kind!=='finalframe.movie-merge'||!/^[a-f0-9]{64}$/.test(request.planHash)||!Number.isInteger(request.attempt)||request.attempt<1||request.attempt>3||!Number.isSafeInteger(request.output.durationInFrames)||request.output.durationInFrames<1||request.output.durationInFrames>1800*request.output.fps||!Array.isArray(request.parts)||!request.parts.length||request.parts.length>MOVIE_LIMITS.maxParts)throw new Error('Movie merge exceeds its contract.');
  let offset=0;let bytes=0;const seen=new Set<string>();
  for(const [index,part] of request.parts.entries()){
    for(const field of ['partId','componentId','sourceManifestId','renderJobId','storageId'] as const)if(typeof part[field]!=='string'||!/^[a-zA-Z0-9:._-]{1,200}$/.test(part[field]))throw new Error('Movie part identity is invalid.');
    if(seen.has(part.partId)||part.orderIndex!==index||!/^[a-f0-9]{64}$/.test(part.checksum)||!/^[a-f0-9]{64}$/.test(part.sourceManifestSha256)||!Number.isSafeInteger(part.byteSize)||part.byteSize<1||!Number.isSafeInteger(part.sourceDurationInFrames)||part.sourceDurationInFrames<1||part.sourceDurationInFrames>60*request.output.fps||!Number.isSafeInteger(part.sourceStartFrame)||part.sourceStartFrame<0||!Number.isSafeInteger(part.durationInFrames)||part.durationInFrames<1||part.sourceStartFrame+part.durationInFrames>part.sourceDurationInFrames||part.outputStartFrame!==offset)throw new Error('Movie part frames/checksums do not match the ordered plan.');
    assertProbeUrl(part.url,allowedHosts);offset+=part.durationInFrames;bytes+=part.byteSize;seen.add(part.partId);
  }
  if(offset!==request.output.durationInFrames||bytes>MOVIE_LIMITS.maxInputBytes)throw new Error('Movie source size or total frames exceed the exact merge plan.');return request;
}
async function checksum(path:string){const hash=createHash('sha256');for await(const chunk of createReadStream(path,{highWaterMark:128*1024}))hash.update(chunk);return hash.digest('hex');}
export async function preflightMovieStorage(directory:string,inputBytes:number,pcmBytes:number,options:{allowRamFilesystem?:boolean;maxOutputBytes?:number;derivedBytes?:number}={}){
  await mkdir(directory,{recursive:true,mode:0o700});const info=await lstat(directory);if(!info.isDirectory()||info.isSymbolicLink()||(info.mode&0o077))throw new Error('Movie work needs a private persistent volume.');
  const filesystem=await statfs(directory);if(!options.allowRamFilesystem&&[0x01021994,0x858458f6].includes(Number(filesystem.type)))throw new Error('Movie work cannot use a RAM-backed filesystem.');if(!options.allowRamFilesystem&&Number(filesystem.type)===0x794c7630)throw new Error('Movie work requires a persistent volume, not the container overlay filesystem.');
  const availableBytes=Number(filesystem.bavail)*Number(filesystem.bsize);const stageAllowanceBytes=32*1024*1024;const requiredBytes=stageAllowanceBytes+inputBytes+pcmBytes+(options.maxOutputBytes??MOVIE_LIMITS.maxOutputBytes)+(options.derivedBytes??0);
  if(requiredBytes>MOVIE_LIMITS.maxScratchBytes||availableBytes-requiredBytes<MOVIE_LIMITS.reserveBytes)throw new Error('Movie storage reserve is unavailable. Retained artifacts were not deleted.');return {availableBytes,requiredBytes,stageAllowanceBytes,reserveBytes:MOVIE_LIMITS.reserveBytes};
}
function signature(probe: FFprobeResult) {
  const video = probe.streams.find(stream => stream.codec_type === 'video');
  if (!video || typeof video.extradata !== 'string' || !video.extradata) {
    throw new Error('Movie join requires a verified H264 configuration.');
  }
  return JSON.stringify(['codec_name', 'profile', 'level', 'width', 'height', 'pix_fmt',
    'time_base', 'sample_aspect_ratio', 'field_order', 'color_space', 'color_range',
    'color_primaries', 'color_transfer', 'extradata'].map(field => video[field] ?? null));
}

function commonDeliveryColor(sources: Array<{probe: FFprobeResult}>) {
  const transfers = new Set<string>();
  const primaries = new Set<string>();
  const matrices = new Set<string>();
  for (const {probe} of sources) {
    const video = probe.streams.find(stream => stream.codec_type === 'video')!;
    if (!['yuv420p', 'yuvj420p'].includes(String(video.pix_fmt))
        || ![undefined, 'N/A', '1:1'].includes(video.sample_aspect_ratio as string | undefined)
        || ![undefined, 'unknown', 'progressive'].includes(video.field_order as string | undefined)
        || ![undefined, 'unknown', 'bt709', 'bt470bg', 'smpte170m', 'fcc', 'smpte240m'].includes(video.color_space as string | undefined)) {
      throw new Error('Mixed movie components need square-pixel 8-bit SDR video or an explicit compatible delivery preset.');
    }
    if (typeof video.color_space === 'string' && video.color_space !== 'unknown') matrices.add(video.color_space);
    for (const [key, values] of [['color_transfer', transfers], ['color_primaries', primaries]] as const) {
      const value = video[key];
      if (typeof value === 'string' && value !== 'unknown') values.add(value);
    }
  }
  if (transfers.size > 1 || primaries.size > 1
      || [...transfers].some(value => !['bt709', 'smpte170m', 'iec61966-2-1', 'gamma22', 'gamma28', 'smpte240m'].includes(value))
      || [...primaries].some(value => !['bt709', 'bt470bg', 'bt470m', 'smpte170m', 'smpte240m'].includes(value))) {
    throw new Error('Mixed movie color spaces need an explicit compatible delivery preset.');
  }
  const matrix = [...matrices][0] ?? (Number(sources[0].probe.streams.find(stream => stream.codec_type === 'video')?.height) > 576 ? 'bt709' : 'bt470bg');
  const scaleMatrix = ['smpte170m', 'bt470bg'].includes(matrix) ? 'bt601' : matrix;
  return {matrix, scaleMatrix, transfer: [...transfers][0] ?? 'unknown', primaries: [...primaries][0] ?? 'unknown'};
}
async function verifyFile(path:string,part:MovieMergePart){try{const info=await lstat(path);return info.isFile()&&!info.isSymbolicLink()&&info.size===part.byteSize&&await checksum(path)===part.checksum;}catch{return false;}}

/** Every command is compiled argv-only media code. Sources are canonical
 * already-rendered chunks; no generation/planning/provider path exists here. */
export async function mergeMovie(raw:unknown,options:{allowedHosts:readonly string[];workRoot:string;outputPath:string;ffmpeg:FFmpegAdapter;ffprobe:FFprobeAdapter;fetch?:typeof globalThis.fetch;allowRamFilesystem?:boolean;maxOutputBytes?:number;shouldStop?:()=>boolean}):Promise<RenderResult&{checksum:string}> {
  const request=assertMovieMergeRequest(raw,options.allowedHosts);const maxOutputBytes=Math.min(options.maxOutputBytes??MOVIE_LIMITS.maxOutputBytes,MOVIE_LIMITS.maxOutputBytes);const deadline=Date.now()+MOVIE_LIMITS.workTimeoutMs;
  const remaining=(maximum:number)=>{if(options.shouldStop?.())throw new Error('MOVIE_CANCELED');const left=deadline-Date.now();if(left<=0)throw new Error('Movie merge exceeded its bounded processing window.');return Math.min(left,maximum);};
  const key=createHash('sha256').update(request.projectId+':'+request.planHash).digest('hex');const directory=join(options.workRoot,key);const pcmBytes=request.output.durationInFrames*48000/request.output.fps*4;const inputBytes=request.parts.reduce((sum,part)=>sum+part.byteSize,0);const hasCrops=request.parts.some(part=>part.sourceStartFrame!==0||part.durationInFrames!==part.sourceDurationInFrames);const derivedBudget=Math.min(maxOutputBytes,MOVIE_LIMITS.maxScratchBytes-inputBytes-pcmBytes-maxOutputBytes-32*1024*1024);if(hasCrops&&derivedBudget<1)throw new Error('Movie storage reserve is unavailable for selected ranges.');
  await preflightMovieStorage(directory,inputBytes,pcmBytes,{allowRamFilesystem:options.allowRamFilesystem,maxOutputBytes,derivedBytes:hasCrops?derivedBudget:0});await mkdir(dirname(options.outputPath),{recursive:true,mode:0o700});const outputDirectory=await lstat(dirname(options.outputPath));const workDirectory=await lstat(directory);if(!outputDirectory.isDirectory()||outputDirectory.isSymbolicLink()||(outputDirectory.mode&0o077)||outputDirectory.dev!==workDirectory.dev)throw new Error('Movie output and work require the same private persistent volume.');
  const runner=new ChildProcessCommandRunner();
  const probe=async(path:string)=>{const result=await runner.run(options.ffprobe.command,['-v','error','-protocol_whitelist','file,pipe','-print_format','json','-show_format','-show_streams','-show_data',path],{timeoutMs:remaining(30_000),maxOutputBytes:1024*1024});return JSON.parse(result.stdout) as FFprobeResult;};
  const outputSpec={width:request.output.width,height:request.output.height,fps:request.output.fps,durationInFrames:request.output.durationInFrames,codec:'h264' as const};
  const sources:Array<{path:string;probe:FFprobeResult}> = [];const local=new Map<string,{path:string;probe:FFprobeResult}>();
  for(const part of request.parts){
    const sourceKey=createHash('sha256').update(part.storageId+':'+part.checksum).digest('hex');let source=local.get(sourceKey);
    if(!source){const path=join(directory,`source-${sourceKey}.mp4`);if(!await verifyFile(path,part)){
      const partial=path+'.partial';await rm(partial,{force:true});const response=await(options.fetch??globalThis.fetch)(part.url,{redirect:'error',signal:AbortSignal.timeout(remaining(30_000))});if(!response.ok||!response.body)throw new Error('A verified movie component could not be downloaded.');
      const handle=await open(partial,'wx',0o600);const reader=response.body.getReader();let size=0;const hash=createHash('sha256');try{while(true){const next=await reader.read();if(next.done)break;size+=next.value.byteLength;if(size>part.byteSize)throw new Error('Movie component exceeds its exact approved byte count.');hash.update(next.value);await handle.writeFile(next.value);}await handle.sync();}finally{await reader.cancel().catch(()=>undefined);await handle.close();}
      if(size!==part.byteSize||hash.digest('hex')!==part.checksum){await rm(partial,{force:true});throw new Error('Movie component checksum changed.');}await rename(partial,path);
    }
    source={path,probe:await probe(path)};const checked=validateOutputProbe(source.probe,{...outputSpec,durationInFrames:part.sourceDurationInFrames});if(!checked.ok)throw new Error('A movie component does not match its canonical stream timing/preset.');local.set(sourceKey,source);}
    sources.push(source);
  }
  const hasAudio=sources.some(source=>source.probe.streams.some(stream=>stream.codec_type==='audio'));const pcm=join(directory,'soundtrack.pcm');await writeFile(pcm,new Uint8Array(),{mode:0o600});
  // Distinct encoders can share dimensions and timing but differ in SPS/PPS,
  // color range, or profile. A single ordinary AVC1 track must be decodable
  // with one configuration. Retain the stream-copy path for identical chunks.
  const mixedSources = new Set(sources.map(source => signature(source.probe))).size > 1;
  const hasWholeParts = request.parts.some(part => part.durationInFrames === part.sourceDurationInFrames);
  const delivery = mixedSources || (hasCrops && hasWholeParts) ? commonDeliveryColor(sources) : undefined;
  if (delivery && !hasCrops) {
    if (derivedBudget < 1) throw new Error('Movie storage reserve is unavailable for compatible delivery.');
    // Original sources are already on this volume at this point.
    await preflightMovieStorage(directory,0,pcmBytes,{allowRamFilesystem:options.allowRamFilesystem,maxOutputBytes,derivedBytes:derivedBudget});
  }
  const videoPaths:string[]=[];
  let videoSignature: string | undefined;
  let derivedBytes=0;
  for(const [index,part]of request.parts.entries()){
    const source = sources[index];
    let videoPath = source.path;
    const crop = part.sourceStartFrame !== 0 || part.durationInFrames !== part.sourceDurationInFrames;
    if (crop || delivery) {
      const cap = Math.min(maxOutputBytes,derivedBudget-derivedBytes);
      if (cap < 1) throw new Error('Movie storage reserve is unavailable for selected ranges or compatible delivery.');
      videoPath = join(directory, `crop-${index}.mp4`);
      const filters = [`trim=start_frame=${part.sourceStartFrame}:end_frame=${part.sourceStartFrame+part.durationInFrames}`, 'setpts=PTS-STARTPTS'];
      if (delivery) filters.push(`scale=in_range=auto:out_range=tv:in_color_matrix=auto:out_color_matrix=${delivery.scaleMatrix}`, 'setsar=1');
      await options.ffmpeg.execute([
        '-hide_banner','-loglevel','error','-y','-threads','1','-protocol_whitelist','file,pipe','-i',source.path,
        '-map','0:v:0','-an','-vf',filters.join(','),'-r',String(request.output.fps),'-frames:v',String(part.durationInFrames),
        '-c:v','libx264','-preset',delivery?'fast':'medium','-crf',delivery?'16':'18','-pix_fmt','yuv420p','-threads','1',
        ...(delivery?['-profile:v','high','-color_range','tv','-colorspace',delivery.matrix,'-color_trc',delivery.transfer,
          '-color_primaries',delivery.primaries,'-video_track_timescale','90000']:[]),'-fs',String(cap+1),videoPath,
      ],{timeoutMs:remaining(120_000),maxOutputBytes:8192});
      const bytes = (await stat(videoPath)).size;
      if (bytes >= cap) throw new Error('Movie storage reserve is unavailable for selected ranges or compatible delivery.');
      derivedBytes += bytes;
      const checked = validateOutputProbe(await probe(videoPath),{...outputSpec,durationInFrames:part.durationInFrames});
      if (!checked.ok) throw new Error('Selected movie range failed frame-exact verification.');
    }
    const actualSignature = signature(await probe(videoPath));
    if (videoSignature && actualSignature !== videoSignature) throw new Error('Movie component H264 configurations are incompatible; use an explicit compatible delivery preset.');
    videoSignature = actualSignature;
    videoPaths.push(videoPath);
    if(hasAudio){const count=part.durationInFrames*48000/request.output.fps;const piece=join(directory,`audio-${index}.pcm`);if(source.probe.streams.some(stream=>stream.codec_type==='audio')){const start=part.sourceStartFrame*48000/request.output.fps;await options.ffmpeg.execute(['-hide_banner','-loglevel','error','-y','-threads','1','-protocol_whitelist','file,pipe','-i',source.path,'-map','0:a:0','-vn','-af',`aresample=48000,apad,atrim=start_sample=${start}:end_sample=${start+count},asetpts=PTS-STARTPTS`,'-ac','2','-ar','48000','-c:a','pcm_s16le','-f','s16le','-fs',String(count*4+1),piece],{timeoutMs:remaining(60_000),maxOutputBytes:8192});if((await stat(piece)).size!==count*4)throw new Error('Movie audio sample window did not match the picture.');for await(const chunk of createReadStream(piece,{highWaterMark:64*1024}))await appendFile(pcm,chunk);await rm(piece,{force:true});}else{const handle=await open(pcm,'a');try{const zero=Buffer.alloc(64*1024);let bytes=count*4;while(bytes){const length=Math.min(bytes,zero.length);await handle.writeFile(zero.subarray(0,length));bytes-=length;}}finally{await handle.close();}}}
  }
  if(hasAudio&&(await stat(pcm)).size!==pcmBytes)throw new Error('Movie soundtrack sample count drifted.');
  const playlist=join(directory,'video.txt');await writeFile(playlist,videoPaths.map((path,index)=>`file '${basename(path)}'\nduration ${request.parts[index].durationInFrames/request.output.fps}\n`).join(''),{mode:0o600});
  await mkdir(dirname(options.outputPath),{recursive:true,mode:0o700});const partial=options.outputPath+'.movie-partial.mp4';await rm(partial,{force:true});
  try{
    // The concat input still sees source AAC priming even though its audio is
    // not mapped. Preserve canonical video PTS0 instead of shifting picture by
    // that demuxer's negative audio start. Encode the exact PCM track once.
    await options.ffmpeg.execute(['-hide_banner','-loglevel','error','-y','-copyts','-threads','1','-protocol_whitelist','file,pipe','-f','concat','-safe','1','-i',playlist,...(hasAudio?['-f','s16le','-ar','48000','-ac','2','-i',pcm]:[]),'-map','0:v:0',...(hasAudio?['-map','1:a:0','-c:a','aac','-b:a','192k']:['-an']),'-c:v','copy','-t',String(request.output.durationInFrames/request.output.fps),'-avoid_negative_ts','disabled','-movflags','+faststart','-fs',String(maxOutputBytes+1),partial],{timeoutMs:remaining(900_000),maxOutputBytes:8192});
    const info=await stat(partial);if(info.size<1||info.size>=maxOutputBytes)throw new Error('Final movie exceeds its bounded artifact size.');const checked=validateOutputProbe(await probe(partial),outputSpec,{requireAudio:hasAudio});if(!checked.ok||!checked.value)throw new Error('Final movie failed exact stream/frame verification: '+checked.issues.map(issue=>issue.path+': '+issue.message).join('; '));await rename(partial,options.outputPath);const handle=await open(options.outputPath,'r');try{await handle.sync();}finally{await handle.close();}
    return {jobId:request.jobId,manifestId:movieArtifactId(request),outputPath:options.outputPath,durationInFrames:request.output.durationInFrames,checksum:await checksum(options.outputPath),verification:{checkedBy:'ffprobe',checkedAt:new Date().toISOString(),fileSizeBytes:info.size,width:request.output.width,height:request.output.height,fps:request.output.fps,durationSeconds:checked.value.durationSeconds!,videoCodec:checked.value.videoCodec!,...(checked.value.audioCodec?{audioCodec:checked.value.audioCodec}:{}),hasAudio,orderedItemIds:request.parts.map(part=>part.partId),captionTrackCount:0,captionMode:'none'}};
  }finally{await rm(partial,{force:true});}
}
