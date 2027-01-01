'use client';
import { useState } from 'react';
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

export function SpeakingShotSetup({ data, shot, disabled, onSelect }: { data: WorkspaceControlData; shot: ShotControlView; disabled: boolean; onSelect: (controls: ShotOperationControls) => void }) {
  const router = useRouter();
  const measureAudio = useAction(api.audioCertificates.prepareSource), measurePortrait = useAction(api.imageCertificates.prepareSource);
  const fitRecording = useMutation(api.productions.fitTalkingShotToRecording);
  const [verifiedAudioId, setVerifiedAudioId] = useState('');
  const [measurement, setMeasurement] = useState(''), [measuring, setMeasuring] = useState(false);
  async function verifySavedInputs() {
    setMeasuring(true); setMeasurement(''); setVerifiedAudioId('');
    try { const args = { productionId: data.productionId as Id<'productions'>, shotId: shot.id as Id<'shots'> }; const audio = await measureAudio(args); const image = await measurePortrait(args); setVerifiedAudioId(audio.assetId); setMeasurement(`Portrait ${image.width} × ${image.height}. Verified recording: ${audio.durationSeconds.toFixed(3)} seconds. Saved shot: ${shot.durationSeconds} seconds. ${Math.abs(audio.durationSeconds-shot.durationSeconds)<=1/30?'Timing matches.':'Change the draft shot length to the complete recording before approval.'}`); router.refresh(); }
    catch { setMeasurement('Verification could not finish. Save the lip-sync settings, approve both source assets and check that the media worker is available. No generation was purchased.'); }
    finally { setMeasuring(false); }
  }
  const saved = shot.operationControls.avatarPerformance;
  const [profile, setProfile] = useState<'legacy' | 'avatar6' | 'avatar6Turbo'>(saved?.profile ?? (shot.operationControls.operation==='LIP_SYNC'?'legacy':'avatar6'));
  const [resolution, setResolution] = useState<'1080p' | '2K'>(saved?.resolution ?? '1080p');
  const [motionPrompt, setMotionPrompt] = useState(saved?.motionPrompt ?? 'Speak to one person at the lens. Let the emphasis in the recording guide your expression. Breathe naturally between phrases, keep your shoulders relaxed and finish quietly. Avoid repeated nods or exaggerated mouth movements.');
  const [permitted, setPermitted] = useState(false);
  const [portraitId, setPortrait] = useState(saved?.portraitAssetId ?? ''), [audioId, setAudio] = useState(saved?.recordingAssetId ?? '');
  function changeSource(setId: (value: string) => void, value: string) {
    setId(value);
    setHeard('');
    setVoiceAccepted(false);
    setPermitted(false);
    setVerifiedAudioId('');
    setMeasurement('');
  }
  const portrait = data.assets.find(asset => asset.id === portraitId), audio = data.assets.find(asset => asset.id === audioId);
  const [open,setOpen]=useState(false);
  const photo=usePortraitReview(open&&portrait?.url?portrait.url:undefined);
  const [heard,setHeard]=useState('');
  const [voiceAccepted, setVoiceAccepted] = useState(false);
  const ready=photo.ready && Boolean(audio?.url) && heard===audioId && voiceAccepted;
  const approved = (state?: string) => state === 'APPROVED' || state === 'LOCKED';
  return <details onToggle={e=>{if(e.target===e.currentTarget)setOpen(e.currentTarget.open)}} className="space-y-4 rounded-xl border border-border p-4">
    <summary className="min-h-11 cursor-pointer font-semibold">Create a speaking shot</summary>
    <p className="text-sm leading-6 text-muted-foreground">A voiceover plays over pictures. Lip sync makes one pictured character speak the selected recording. Use a separate talking shot for each speaker; this does not transfer a group performance or animate every mouth in a group photo.</p>
    {shot.dialogueSegments?.map((line, index) => <p key={index} className="text-sm">Line {index + 1}: {assessSpeechFit(line.text, line.durationSeconds).message}</p>)}
    <details><summary className="min-h-11 cursor-pointer text-sm">1. Optional · Generate speech for a new script</summary><PreparationPanel productionId={data.productionId} projectId={data.projectId} voices={data.voices} assets={data.assets} canEdit={!disabled} speechOnly initialText={shot.dialogueSegments?.map(line => line.text).join(' ') ?? ''} speakingSeconds={shot.durationSeconds} onPrepared={id => { changeSource(setAudio, id); router.refresh(); }}/></details>
    <label className="block text-sm">2. Choose the portrait<select className={controlInput} disabled={disabled} value={portraitId} onChange={e => changeSource(setPortrait, e.target.value)}><option value="">One person, with a clear visible mouth</option>{data.assets.filter(asset => ['image/png', 'image/jpeg'].includes(asset.mimeType)).map(asset => <option key={asset.id} value={asset.id}>{asset.name} · {asset.state.toLowerCase()}</option>)}</select></label>
    {portrait&&<div className="flex items-center gap-3">
        {portrait.url&&open&&<img src={portrait.url} alt="Talking shot portrait" className="h-28 w-24 rounded-lg object-contain"/>}
        <p role="status" className="text-sm">{!portrait.url?'Portrait unavailable. Choose another photo.':photo.error || (photo.ready?'One face detected. Confirm the framing and eye contact.':'Checking portrait…')}</p>
    </div>}
    <p className="text-sm text-muted-foreground">Already recorded your lines? Choose your original audio below to keep every word in your own voice without buying speech generation.</p>
    <label className="block text-sm">3. Choose the exact complete recording<select className={controlInput} disabled={disabled} value={audioId} onChange={e => changeSource(setAudio, e.target.value)}><option value="">Choose spoken WAV or MP3 audio</option>{data.assets.filter(asset => ['audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp3'].includes(asset.mimeType)).map(asset => <option key={asset.id} value={asset.id}>{asset.name} · {asset.state.toLowerCase()}</option>)}</select></label>
    {audio?.url&&<div><audio key={audioId} controls preload="none" src={audio.url} onEnded={event => {
      const { played, duration } = event.currentTarget;
      if (played.length === 1 && played.start(0) <= 0.1 && played.end(0) >= duration - 0.1) setHeard(audioId);
    }} aria-label="Review the complete selected speech" className="w-full"/>
    {heard===audioId ? <label className="mt-3 flex items-start gap-2 text-sm">
      <input type="checkbox" checked={voiceAccepted} onChange={e => {setVoiceAccepted(e.target.checked); setPermitted(false);}} />
      The voice sounds like the intended speaker from the first word to the last.
    </label> : <p className="text-sm">Play the full recording without skipping. If the voice changes, choose a different take.</p>}</div>}
    <label className="block text-sm">4. Choose a presenter model
      <select className={controlInput} disabled={disabled} value={profile} onChange={e => { setProfile(e.target.value as typeof profile); setPermitted(false); }}>
        <option value="legacy">HeyGen Avatar IV</option>
        <option value="avatar6">HeyGen Avatar 6</option>
        <option value="avatar6Turbo">HeyGen Avatar 6 Turbo</option>
      </select>
    </label>
    {profile !== 'legacy' ? <fieldset disabled={disabled} className="space-y-3 rounded-lg border border-border p-3">
      <p className="text-xs leading-5 text-muted-foreground">Use a PNG or JPEG of one person looking into the lens. Match the shot’s shape, such as 1080 × 1920 for vertical. Each side must be under 2,000 pixels. Choose up to 60 seconds of speech. Your studio must review this model before generation.</p>
      <label className="block text-sm">Output resolution
        <select className={controlInput} value={resolution} onChange={e => setResolution(e.target.value as typeof resolution)}>
          <option value="1080p">1080p</option><option value="2K">2K</option>
        </select>
      </label>
      <label className="block text-sm">Acting direction (optional)
        <textarea rows={2} maxLength={600} className={controlInput} placeholder="A small smile on the last line, then relax." value={motionPrompt} onChange={e => { setMotionPrompt(e.target.value); setPermitted(false); }} />
      </label>
      <p className="text-xs leading-5 text-muted-foreground">The recording supplies every word. Final Frame requests subtle motion and steady eye contact.</p>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={permitted} disabled={!ready} onChange={e => setPermitted(e.target.checked)} />
        I have permission to animate this person and use this recording for this performance through OpenRouter and HeyGen.
      </label>
    </fieldset> : null}

    {portrait ? <ApprovalControls data={data} resourceType="asset" resourceId={portrait.id} state={portrait.state}/> : null}
    {audio ? <ApprovalControls data={data} resourceType="asset" resourceId={audio.id} state={audio.state}/> : null}
    <p className="text-xs leading-5 text-muted-foreground">Review the selected portrait in the project library and listen to every word. The approved audio controls the talking-video length. Before approving the plan, match this shot to the measured recording. FinalFrame checks image/audio format, duration, permissions, route and price again before purchase.</p>
    <Button type="button" disabled={disabled || !ready || !approved(portrait?.state) || !approved(audio?.state) || (profile !== 'legacy' && !permitted)} onClick={() => onSelect({
      ...(profile !== 'legacy' ? { avatarPerformance: { profile, resolution, motionPrompt: motionPrompt.trim(), permissionConfirmed: true as const, portraitAssetId: portraitId, recordingAssetId: audioId } } : {}),
      operation: 'LIP_SYNC', audioPolicy: 'USE_RECORDING', referenceAssetIds: [portraitId, audioId], firstFrameAssetId: '', lastFrameAssetId: '', referenceBindings: [{ assetId: portraitId, alias: 'speaker', role: 'IDENTITY' }, { assetId: audioId, alias: 'speech', role: 'RECORDING' }] })}>Use these inputs for the talking shot</Button>
    {shot.operationControls.operation === 'LIP_SYNC' ? <Button type="button" variant="secondary" disabled={!data.canEdit || measuring} onClick={() => void verifySavedInputs()}>{measuring?'Checking saved inputs…':'Verify saved portrait and recording · no AI cost'}</Button> : null}
    {verifiedAudioId && !disabled ? <Button type="button" variant="secondary" disabled={measuring} onClick={async () => { setMeasuring(true); try { const result = await fitRecording({productionId:data.productionId as Id<'productions'>,shotId:shot.id as Id<'shots'>,expectedAudioAssetId:verifiedAudioId as Id<'assets'>}); setMeasurement(`Draft updated: talking shot ${result.shotSeconds.toFixed(3)} seconds; whole video ${result.productionSeconds.toFixed(3)} seconds. Review the new timing before approval.`); router.refresh(); } catch { setMeasurement('The draft could not be retimed. Review any dialogue windows or locks, and verify the saved recording again. Approved plans stay unchanged.'); } finally { setMeasuring(false); } }}>Match draft length to this complete recording</Button> : null}
    {measurement ? <p role="status" className="text-sm">{measurement}</p> : null}

    <p className="text-xs text-muted-foreground">This saves draft settings only. Approve the plan and review the generation estimate separately.</p>
  </details>;
}
