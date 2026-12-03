import { remoteFrameToRegion } from './media/remote-frame-to-region.js';
import {expectedGraphicsCertificate} from './templates/graphics-v2-certificate.js';
import {SUPPORTED_MOTION_TEMPLATE_IDS} from './templates/contract.js';
import { FORMAT_VARIANT_VERSION } from './output-variants.js';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { BoundedDeterministicRenderer, type RenderRequest } from './renderer.js';
import { RemotionRenderRuntime } from './remotion/runtime.js';
import { InjectableFFmpegAdapter, InjectableFFprobeAdapter } from './media/ffmpeg.js';
import { sendRendererCallback } from './contracts/callback.js';
import type { RenderManifest, RenderMode } from './types.js';
import { remoteActionWindow,actionWindowErrorStatus } from './media/remote-action-window.js';
import { probeRemoteMedia } from './media/remote-probe.js';
import { extractCanonicalAudio } from './media/extract-audio.js';
import { SOURCE_AUDIO_VERSION } from './media/source-audio-contract.js';
import { safeExtractionError } from './media/audio-extraction-contracts.js';
import { assertValidManifest, validateManifest } from './manifest.js';
import { outputFormatForManifest, outputFormatForMimeType } from './output-format.js';
import { RenderRequestQueue } from './request-queue.js';
import { assertTransferUrl, requestRenderUploadRenewal, transferOrigins, uploadRenderFile } from './worker-transfer.js';
import { CompletionOutbox, FileRenderReceiptStore, type CompletionRequest } from './completion-outbox.js';
import { LeaseHeartbeatMonitor } from './lease-heartbeat.js';
import { HeavyMediaGate } from './media/heavy-media-gate.js';
import { observeWorkerStorage } from './health-storage.js';
import { analyzeCanonicalAudio } from './media/beat-analysis.js';
import { probeCanonicalImage } from './media/image-probe.js';
import { BEAT_ANALYSIS_VERSION } from './media/beat-detector.js';
import {assertMovieMergeRequest,mergeMovie,movieArtifactId,cleanupMovieWork,type MovieMergeRequest} from './movie/merge.js';
import {MOVIE_ERROR_MESSAGES,stableMovieJson} from './movie/contracts.js';

const port = Number(process.env.PORT ?? 8080);
const secret = process.env.RENDER_WORKER_SHARED_SECRET?.trim() ?? '';
const outputRoot = process.env.RENDER_OUTPUT_ROOT ?? '/tmp/finalframe-renders';
const rendererVersion = process.env.RENDERER_VERSION ?? 'finalframe-renderer-v1';
const renderQueue = new RenderRequestQueue(4);
const heavyMedia = new HeavyMediaGate(() => renderQueue.busy);
const mediaHosts = (process.env.RENDER_MEDIA_ALLOWED_HOSTS ?? '').split(',').map(host => host.trim()).filter(Boolean);
const callbackOrigins = transferOrigins(process.env.RENDER_CALLBACK_ORIGINS, mediaHosts, 'callback');
const storageOrigins = transferOrigins(process.env.RENDER_STORAGE_ORIGINS, mediaHosts, 'storage');
const stateRoot = process.env.RENDER_STATE_ROOT ?? join(outputRoot, '.worker-state');
const receipts = new FileRenderReceiptStore(join(stateRoot, 'receipts'));
const maxOutputBytes = Number(process.env.RENDER_MAX_OUTPUT_BYTES ?? 2_000_000_000);
const heartbeatMonitor = new LeaseHeartbeatMonitor({ secret, allowedOrigins: callbackOrigins });

function json(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  response.end(JSON.stringify(body));
}

async function body(request: IncomingMessage): Promise<any> {
  let raw = '';
  for await (const chunk of request) {
    raw += chunk;
    if (Buffer.byteLength(raw) > 2_000_000) throw new Error('Request body is too large.');
  }
  return JSON.parse(raw || '{}');
}

