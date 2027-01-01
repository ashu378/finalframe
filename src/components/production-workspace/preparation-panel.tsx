'use client';
import { VoiceComparison } from './voice-comparison';
import { referenceScriptIssue } from '@/lib/ai/reference-speech';
import { assessSpeechFit } from '@/lib/production/ugc-brief';
import { useRef, useState } from 'react';
import { useQuery } from 'convex/react';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { Button } from '@/components/ui/button';
import { type AudioEstimateConsent, previewAudioPreparation, previewSoundEffect, previewCharacterReference, queuePreparation } from '@/lib/production/preparation-actions';
import type { CharacterReferenceEstimateConsent } from '@/lib/ai/character-reference-estimate';
import type { SeedAudioVersion } from '@/lib/ai/model-registry';
import type { PreparationKind } from '@/lib/ai/preparation';
import { transcriptAlignmentMessage } from '@/lib/ai/transcription';

export function PreparationPanel({ productionId, projectId, voices, assets, canEdit, referenceOnly = false, speechOnly = false, initialText = '', speakingSeconds, onPrepared }: {
  productionId: string;
  projectId: string;
  voices: Array<{ id: string; name: string; kind: string; stockModelName?: string; stockUsdPerCharacter?: number; status: string; state: string; sampleAssetIds: string[] }>;
  assets: Array<{ id: string; name: string; mimeType: string; state: string }>;
  canEdit: boolean;
  referenceOnly?: boolean;
  speechOnly?: boolean;
  initialText?: string;
  speakingSeconds?: number;
  onPrepared?: (assetId: string) => void;
}) {
  const availability=useQuery(api.preparation.musicAvailability,{});
  const [kind, setKind] = useState<PreparationKind>(referenceOnly ? 'CHARACTER_REFERENCE' : 'NARRATION');
  const [text, setText] = useState(initialText);
  const speechFit = speakingSeconds && ['NARRATION', 'VOICE_PREVIEW'].includes(kind) && text.trim() ? assessSpeechFit(text, speakingSeconds) : undefined;
  const [voiceId, setVoice] = useState('');
  const [primaryVoiceSampleAssetId, setPrimarySample] = useState('');
  const selectedVoice = voices.find(voice => voice.id === voiceId);
  const clone = (kind === 'NARRATION' || kind === 'VOICE_PREVIEW') && selectedVoice?.kind === 'CLONED';
  const scriptIssue = clone && text ? referenceScriptIssue(text) : '';
  const primarySamples = useQuery(api.voices.primarySamples, clone && voiceId ? { projectId: projectId as Id<'projects'>, voiceId: voiceId as Id<'voices'> } : 'skip');
  const [musicChoice,setMusicChoice] = useState<'CLIP'|'SCORE'>('CLIP');
  const [captionChoice,setCaptionChoice] = useState<'ORIGINAL'|'SCRIBE'|'VOXTRAL_SMALL'>('ORIGINAL');
  const [sourceAssetId, setSource] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [seedAudioVersion, setSeedAudioVersion] = useState<SeedAudioVersion>('1.5');
  const [sfxEstimate,setSfxEstimate]=useState<{requestHash:string;quoteFingerprint:string;expiresAt:number;maximumOriginalSeconds:120|360;baseProviderCeilingUsd:number;providerHoldUsd:number}>();
  const [sfxReviewed,setSfxReviewed]=useState(false);
  const [imageEstimate,setImageEstimate]=useState<CharacterReferenceEstimateConsent>();
  const [imageReviewed,setImageReviewed]=useState(false);
  const [jobId, setJob] = useState<string>();
  const submission = useRef<{ fingerprint: string; key: string } | null>(null);
  const state = useQuery(api.generationJobs.get, jobId ? { jobId: jobId as Id<'generationJobs'> } : 'skip');
  const job = state?.job;
  const speech = job?.request.preparationKind==='NARRATION'||job?.request.preparationKind==='VOICE_PREVIEW';
  const playback = useQuery(api.assetStorage.resolveAuthorizedMedia, speech&&job?.status==='COMPLETED'&&job.assetId?{assetId:job.assetId as Id<'assets'>}:'skip');
  const payload = { productionId, kind, text: kind === 'TRANSCRIPT' ? '' : text, ...(kind === 'MUSIC' ? {choice:musicChoice} : kind === 'TRANSCRIPT' ? {choice:captionChoice} : {}), ...(clone || kind === 'SFX' ? { seedAudioVersion } : {}), ...(kind==='CHARACTER_REFERENCE'&&imageEstimate?{imageEstimateConsent:imageEstimate}:{}), ...(kind === 'NARRATION' || kind === 'VOICE_PREVIEW' ? { voiceId, ...(clone ? { primaryVoiceSampleAssetId } : {}) } : {}), ...(kind === 'TRANSCRIPT' ? { sourceAssetId } : {}), ...(kind==='SFX'&&sfxEstimate?{sfxEstimateConsent:{requestHash:sfxEstimate.requestHash,quoteFingerprint:sfxEstimate.quoteFingerprint,maximumProviderHoldUsd:sfxEstimate.providerHoldUsd}}:{}) };
  // Quote expiry changes authorization, never the identity of an uncertain image request.
  const fingerprint = JSON.stringify(kind === 'CHARACTER_REFERENCE' ? { ...payload, imageEstimateConsent: undefined } : payload);
  const needsQuote = kind !== 'CHARACTER_REFERENCE' && kind !== 'SFX';
  const [review, setReview] = useState<{ fingerprint: string; estimate: AudioEstimateConsent }>();
  const price = needsQuote && review?.fingerprint === fingerprint ? review.estimate : undefined;
  const submitting = useRef(false);
  async function submit() {
    if (submitting.current || scriptIssue) return;
    submitting.current = true;
    setBusy(true); setError('');
    try {
      if(kind==='CHARACTER_REFERENCE'&&(!imageReviewed||!imageEstimate||imageEstimate.expiresAt<Date.now())){setError('Review a fresh reference-image estimate before generating.');return;}
      if(kind==='SFX'&&(!sfxReviewed||!sfxEstimate||sfxEstimate.expiresAt<Date.now())){setError('Review a fresh sound-effect estimate before generating.');return;}
      if (submission.current?.fingerprint !== fingerprint) submission.current = { fingerprint, key: `preparation:${crypto.randomUUID()}` };
      const request = { ...payload, idempotencyKey: submission.current.key };
      if (needsQuote && (!price || price.expiresAt <= Date.now())) {
        setReview(undefined);
        const preview = await previewAudioPreparation(request);
        if (preview.success) setReview({ fingerprint, estimate: preview.estimate });
        else setError(preview.error);
        return;
      }
      const result = await queuePreparation({ ...request, ...(price ? {audioEstimateConsent: price} : {}) });
      setReview(undefined);
      if (result.success) setJob(result.jobId); else { setError(result.error); if (kind==='CHARACTER_REFERENCE') { setImageEstimate(undefined); setImageReviewed(false); } }
    } catch {
      setError('Connection interrupted. Retry the same request to check its status.');
    } finally { submitting.current = false; setBusy(false); }
  }
  async function estimateImage(){setBusy(true);setError('');setImageReviewed(false);try{const result=await previewCharacterReference({productionId,text});if(result.success)setImageEstimate(result.estimate);else{setImageEstimate(undefined);setError(result.error);}}finally{setBusy(false);}}
  async function estimateSound(){setBusy(true);setError('');setSfxReviewed(false);try{const result=await previewSoundEffect({productionId,text,seedAudioVersion});if(result.success)setSfxEstimate(result.estimate);else{setSfxEstimate(undefined);setError(result.error);}}finally{setBusy(false);}}
  return <section className="space-y-4 rounded-2xl border border-white/15 bg-white/[0.03] p-5" aria-label={referenceOnly ? "Generate a character reference" : "Prepare project media"}>
    <div><h2 className="text-lg font-semibold">{referenceOnly ? 'Generate one original character reference' : speechOnly?'Prepare the voice first':'Prepare project media'}</h2><p className="mt-1 text-sm text-muted-foreground">{speechOnly?'Generate audio only. Listen for pronunciation, emotion and natural pauses. You can reuse the same take for the video.':'Create a reference image, prepare narration or transcribe audio in this project.'}</p></div>
    {!referenceOnly && !speechOnly && <label className="block text-sm">Preparation type<select value={kind} onChange={event => {setKind(event.target.value as PreparationKind);setSfxEstimate(undefined);setSfxReviewed(false);}} className="mt-1 block min-h-11 w-full rounded-lg border border-white/20 bg-background p-2"><option value="NARRATION">Narration</option><option value="VOICE_PREVIEW">Voice preview</option><option value="CHARACTER_REFERENCE">Reference image</option><option value="TRANSCRIPT">Transcribe recording</option><option value="MUSIC" disabled={!availability?.music}>Original music{!availability?.music?' · unavailable':''}</option><option value="SFX" disabled={!availability?.sfx}>Sound effect{!availability?.sfx?' · unavailable':''}</option></select></label>}
    {kind === 'TRANSCRIPT' && <label className="block text-sm">Transcription model
      <select className="mt-1 block min-h-11 w-full rounded-lg border border-white/20 bg-background p-2" value={captionChoice}
        disabled={busy} onChange={event=>setCaptionChoice(event.target.value as typeof captionChoice)}>
        <option value="ORIGINAL">Voxtral Mini 3.0</option>
        <option value="SCRIBE">ElevenLabs Scribe v3</option>
        <option value="VOXTRAL_SMALL">Voxtral Small 3.1</option>
      </select>
    </label>}
    {kind === 'TRANSCRIPT' && <p className="text-sm text-muted-foreground">If the model returns text without timestamps, you can still edit the transcript. Timed captions need verified timestamps.</p>}
    {kind === 'MUSIC' && <label className="block text-sm">Track length
      <select className="mt-1 block min-h-11 w-full rounded-lg border border-white/20 bg-background p-2" value={musicChoice}
        disabled={busy} onChange={event=>setMusicChoice(event.target.value as typeof musicChoice)}>
        <option value="CLIP">Short clip · Lyria 3</option>
        <option value="SCORE">Full track · Lyria 4</option>
      </select>
    </label>}
    {kind === 'TRANSCRIPT' ? <label className="block text-sm">Project recording<select value={sourceAssetId} onChange={event => setSource(event.target.value)} className="mt-1 block min-h-11 w-full rounded-lg border border-white/20 bg-background p-2"><option value="">Choose audio (up to 60 seconds)</option>{assets.filter(asset => asset.mimeType.startsWith('audio/')).map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)}</select></label> : <label className="block text-sm">{kind === 'CHARACTER_REFERENCE' ? 'Describe the reference image' : kind==='MUSIC'?'Describe the music, mood and instruments':kind==='SFX'?'Describe the sound effect':'Words to speak'}<textarea value={text} maxLength={clone ? undefined : kind==='SFX' ? 3000 : 4000} disabled={busy} onChange={event => {setText(event.target.value);setSfxEstimate(undefined);setSfxReviewed(false);setImageEstimate(undefined);setImageReviewed(false);}} rows={3} className="mt-1 block w-full rounded-lg border border-white/20 bg-background p-3" /></label>}
    {(kind === 'NARRATION' || kind === 'VOICE_PREVIEW') && <label className="block text-sm">Approved project voice<select value={voiceId} onChange={event => { setVoice(event.target.value); setPrimarySample(''); }} className="mt-1 block min-h-11 w-full rounded-lg border border-white/20 bg-background p-2"><option value="">Choose a voice</option>{voices.filter(voice => voice.status === 'READY' && ['APPROVED','LOCKED'].includes(voice.state) && voice.kind !== 'RECORDED').map(voice => <option key={voice.id} value={voice.id}>{voice.name} · {voice.stockModelName ?? voice.kind}</option>)}</select><span className="mt-1 block text-xs text-muted-foreground">Cloned voices require current consent and approved reference recordings. Use original recordings directly in the timeline.</span></label>}
    {(kind === 'NARRATION' || kind === 'VOICE_PREVIEW') && selectedVoice?.stockUsdPerCharacter && <p className="text-sm text-muted-foreground">
      {selectedVoice.stockModelName} · {text.trim().length} characters · estimated provider cost ${(Math.round(selectedVoice.stockUsdPerCharacter * 1e6) * text.trim().length / 1e6).toFixed(6)}
    </p>}
    {(kind === 'SFX' || clone) && <label className="block text-sm">Audio model
      <select className="mt-1 block min-h-11 w-full rounded-lg border border-white/20 bg-background p-2" disabled={busy}
        value={seedAudioVersion} onChange={event => { setSeedAudioVersion(event.target.value as SeedAudioVersion); setSfxEstimate(undefined); setSfxReviewed(false); }}>
        <option value="1.5">Seed Audio 1.5 · up to 6 minutes</option>
        <option value="1.0">Seed Audio 1.0 · up to 2 minutes</option>
      </select>
      {clone && <span className="mt-1 block text-xs text-muted-foreground">Speech costs $0.15 per generated minute. The provider budget reserves up to {seedAudioVersion === '1.5' ? '$0.90' : '$0.30'} per request.</span>}
    </label>}
    {clone && <label className="block text-sm">Primary approved voice recording<select value={primaryVoiceSampleAssetId} onChange={event => setPrimarySample(event.target.value)} className="mt-1 block min-h-11 w-full rounded-lg border border-white/20 bg-background p-2"><option value="">Choose one recording (up to 30 seconds)</option>{(primarySamples ?? []).map(asset => <option key={asset.assetId} value={asset.assetId}>{asset.name}</option>)}</select><span className="mt-1 block text-xs text-muted-foreground">We’ll request one speaker with the same accent and pacing throughout, without music. For an exact match, use the recording itself.</span></label>}
    {kind==='CHARACTER_REFERENCE'&&<div className="space-y-3 text-sm"><p className="text-muted-foreground">Describe an original character, outfit, visible face and framing. The image is saved as a draft; review and approve it before creating the character. No image is generated until you confirm the estimate and click Generate.</p><Button type="button" onClick={estimateImage} disabled={!canEdit||busy||!text.trim()}>Review reference-image estimate</Button>{imageEstimate&&<><p>Maximum amount held ${imageEstimate.maximumProviderCostUsd.toFixed(4)} · estimate valid for 30 seconds. Actual charge is recorded when returned.</p><label className="flex items-start gap-3"><input type="checkbox" checked={imageReviewed} onChange={event=>setImageReviewed(event.target.checked)} className="mt-1"/>I reviewed this estimate and approve one image request within this maximum amount.</label></>}</div>}
    {kind==='MUSIC'&&musicChoice==='SCORE'&&<p className="text-sm text-muted-foreground">An original track costs $0.10. We reserve up to $0.13 and check that the result runs between 45 seconds and five minutes. Include your target length in the prompt and check the measured result before using it.</p>}
    {kind==='MUSIC'&&musicChoice==='CLIP'&&<p className="text-sm text-muted-foreground">Creates one music clip for review, usually around 30 seconds. We measure the actual length, which may be shorter. The listed price is $0.04, with up to $0.052 held for the request. Instructions can guide the sound but cannot guarantee exact timing or a particular voice. If an accepted request is interrupted, an administrator may need to check it. It will not be bought again automatically.</p>}
    {kind==='SFX'&&<div className="space-y-3 text-sm"><p className="text-muted-foreground">Describe the moment and the sound, such as a quiet glass touching a wooden table at 2 seconds. Timing is approximate. Review the draft before using it in an episode.</p><Button onClick={estimateSound} disabled={!canEdit||busy||!availability?.sfx||!text.trim()}>Review sound-effect estimate</Button>{sfxEstimate&&<><p>Length is variable, up to {sfxEstimate.maximumOriginalSeconds} seconds. Provider base ceiling ${sfxEstimate.baseProviderCeilingUsd.toFixed(2)} · maximum amount held ${sfxEstimate.providerHoldUsd.toFixed(6)}. Actual charge is shown when reported.</p><label className="flex items-start gap-3"><input type="checkbox" checked={sfxReviewed} onChange={event=>setSfxReviewed(event.target.checked)} className="mt-1"/>I reviewed this estimate and approve one sound effect within this maximum amount.</label></>}</div>}
    {scriptIssue && <p role="alert" className="text-sm text-red-300">{scriptIssue}</p>}
    {speechFit ? <p role="status" className="text-sm">{speechFit.message}</p> : null}
    {price && <p role="status" className="text-sm">
      {price.model} · Hold up to ${price.maximumProviderCostUsd.toFixed(6)} · 1 credit.
      {' '}Valid until {new Date(price.expiresAt).toLocaleTimeString()}. Expired prices refresh before purchase.
    </p>}
    <Button onClick={submit} disabled={!canEdit || busy || !!scriptIssue || speechFit?.fits === false || kind==='CHARACTER_REFERENCE'&&(!imageEstimate||!imageReviewed)||kind==='SFX'&&(!availability?.sfx||!sfxEstimate||!sfxReviewed)||kind==='MUSIC'&&!availability?.music || (clone && (!primaryVoiceSampleAssetId || !primarySamples?.some(sample => sample.assetId === primaryVoiceSampleAssetId))) || (kind === 'TRANSCRIPT' ? !sourceAssetId : !text.trim()) || ((kind === 'NARRATION' || kind === 'VOICE_PREVIEW') && !voiceId)}>{busy ? 'Working…' : kind==='CHARACTER_REFERENCE'&&imageEstimate?`Generate reference image · reserve up to $${imageEstimate.maximumProviderCostUsd.toFixed(4)}`:kind==='SFX'&&sfxEstimate?`Generate sound effect · reserve up to $${sfxEstimate.providerHoldUsd.toFixed(6)}`:!needsQuote?'Queue preparation':price?'Confirm audio · up to $'+price.maximumProviderCostUsd.toFixed(6):'Review audio cost'}</Button>
    {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
    {job && <div role="status" className="space-y-2 text-sm"><p>{job.status} · {Math.round(job.progress || 0)}% · {typeof job.estimatedProviderCostUsd === 'number' ? `Provider estimate $${job.estimatedProviderCostUsd.toFixed(6)}` : 'Provider estimate pending'}</p>{typeof job.providerCostUsd === 'number' && <p>Provider receipt ${job.providerCostUsd.toFixed(6)}</p>}{job.request.preparationKind==='SFX'&&typeof job.providerCostUsd!=='number'&&<p>Provider charge not yet reported.</p>}{job.errorMessage && <p>{job.errorMessage}</p>}{job.transcriptText && <p className="whitespace-pre-wrap">{job.transcriptText}</p>}{job.transcriptAlignmentStatus && <p>{transcriptAlignmentMessage(job.transcriptAlignmentStatus)}</p>}{typeof job.actualDurationSeconds === 'number' && <p>Actual {job.request.preparationKind==='SFX'?'sound-effect':speech?'speech':'music'} duration {job.actualDurationSeconds.toFixed(3)} seconds{job.request.preparationKind==='SFX'?' · variable length':job.nominalDurationSeconds===30?' · nominal 30 seconds':' · full track'}. Review before use.</p>}
      {playback?.url && playback.assetId === job.assetId && (state?.reference
        ? <VoiceComparison key={job.assetId} originalId={state.reference} takeUrl={playback.url} />
        : <audio key={job.assetId} src={playback.url} controls className="w-full" aria-label="Preview generated speech"/>)}
      {job.assetId && <><p>Prepared media is saved in the project library. Review it before use.</p>{!onPrepared && !referenceOnly && job.status==='COMPLETED' && state?.reference && <a className="inline-flex min-h-11 items-center text-primary underline" href="#presenter">Set up a talking avatar →</a>}{onPrepared && job.status==='COMPLETED' ? <Button type="button" variant="secondary" onClick={()=>onPrepared(String(job.assetId))}>{referenceOnly ? 'Review this prepared image' : 'Select for voice review'}</Button> : null}</>}</div>}
  </section>;
}
