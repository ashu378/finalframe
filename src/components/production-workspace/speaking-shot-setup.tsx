'use client';
import { useRef, useState } from 'react';
import { useAction, useMutation } from 'convex/react';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { useRouter } from 'next/navigation';
import { assessSpeechFit } from '@/lib/production/ugc-brief';
import type { ShotControlView, ShotOperationControls, WorkspaceControlData } from '@/lib/production/workspace-controls';
import { Button } from '@/components/ui/button';
import { ApprovalControls, controlInput } from './resource-approval-controls';
import { usePortraitReview } from '../production/presenter-media';
import { PreparationPanel } from './preparation-panel';

import { StepProgress } from './step-progress';
import { speechLabels } from './speech-takes';
import { OUTPUT_PRESETS, type OutputPreset } from '../../../renderer/src/output-presets';
import { REVIEWED_OPERATION_CONTRACTS as rates } from '@/lib/ai/model-registry';
import { videoBudgetReservationUsd } from '../../../convex/generationWorkerContracts';

export type SpeechTiming = { seconds:number; preset?: OutputPreset; guide?:string };
export function SpeakingShotSetup({ data, shot, disabled, onSelect }: { data: WorkspaceControlData; shot?: ShotControlView; disabled: boolean; onSelect: (controls: ShotOperationControls, timing: SpeechTiming) => void }) {
  const router = useRouter();
  const measureAudio = useAction(api.audioCertificates.prepareSource), measurePortrait = useAction(api.imageCertificates.prepareSource);
  const fitRecording = useMutation(api.productions.fitTalkingShotToRecording);
  const [verifiedAudioId, setVerifiedAudioId] = useState('');
  const [measurement, setMeasurement] = useState(''), [measuring, setMeasuring] = useState(false);
  async function verifySavedInputs() {
    if (!shot) return;
    setMeasuring(true); setMeasurement(''); setVerifiedAudioId('');
    try { const args = { productionId: data.productionId as Id<'productions'>, shotId: shot.id as Id<'shots'> }; const audio = await measureAudio(args); const image = await measurePortrait(args); setVerifiedAudioId(audio.assetId); setMeasurement(`Portrait ${image.width} × ${image.height}. Verified recording: ${audio.durationSeconds.toFixed(3)} seconds. Saved shot: ${shot.durationSeconds} seconds. ${Math.abs(audio.durationSeconds-shot.durationSeconds)<=1/30?'Timing matches.':'Change the draft shot length to the complete recording before approval.'}`); router.refresh(); }
    catch { setMeasurement('Verification could not finish. Save the lip-sync settings, approve both source assets and check that the media worker is available. No generation was purchased.'); }
    finally { setMeasuring(false); }
  }
  const saved = shot?.operationControls.avatarPerformance;
  const [profile, setProfile] = useState<'legacy' | 'avatar6' | 'avatar6Turbo'>(saved?.profile ?? (shot?.operationControls.operation==='LIP_SYNC'?'legacy':'avatar6'));
  const [resolution, setResolution] = useState<'1080p' | '2K'>(saved?.resolution ?? '1080p');
  const [motionPrompt, setMotionPrompt] = useState(saved?.motionPrompt ?? 'Speak to one person at the lens. Let the emphasis in the recording guide your expression. Breathe naturally between phrases, keep your shoulders relaxed and finish quietly. Avoid repeated nods or exaggerated mouth movements.');
  const [permitted, setPermitted] = useState(false);
  const [portraitId, setPortrait] = useState(saved?.portraitAssetId ?? ''), [audioId, setAudio] = useState(saved?.recordingAssetId ?? '');
  function changeSource(setId: (value: string) => void, value: string) {
    if(setId===setAudio) { setSeconds(0); setPlaybackError(false); }
    setId(value);
    setHeard('');
    setVoiceAccepted(false);
    setPermitted(false);
    setVerifiedAudioId('');
    setMeasurement('');
  }
  const portrait = data.assets.find(asset => asset.id === portraitId), audio = data.assets.find(asset => asset.id === audioId);
  const [open,setOpen]=useState(!shot);
  const photo=usePortraitReview(open&&portrait?.url?portrait.url:undefined);
  const [heard,setHeard]=useState('');
  const [voiceAccepted, setVoiceAccepted] = useState(false);
  const ready=photo.ready && Boolean(audio?.url) && heard===audioId && voiceAccepted;
  const approved = (state?: string) => state === 'APPROVED' || state === 'LOCKED';
  const [guide,setGuide] = useState('');
  const needsGuide = !shot && Boolean(data.episodeId);
  const guides = (data.bibles ?? []).filter(g => approved(g.state));
  const guideReady = !needsGuide || guide==='blank' || guides.some(g => g.id===guide);
  const [step,setStep] = useState(0);
  const [seconds,setSeconds] = useState(0);
  const [playbackError,setPlaybackError] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  function go(next:number) {
    panel.current?.querySelectorAll('audio').forEach(el => el.pause());
    setStep(next);
    panel.current?.focus({preventScroll:true});
    panel.current?.scrollIntoView({block:'nearest'});
  }
  const size = photo.dimensions;
  const preset = size && OUTPUT_PRESETS.find(p => {
    const [w,h] = p.aspectRatio.split(':').map(Number);
    return Math.abs(size.width*h-size.height*w)<=Math.max(w,h);
  });
  const photoIssue = size && (Math.max(size.width,size.height)>=2000 || (!shot && !preset));
  const labels = speechLabels(data.assets);
  const recordings = data.assets.filter(a=>['audio/wav','audio/x-wav','audio/mpeg','audio/mp3'].includes(a.mimeType))
    .sort((a,b)=>(b.createdAt??0)-(a.createdAt??0));
  const rate = profile==='legacy' ? rates.suppliedAudioAvatar.rateUsdPerSecond :
    rates[profile].rates[resolution==='2K'?'duration_seconds_2k':'duration_seconds_1080p'];
  const price = Math.ceil(seconds+1/16000)*Math.round(rate*1e6)/1e6;
  const validLength = seconds>0 && seconds<=60;
  const complete = ready && !photoIssue && validLength && approved(portrait?.state) && approved(audio?.state);
  const estimate = validLength && <p aria-live="polite" className="rounded-xl bg-secondary/60 p-3 text-sm">
    {seconds.toFixed(2)} s · Estimated render <strong>${price.toFixed(2)}</strong> · Final Frame hold up to ${(Math.ceil(videoBudgetReservationUsd(price)*100)/100).toFixed(2)}
    <span className="mt-1 block text-xs text-muted-foreground">Saving a draft is free. OpenRouter may temporarily reserve more than this estimate.</span>
  </p>;
  const content = <div className="space-y-4 outline-none" ref={panel} tabIndex={-1}>
    <StepProgress step={step} labels={['Photo','Voice','Motion & cost']}/>
    <div hidden={step!==0} className="space-y-4">
      <label className="block font-medium">Who’s speaking?
        <select className={controlInput} disabled={disabled} value={portraitId} onChange={e=>changeSource(setPortrait,e.target.value)}>
          <option value="">Choose a solo portrait</option>
          {data.assets.filter(a=>['image/png','image/jpeg'].includes(a.mimeType)).map(a=><option key={a.id} value={a.id}>{a.name} · {a.state.toLowerCase()}</option>)}
        </select>
      </label>
      {portrait ? <>
        <div className="flex items-center gap-4">
          {portrait.url && open && <img src={portrait.url} alt="Talking shot portrait" className="h-36 w-28 rounded-lg object-contain"/>}
          <p role="status" className="text-sm">{!portrait.url?'Photo unavailable.': photo.error || (photoIssue ?
            'Use a standard crop such as 1080 × 1920. Keep each side under 2,000 pixels.' :
            photo.ready ? 'One face detected. Check eye contact and a clear view of the mouth.' : 'Checking portrait…')}</p>
        </div>
        {!approved(portrait.state) && <ApprovalControls data={data} resourceType="asset" resourceId={portrait.id} state={portrait.state}/>}
      </> : <p className="text-sm text-muted-foreground">Choose one person looking at the camera, with their mouth clearly visible.</p>}
      {!shot && <a className="inline-flex min-h-11 items-center text-sm text-primary underline" href="#files">Upload another photo</a>}
      <div className="flex justify-end"><Button type="button" disabled={!photo.ready || Boolean(photoIssue) || !approved(portrait?.state)} onClick={()=>go(1)}>Next · Voice →</Button></div>
    </div>
    <div hidden={step!==1} className="space-y-4">
      {shot?.dialogueSegments?.map((line,i)=><p key={i} className="text-sm">Line {i+1} · {assessSpeechFit(line.text,line.durationSeconds).message}</p>)}
      <label className="block font-medium">What should they say?
        <select className={controlInput} disabled={disabled} value={audioId} onChange={e=>changeSource(setAudio,e.target.value)}>
          <option value="">Choose recorded or generated speech</option>
          {recordings.map(a=><option key={a.id} value={a.id}>{labels.get(a.id)}{a.name} · {a.state.toLowerCase()}</option>)}
        </select>
      </label>
      {audio?.url ? <>
        <audio key={audioId} controls preload="metadata" src={audio.url} onError={()=>setPlaybackError(true)}
          onLoadedMetadata={e=>setSeconds(e.currentTarget.duration)} onEnded={e=>{
            const {played,duration}=e.currentTarget;
            setSeconds(duration);
            if(played.length===1 && played.start(0)<=0.1 && played.end(0)>=duration-0.1) setHeard(audioId);
          }} aria-label="Review the complete selected speech" className="w-full"/>
        {playbackError ? <p role="alert">Couldn’t play this file. Try another WAV or MP3.</p> :
          seconds>60 ? <p role="alert">Choose a recording up to 60 seconds long.</p> :
          heard===audioId ? <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={voiceAccepted} onChange={e=>{setVoiceAccepted(e.target.checked);setPermitted(false);}}/>
            The voice sounds like the intended speaker from the first word to the last.
          </label> : <p className="text-sm">Listen from start to finish. Check the voice still sounds right on the last line.</p>}
        {!approved(audio.state) && <ApprovalControls data={data} resourceType="asset" resourceId={audio.id} state={audio.state}/>}
        {step===1 && estimate}
      </> : <p className="text-sm text-muted-foreground">{audio?'Recording unavailable. Choose another file.':'Use an existing WAV or MP3 to keep the exact performance.'}</p>}
      {!shot && <a className="inline-flex min-h-11 items-center text-sm text-primary underline" href="#files">Upload a recording</a>}
      <details><summary className="min-h-11 cursor-pointer text-sm">Generate speech from a script</summary>
        <PreparationPanel productionId={data.productionId} projectId={data.projectId} voices={data.voices} assets={data.assets} canEdit={!disabled} speechOnly initialText={shot?.dialogueSegments?.map(line=>line.text).join(' ')??''} speakingSeconds={shot?.durationSeconds} onPrepared={id=>{changeSource(setAudio,id);router.refresh();}}/>
      </details>
      <div className="flex flex-wrap justify-between gap-2">
        <Button type="button" variant="secondary" onClick={()=>go(0)}>Back</Button>
        <Button type="button" disabled={!complete} onClick={()=>go(2)}>Next · Motion →</Button>
      </div>
    </div>
    <div hidden={step!==2} className="space-y-4">
      <p className="text-sm text-muted-foreground">{portrait?.name} · {labels.get(audioId)}{audio?.name}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">Presenter model
          <select className={controlInput} disabled={disabled} value={profile} onChange={e=>{setProfile(e.target.value as typeof profile);setPermitted(false);}}>
            {shot && <option value="legacy">HeyGen Avatar IV</option>}
            <option value="avatar6">HeyGen Avatar 6</option>
            <option value="avatar6Turbo">HeyGen Avatar 6 Turbo</option>
          </select>
        </label>
        {profile!=='legacy' && <label className="block text-sm">Resolution
          <select disabled={disabled} className={controlInput} value={resolution} onChange={e=>{setResolution(e.target.value as typeof resolution);setPermitted(false);}}>
            <option value="1080p">1080p</option><option value="2K">2K</option>
          </select>
        </label>}
      </div>
      {profile!=='legacy' && <label className="block text-sm">Acting direction (optional)
        <textarea disabled={disabled} rows={3} maxLength={600} className={controlInput} value={motionPrompt} onChange={e=>{setMotionPrompt(e.target.value);setPermitted(false);}}/>
      </label>}
      {needsGuide && <label className="block text-sm">Episode story guide
        <select className={controlInput} value={guide} disabled={disabled} onChange={e=>setGuide(e.target.value)}>
          <option value="">Choose a guide for this episode</option>
          {guides.map(g=><option key={g.id} value={g.id}>Guide {g.versionNumber} · {g.snapshot.story?.slice(0,70)||'No story notes'}</option>)}
          <option value="blank">Create and approve an empty guide for this standalone clip</option>
        </select>
      </label>}
      {step===2 && estimate}
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={permitted} disabled={disabled || !complete} onChange={e=>setPermitted(e.target.checked)}/>
        I have permission to animate this person and use this recording for this performance through OpenRouter and HeyGen.
      </label>
      <div className="flex flex-wrap justify-between gap-2">
        <Button type="button" variant="secondary" onClick={()=>go(1)}>Back</Button>
        <Button type="button" disabled={disabled || !complete || !permitted || !guideReady} onClick={()=>onSelect({
          ...(profile!=='legacy'? {avatarPerformance:{profile,resolution,motionPrompt:motionPrompt.trim(),permissionConfirmed:true as const,portraitAssetId:portraitId,recordingAssetId:audioId}} : {}),
          operation:'LIP_SYNC', audioPolicy:'USE_RECORDING', referenceAssetIds:[portraitId,audioId], firstFrameAssetId:'',lastFrameAssetId:'',
          referenceBindings:[{assetId:portraitId,alias:'speaker',role:'IDENTITY'},{assetId:audioId,alias:'speech',role:'RECORDING'}]
        },{seconds,preset,guide:needsGuide?guide:undefined})}>{shot?'Use these inputs for the talking shot':'Save talking draft'}</Button>
      </div>
    </div>
    {shot?.operationControls.operation === 'LIP_SYNC' ? <Button type="button" variant="secondary" disabled={!data.canEdit || measuring} onClick={() => void verifySavedInputs()}>{measuring?'Checking saved inputs…':'Verify saved portrait and recording · no AI cost'}</Button> : null}
    {shot && verifiedAudioId && !disabled ? <Button type="button" variant="secondary" disabled={measuring} onClick={async () => { setMeasuring(true); try { const result = await fitRecording({productionId:data.productionId as Id<'productions'>,shotId:shot.id as Id<'shots'>,expectedAudioAssetId:verifiedAudioId as Id<'assets'>}); setMeasurement(`Draft updated: talking shot ${result.shotSeconds.toFixed(3)} seconds; whole video ${result.productionSeconds.toFixed(3)} seconds. Review the new timing before approval.`); router.refresh(); } catch { setMeasurement('The draft could not be retimed. Review any dialogue windows or locks, and verify the saved recording again. Approved plans stay unchanged.'); } finally { setMeasuring(false); } }}>Match draft length to this complete recording</Button> : null}
    {measurement ? <p role="status" className="text-sm">{measurement}</p> : null}

  </div>;
  return shot ? <details onToggle={e=>{if(e.target===e.currentTarget)setOpen(e.currentTarget.open)}} className="space-y-4 rounded-xl border border-border p-4">
    <summary className="min-h-11 cursor-pointer font-semibold">Create a speaking shot</summary>
    {content}
  </details> : content;
}