const runtime = new RemotionRenderRuntime({
  entryPoint: process.env.REMOTION_ENTRYPOINT ?? join(process.cwd(), 'dist/remotion/entry.js'),
  ffmpeg: new InjectableFFmpegAdapter(),
  ffprobe: new InjectableFFprobeAdapter(),
  maxConcurrency: Number(process.env.RENDER_MAX_CONCURRENCY ?? 1),
  commandTimeoutMs: Number(process.env.RENDER_COMMAND_TIMEOUT_MS ?? 900_000),
  maxOutputBytes: Number(process.env.RENDER_MAX_OUTPUT_BYTES ?? 2_000_000_000),
  bundleCache: new Map(),
  sequentialFastPath: process.env.RENDER_SEQUENTIAL_FAST_PATH === 'true',
  mediaPolicy: { allowedRemoteHosts: mediaHosts },
  requireMediaTools: true,
});
const renderer = new BoundedDeterministicRenderer(runtime, {
  maxDurationInFrames: Number(process.env.RENDER_MAX_FRAMES ?? 18_000),
  maxItems: Number(process.env.RENDER_MAX_ITEMS ?? 200),
  maxOutputBytes: Number(process.env.RENDER_MAX_OUTPUT_BYTES ?? 2_000_000_000),
  allowedRemoteHosts: mediaHosts,
}, receipts);

const outbox = new CompletionOutbox({
  root: join(stateRoot, 'outbox'), outputRoot, receipts,
  keepOutput: process.env.RENDER_KEEP_OUTPUT === 'true',
  onPending: record => heartbeatMonitor.track(record),
  onDelivered: record => heartbeatMonitor.stop(record.key),
  onAttention: record => { heartbeatMonitor.stop(record.key); console.error('FinalFrame worker finishing exceeded its recovery window; retained artifact requires administrator attention.'); },
  upload: (request, result, checksum) => uploadRenderFile(request.storageUploadUrl, result.outputPath, { allowedOrigins: storageOrigins, maxBytes: maxOutputBytes, timeoutMs: Number(process.env.RENDER_UPLOAD_TIMEOUT_MS ?? 120_000), mimeType: request.mimeType, checksum }),
  ...(process.env.RENDER_UPLOAD_RENEWAL_ENABLED === 'true' ? {
    renewUpload: (original, request) => requestRenderUploadRenewal(original.callbackUrl, original.storageUploadUrl, request, { secret, callbackOrigins, storageOrigins }),
  } : {}),
  callback: (request, exactBody) => sendRendererCallback(request.callbackUrl, exactBody, secret, { allowedOrigins: callbackOrigins, timeoutMs: Number(process.env.RENDER_CALLBACK_TIMEOUT_MS ?? 15_000) }),
});

async function render(payload: any) {
  if (!secret) throw new Error('Renderer authentication is not configured.');
  if (payload.secret !== secret) throw new Error('Invalid worker secret.');
  if (!payload.jobId || !payload.manifest) throw new Error('jobId and manifest are required.');
  const jobId = String(payload.jobId);
  const manifest = assertValidManifest(payload.manifest);
  const format = outputFormatForManifest(manifest);
  const graphicsCertificate=expectedGraphicsCertificate({jobId,leaseId:payload.leaseId,attempt:payload.attempt??1,manifest});
  const completionRequest: CompletionRequest = { jobId, leaseId: payload.leaseId, attempt: payload.attempt ?? 1, projectId: String(manifest.projectId), manifestId: manifest.manifestId, durationInFrames: manifest.output.durationInFrames, idempotencyKey: payload.idempotencyKey ?? `render:${jobId}:${manifest.manifestId}`, callbackUrl: payload.callbackUrl, storageUploadUrl: payload.storageUploadUrl, heartbeatUrl: payload.heartbeatUrl, rendererVersion, mimeType: format.mimeType,...(graphicsCertificate?{graphicsCertificate}:{}) };
  // Never persist the shared secret. The request fingerprint binds the exact
  // original payload and prevents a restarted worker reusing another request.
  const { secret: _secret, ...originalPayload } = payload;
  void _secret;
  let completion = await outbox.begin(completionRequest, originalPayload);
  if (completion.stage !== 'RENDERING') { await outbox.deliver(completion); return; }
  const outputPath = join(outputRoot, `${completion.key}.${outputFormatForMimeType(completion.request.mimeType).extension}`);
  await mkdir(outputRoot, { recursive: true });
  const request: RenderRequest = { jobId, manifest, outputPath, idempotencyKey: payload.idempotencyKey, correlationId: payload.correlationId, attempt: payload.attempt, mode: (payload.mode ?? 'production') as RenderMode };
  let result;
  try { result = await renderer.render(request); }
  catch (error) { completion = await outbox.failed(completion); await outbox.deliver(completion); throw error; }
  completion = await outbox.rendered(completion, result);
  await outbox.deliver(completion);
}

async function merge(payload:MovieMergeRequest){
  const request:CompletionRequest={jobId:payload.jobId,leaseId:payload.leaseId,attempt:payload.attempt,projectId:payload.projectId,manifestId:movieArtifactId(payload),durationInFrames:payload.output.durationInFrames,idempotencyKey:payload.idempotencyKey,callbackUrl:payload.callbackUrl,storageUploadUrl:payload.storageUploadUrl,heartbeatUrl:payload.heartbeatUrl,rendererVersion,movieContext:{movieVersionId:payload.movieVersionId,movieExportId:payload.movieExportId,planHash:payload.planHash}};
  let completion=await outbox.begin(request,payload);if(completion.stage!=='RENDERING'){await outbox.deliver(completion);return;}
  const outputPath=join(outputRoot,`${completion.key}.mp4`);let result;
  try{result=await mergeMovie(payload,{allowedHosts:mediaHosts,workRoot:join(stateRoot,'movie-work'),outputPath,ffmpeg:new InjectableFFmpegAdapter(),ffprobe:new InjectableFFprobeAdapter(),maxOutputBytes,shouldStop:()=>heartbeatMonitor.isDenied(completion.key)});await receipts.put(request.idempotencyKey,result);}catch(error){const message=error instanceof Error?error.message:'';const code=message==='MOVIE_CANCELED'?'MOVIE_CANCELED':message.includes('storage reserve')?'MOVIE_STORAGE_RESERVE':message.includes('persistent volume')||message.includes('RAM-backed')?'MOVIE_PERSISTENT_STORAGE_REQUIRED':message.includes('incompatible')?'MOVIE_COMPONENT_PRESET_MISMATCH':message.includes('checksum')?'MOVIE_SOURCE_BYTES_CHANGED':message.includes('bounded artifact size')?'MOVIE_OUTPUT_TOO_LARGE':message.includes('processing window')?'MOVIE_PROCESSING_TIMEOUT':message.includes('verification')||message.includes('canonical stream')?'MOVIE_SOURCE_MEDIA_INVALID':'MOVIE_MERGE_FAILED';completion=await outbox.failed(completion,{code,message:MOVIE_ERROR_MESSAGES[code],retryable:false});await outbox.deliver(completion);throw error;}
  completion=await outbox.rendered(completion,result);await cleanupMovieWork(payload,join(stateRoot,'movie-work'));await outbox.deliver(completion);
}

// Recover local verified receipts before accepting work. Transfer retries run
// independently of HTTP acknowledgement and never purchase/re-render media.
await outbox.recover();
void outbox.drain().catch(() => console.error('FinalFrame worker finishing state requires administrator attention.'));
const retryTimer = setInterval(() => { void outbox.drain().catch(() => console.error('FinalFrame worker finishing state requires administrator attention.')); }, 15_000);
retryTimer.unref();
const heartbeatTimer = setInterval(() => { void heartbeatMonitor.tick(); }, 30_000);
heartbeatTimer.unref();

createServer(async (request, response) => {
  try {
    if (request.method === 'GET' && request.url === '/health') return json(response, 200, { ok: true, service: 'finalframe-renderer',storage:await observeWorkerStorage({outputRoot,stateRoot}), rendererVersion,actionWindowSeparateRecording:true,frameToRegionVersion:process.env.FINALFRAME_FRAME_TO_REGION_REPAIR_ENABLED==='true'?'FRAME_TO_REGION_V1':null,actionRegionVersion:process.env.FINALFRAME_ACTION_REGION_REPAIR_ENABLED==='true'?'ACTION_REGION_V1':null,actionWindowVersion:process.env.FINALFRAME_ACTION_WINDOW_REPAIR_ENABLED==='true'?'ACTION_WINDOW_V1':null,formatVariantVersion:FORMAT_VARIANT_VERSION,sourceAudioVersion:SOURCE_AUDIO_VERSION,graphicsLayoutVersions:[1,2],motionTemplateIds:SUPPORTED_MOTION_TEMPLATE_IDS, beatAnalysis: { algorithmVersion: BEAT_ANALYSIS_VERSION, enabled: process.env.FINALFRAME_BEAT_ANALYSIS_ENABLED === 'true' },movieMerge:{version:1,enabled:process.env.FINALFRAME_MOVIE_ENABLED==='true'} });
    if (request.method !== 'POST' || !['/render', '/media/probe', '/media/extract-audio', '/media/analyze-beats', '/media/action-window', '/media/frame-to-region', '/movie/merge'].includes(request.url ?? '')) return json(response, 404, { error: 'Not found' });
    if (!secret) return json(response, 503, { error: 'Renderer authentication is not configured.' });
    const headerSecret = request.headers['x-finalframe-worker-secret'];
    if (headerSecret !== secret) return json(response, 401, { error: 'Unauthorized' });
    const payload = await body(request);
    if(request.url==='/media/frame-to-region'){
      if(process.env.FINALFRAME_FRAME_TO_REGION_REPAIR_ENABLED!=='true')return json(response,503,{error:'FRAME_TO_REGION_WORKER_UNAVAILABLE'});
      const release=heavyMedia.tryAcquireMedia();if(!release)return json(response,429,{error:'FRAME_TO_REGION_WORKER_BUSY'});
      try{const result=await remoteFrameToRegion(payload,{allowedHosts:mediaHosts});if(result.kind==='PREPARED')return json(response,200,result);response.writeHead(200,{'content-type':'video/mp4','content-length':result.bytes.length,'cache-control':'no-store','x-finalframe-frame-to-region':JSON.stringify(result.proof)});return response.end(result.bytes);}
      catch(error){const status=actionWindowErrorStatus(error);return json(response,status,{error:status===503?'FRAME_TO_REGION_WORKER_UNAVAILABLE':'FRAME_TO_REGION_MEDIA_INVALID'});}
      finally{release();}
    }
    if(request.url==='/media/action-window'){
      if(process.env.FINALFRAME_ACTION_WINDOW_REPAIR_ENABLED!=='true'||payload.region!==undefined&&process.env.FINALFRAME_ACTION_REGION_REPAIR_ENABLED!=='true')return json(response,503,{error:'ACTION_WINDOW_WORKER_UNAVAILABLE'});
      const release=heavyMedia.tryAcquireMedia();if(!release)return json(response,429,{error:'ACTION_WINDOW_WORKER_BUSY'});
      try{const result=await remoteActionWindow(payload,{allowedHosts:mediaHosts});response.writeHead(200,{'content-type':'video/mp4','content-length':result.bytes.length,'cache-control':'no-store','x-finalframe-action-window':JSON.stringify(result.proof)});return response.end(result.bytes);}
      catch(error){const status=actionWindowErrorStatus(error);return json(response,status,{error:status===503?'ACTION_WINDOW_WORKER_UNAVAILABLE':'ACTION_WINDOW_MEDIA_INVALID'});}
      finally{release();}
    }
    if (request.url === '/media/extract-audio') {
      const release = heavyMedia.tryAcquireMedia();
      if (!release) return json(response,429,{error:'EXTRACTION_WORKER_UNAVAILABLE'});
      try {
        const result = await extractCanonicalAudio(payload,{allowedHosts:mediaHosts});
        response.writeHead(200,{'content-type':'audio/wav','content-length':result.bytes.length,'cache-control':'no-store','x-finalframe-extraction-profile':result.proof.profile,'x-finalframe-source-duration':String(result.proof.sourceDurationSeconds),'x-finalframe-output-checksum':result.proof.checksum});
        return response.end(result.bytes);
      } catch (error) {
        const code = safeExtractionError((error as {code?:string}).code);
        return json(response,code==='EXTRACTION_WORKER_UNAVAILABLE'?503:400,{error:code});
      } finally { release(); }
    }
    if(request.url==='/movie/merge'){
      if(process.env.FINALFRAME_MOVIE_ENABLED!=='true')return json(response,503,{error:'Movie assembly is not enabled.'});
      const movie=JSON.parse(stableMovieJson(assertMovieMergeRequest(payload,mediaHosts))) as MovieMergeRequest;if(movie.mediaAbi!==rendererVersion)return json(response,409,{error:'Movie renderer compatibility does not match this worker.'});const callback=assertTransferUrl(movie.callbackUrl,callbackOrigins);const heartbeat=assertTransferUrl(movie.heartbeatUrl,callbackOrigins);assertTransferUrl(movie.storageUploadUrl,storageOrigins);
      if(callback.pathname!=='/renderer/movie-callback'||callback.search||heartbeat.pathname!=='/renderer/movie-heartbeat'||heartbeat.search)throw new Error('Invalid movie completion endpoints.');
      if(!heavyMedia.acceptsRender)return json(response,429,{error:'FinalFrame media processing is busy. Retry the existing job later.'});
      return json(response,202,renderQueue.accept(movie.jobId,movie,()=>merge(movie),{onlyIfIdle:true}));
    }
    if (request.url === '/media/probe') {
      const release = heavyMedia.tryAcquireMedia();
      if (!release) return json(response, 429, { error: 'FinalFrame media processing is busy. Retry the existing job later.' });
      try {
        if (payload.kind === 'image') return json(response, 200, await probeCanonicalImage(payload, { allowedHosts: mediaHosts, ffprobe: new InjectableFFprobeAdapter() }));
        const result = await probeRemoteMedia(payload.url, {
          kind: payload.kind === 'audio' ? 'audio' : 'video',
          allowedHosts: mediaHosts,
          ffprobe: new InjectableFFprobeAdapter(),
          expectedChecksum: typeof payload.checksum === 'string' ? payload.checksum : undefined,
          expectedByteSize: typeof payload.byteSize === 'number' ? payload.byteSize : undefined,
          verifyAudioDuration: payload.verifyAudioDuration === true,
          verifyVideoTiming: payload.verifyVideoTiming === true,
          repairSample: payload.repairSample,
          repairRecordingFrames: payload.repairRecordingFrames,
          repairFingerprints: payload.repairFingerprints === true,
          maxAudioDurationSeconds: payload.maxAudioDurationSeconds===undefined?undefined:typeof payload.maxAudioDurationSeconds==='number'?payload.maxAudioDurationSeconds:NaN,
          ffmpeg: new InjectableFFmpegAdapter(),
        });
        return json(response, 200, result);
      } finally { release(); }
    }
    if (request.url === '/media/analyze-beats') {
      if (process.env.FINALFRAME_BEAT_ANALYSIS_ENABLED !== 'true') return json(response, 503, { error: 'Beat analysis is not enabled.' });
      const release = heavyMedia.tryAcquireMedia();
      if (!release) return json(response, 429, { error: 'FinalFrame media processing is busy. Retry the existing job later.' });
      try {
        const result = await analyzeCanonicalAudio(payload, { allowedHosts: mediaHosts, ffmpeg: new InjectableFFmpegAdapter(), ffprobe: new InjectableFFprobeAdapter(), cacheRoot: join(stateRoot, 'beat-cache') });
        return json(response, 200, result);
      } finally { release(); }
    }
    if (
      typeof payload.jobId !== 'string' || !/^[a-zA-Z0-9._-]{1,180}$/.test(payload.jobId)
      || typeof payload.callbackUrl !== 'string' || typeof payload.storageUploadUrl !== 'string'
      || typeof payload.leaseId !== 'string' || !payload.leaseId || payload.leaseId.length > 512 || /[\u0000\r\n]/.test(payload.leaseId)
      || payload.attempt !== undefined && (!Number.isInteger(payload.attempt) || payload.attempt < 1)
      || payload.idempotencyKey !== undefined && (typeof payload.idempotencyKey !== 'string' || !payload.idempotencyKey.trim() || payload.idempotencyKey.length > 1_024)
    ) return json(response, 400, { error: 'A leased render job, storage upload, and callback are required.' });
    assertTransferUrl(payload.callbackUrl, callbackOrigins);
    assertTransferUrl(payload.storageUploadUrl, storageOrigins);
    if (payload.heartbeatUrl !== undefined) {
      const heartbeat = assertTransferUrl(payload.heartbeatUrl, callbackOrigins);
      if (heartbeat.pathname !== '/renderer/heartbeat' || heartbeat.search) throw new Error('Invalid worker heartbeat endpoint.');
    }
    if (!validateManifest(payload.manifest).ok) return json(response, 400, { error: 'Invalid render manifest.' });
    outputFormatForManifest(payload.manifest as RenderManifest);
    if (!heavyMedia.acceptsRender) return json(response, 429, { error: 'FinalFrame media processing is busy. Retry the existing job later.' });
    const graphicsCertificate=expectedGraphicsCertificate({jobId:payload.jobId,leaseId:payload.leaseId,attempt:payload.attempt??1,manifest:payload.manifest});
    return json(response, 202, {...renderQueue.accept(payload.jobId, payload, () => render({ ...payload, secret: headerSecret })),...(graphicsCertificate?{graphicsCertificate}:{})});
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    return json(response, code === 'RENDER_QUEUE_FULL' ? 429 : code === 'RENDER_REQUEST_CONFLICT' ? 409 : 400,
      { error: code === 'RENDER_QUEUE_FULL' ? 'Renderer is busy. Retry the existing job later.' : code === 'RENDER_REQUEST_CONFLICT' ? 'This render job already has a different request.' : 'Request could not be processed.' });
  }
}).listen(port, '0.0.0.0', () => console.log(`FinalFrame renderer listening on 0.0.0.0:${port}`));
