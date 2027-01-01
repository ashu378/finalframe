'use client';
import Image from 'next/image';
import { useRef, useState } from 'react';
import { StepProgress } from './step-progress';
import { useRouter } from 'next/navigation';
import { useQuery } from 'convex/react';
import { makeFunctionReference } from 'convex/server';
import type { Id } from '../../../convex/_generated/dataModel';
import { Button } from '@/components/ui/button';
import { UploadButton } from '@/components/assets/upload-button';
import { createGuidedBible, createGuidedCharacter } from '@/lib/production/character-setup-actions';
import type { WorkspaceControlData } from '@/lib/production/workspace-controls';
import { ApprovalControls, controlInput } from './resource-approval-controls';
import { PreparationPanel } from './preparation-panel';
const suggestionsRef = makeFunctionReference<'query', {projectId:Id<'projects'>;productionId:Id<'productions'>}, Array<{name:string;description:string}>>('characterSetup:suggestions');
const approved = (state?: string) => state === 'APPROVED' || state === 'LOCKED';
function useRequestKey() { const request = useRef<{ fingerprint: string; key: string } | null>(null); return (input: unknown) => { const fingerprint = JSON.stringify(input); if (request.current?.fingerprint !== fingerprint) request.current = { fingerprint, key: crypto.randomUUID() }; return request.current.key; }; }

/** Explicit beginner steps alongside the independent professional editor.
 * Rendering or visiting this panel never writes, approves or purchases media. */
export function GuidedCharacterSetup({ data }: { data: WorkspaceControlData }) {
  const router = useRouter();
  const suggestions = useQuery(suggestionsRef,data.canEdit?{projectId:data.projectId as Id<'projects'>,productionId:data.productionId as Id<'productions'>}:'skip');
  const [mode, setMode] = useState<'UPLOAD' | 'GENERATE'>('UPLOAD');
  const [imageId, setImageId] = useState('');
  const [additionalImageIds, setAdditionalImageIds] = useState<string[]>([]);
  const [name, setName] = useState(''), [description, setDescription] = useState(''), [voiceId, setVoiceId] = useState('');
  const [characterId, setCharacterId] = useState('');
  const [sourceBibleId, setSourceBibleId] = useState(''), [rules, setRules] = useState(''), [story, setStory] = useState(''), [style, setStyle] = useState('');
  const [createdBible, setCreatedBible] = useState<{ bibleId: string; versionNumber: number }>();
  const [pending, setPending] = useState(false), [error, setError] = useState('');
  const inFlight = useRef(false), characterKey = useRequestKey(), bibleKey = useRequestKey();
  const images = data.assets.filter(asset => ['image/png', 'image/jpeg', 'image/webp'].includes(asset.mimeType));
  const image = images.find(asset => asset.id === imageId), voice = data.voices.find(item => item.id === voiceId);
  const characters = data.resources.filter(resource => resource.kind === 'CHARACTER');
  const character = characters.find(item => item.id === characterId);
  const bible = data.bibles.find(item => item.id === createdBible?.bibleId);
  async function saveCharacter() {
    if (inFlight.current) return; inFlight.current = true; setPending(true); setError('');
    try {
      const input = { projectId: data.projectId, productionId: data.productionId, projectExternalId: data.projectExternalId, name, description, imageAssetId: imageId, additionalImageAssetIds: additionalImageIds.filter(id => id !== imageId), ...(voiceId ? { voiceId, ...(voice?.voiceVersionId ? { voiceVersionId: voice.voiceVersionId } : {}) } : {}) };
      const saved = await createGuidedCharacter({ ...input, idempotencyKey: characterKey(input) });
      if (!saved.success) setError(saved.error); else { setCharacterId(saved.resourceVersionId); setCreatedBible(undefined); router.refresh(); }
    } catch { setError('The character could not be saved. Refresh its current project references before trying again.'); }
    finally { inFlight.current = false; setPending(false); }
  }
  async function saveBible() {
    if (inFlight.current) return; inFlight.current = true; setPending(true); setError('');
    try {
      const input = { projectId: data.projectId, productionId: data.productionId, projectExternalId: data.projectExternalId, characterVersionId: characterId, ...(sourceBibleId ? { sourceBibleId } : {}), rules: rules.split('\n').map(line => line.trim()).filter(Boolean), story, visualStyle: style };
      const saved = await createGuidedBible({ ...input, idempotencyKey: bibleKey(input) });
      if (!saved.success) setError(saved.error); else { setCreatedBible(saved); router.refresh(); }
    } catch { setError('The guide could not be saved. Review your chosen character and references.'); }
    finally { inFlight.current = false; setPending(false); }
  }
  const [step,setStep] = useState(0);
  const heading=useRef<HTMLElement>(null);
  function go(next:number) {
    setStep(next);
    heading.current?.focus({preventScroll:true});
    heading.current?.scrollIntoView({block:'start'});
  }
  return <section ref={heading} tabIndex={-1} id="guided-character-setup" aria-label="Guided recurring character setup" className="ff-card scroll-mt-4 space-y-5 p-4 outline-none sm:p-6">
    <StepProgress labels={['Choose an image','Review image','Character details','Story guide']} step={step} />
    <section hidden={step!==0} className="space-y-4" aria-label="Choose a character reference"><h3 className="font-semibold">1. Bring or create the character’s image</h3><div className="flex flex-wrap gap-3"><Button type="button" variant={mode === 'UPLOAD' ? 'primary' : 'secondary'} onClick={() => setMode('UPLOAD')}>Upload or choose an image</Button><Button type="button" variant={mode === 'GENERATE' ? 'primary' : 'secondary'} onClick={() => setMode('GENERATE')}>Generate an original image</Button></div>
      {mode === 'GENERATE' ? <PreparationPanel referenceOnly productionId={data.productionId} projectId={data.projectId} voices={data.voices} assets={data.assets} canEdit={data.canEdit} onPrepared={assetId => { setImageId(assetId); setMode('UPLOAD'); router.refresh(); }} /> : <><p className="text-sm text-muted-foreground">Use your own or consented image with a clear face and visible mouth. Uploading does not approve it.</p>{data.canEdit ? <UploadButton studioId={data.studioExternalId} projectExternalId={data.projectExternalId} /> : null}</>}
      <label className="block text-sm font-medium">Project character image<select className={controlInput} value={imageId} disabled={pending || !data.canEdit} onChange={event => setImageId(event.target.value)}><option value="">Choose an image deliberately</option>{images.map(asset => <option key={asset.id} value={asset.id}>{asset.name} · {asset.state.toLowerCase()}</option>)}</select></label>
      <details><summary className="cursor-pointer py-2 text-sm">Add more angles (optional)</summary>      <fieldset className="space-y-2"><legend className="text-sm font-medium">Other views of the same character (optional, up to three)</legend><p className="text-xs leading-5 text-muted-foreground">Add an approved side view or full-body view when useful. Use only this same character. Clothes and locations can change later; give supporting characters their own identity. Each selected image is passed as a reference and may affect model eligibility.</p>{images.filter(asset => asset.id !== imageId && approved(asset.state)).map(asset => <label key={asset.id} className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={additionalImageIds.includes(asset.id)} disabled={!data.canEdit || pending || !additionalImageIds.includes(asset.id) && additionalImageIds.filter(id => id !== imageId).length >= 3} onChange={event => setAdditionalImageIds(ids => event.target.checked ? [...ids.filter(id => id !== imageId), asset.id] : ids.filter(id => id !== asset.id))}/>{asset.name}</label>)}</fieldset></details>
    </section>
    <section hidden={step!==1} className="space-y-4" aria-label="Review the character image"><h3 className="font-semibold">2. Review and approve the image</h3>{image ? <><p className="text-sm">{image.name}</p>{image.url ? <Image src={image.url} alt={`Project character reference: ${image.name}`} width={640} height={640} unoptimized className="max-h-80 w-full rounded-xl object-contain" /> : <p className="text-sm text-muted-foreground">The stored preview is unavailable. Check the project library.</p>}<p className="text-sm text-muted-foreground">Check identity, outfit, face and usage rights before approving.</p><ApprovalControls data={data} resourceType="asset" resourceId={image.id} state={image.state} /></> : <p className="text-sm text-muted-foreground">Choose a project image above to review it here.</p>}</section>
    <section hidden={step!==2} className="space-y-4" aria-label="Save stable character"><h3 className="font-semibold">3. Save a stable character and review its version</h3><p className="text-sm text-muted-foreground">The saved character gets its own stable identity. An optional approved voice is frozen to an exact version; no default voice is applied. Recorded voices retain their recordings and cannot speak new words.</p>
      {suggestions?.length ? <label className="block text-sm">Optional character proposed by this production plan<select className={controlInput} value="" disabled={pending || !data.canEdit} onChange={event => { if (event.target.value === '') return; const suggestion = suggestions[Number(event.target.value)]; if (suggestion) { setName(suggestion.name); setDescription(suggestion.description); } }}><option value="">Choose only if you want to use a proposal</option>{suggestions.map((item,index)=><option key={index} value={index}>{item.name}</option>)}</select><span className="mt-1 block text-xs text-muted-foreground">This fills editable notes only. It does not create a character, image or approval.</span></label> : null}
      <label className="block text-sm">Character name<input className={controlInput} value={name} maxLength={160} disabled={pending || !data.canEdit} onChange={event => setName(event.target.value)} /></label>
      <label className="block text-sm">Appearance, outfit and continuity notes<textarea className={controlInput} value={description} rows={3} maxLength={10000} disabled={pending || !data.canEdit} onChange={event => setDescription(event.target.value)} /></label>
      <label className="block text-sm">Optional approved project voice<select className={controlInput} value={voiceId} disabled={pending || !data.canEdit} onChange={event => setVoiceId(event.target.value)}><option value="">No voice assigned</option>{data.voices.filter(item => item.status === 'READY' && approved(item.state)).map(item => <option key={item.id} value={item.id}>{item.name} · {item.kind.toLowerCase()}{item.voiceVersionId ? ' · frozen version' : ' · freeze on save'}</option>)}</select></label>
      <Button type="button" disabled={!data.canEdit || pending || !approved(image?.state) || !name.trim() || !description.trim()} onClick={() => void saveCharacter()}>{pending ? 'Saving…' : 'Save character draft'}</Button>
      <label className="block text-sm">Review a saved character version<select className={controlInput} value={characterId} onChange={event => { setCharacterId(event.target.value); setCreatedBible(undefined); }}><option value="">Choose a saved character</option>{characters.map(item => <option key={item.id} value={item.id}>{item.name} · v{item.versionNumber} · {item.state.toLowerCase()}</option>)}</select></label>
      {character ? <div className="space-y-3 rounded-xl border border-border p-4"><p className="font-medium">{character.name} · version {character.versionNumber}</p><p className="whitespace-pre-wrap text-sm text-muted-foreground">{String(character.profile.description ?? '')}</p><details><summary className="cursor-pointer text-sm">Version details</summary><p className="break-all text-xs text-muted-foreground">Stable character ID: {character.resourceId}{character.voiceVersionId ? ` · voice version ${character.voiceVersionId}` : ' · no frozen voice assigned'}</p></details><ApprovalControls data={data} resourceType="projectResourceVersion" resourceId={character.id} state={character.state} /></div> : null}
    </section>
    <section hidden={step!==3} className="space-y-4" aria-label="Save a character and story guide"><h3 className="font-semibold">4. Save and review your character guide</h3><p className="text-sm text-muted-foreground">Approve the character first. Saving creates a separate draft guide. Earlier approved guides and plans stay unchanged.</p>
      <label className="block text-sm">An approved guide to build on (optional)<select className={controlInput} value={sourceBibleId} disabled={pending || !data.canEdit} onChange={event => setSourceBibleId(event.target.value)}><option value="">Start a separate guide</option>{data.bibles.filter(item => approved(item.state)).map(item => <option key={item.id} value={item.id}>Guide v{item.versionNumber} · {item.snapshot.resourceBindings.length} reference versions, {item.snapshot.rules.length} retained rules</option>)}</select></label><p className="text-xs text-muted-foreground">An explicitly selected source keeps its other references and rules. This character’s selected version replaces only its own binding. Leave story or style blank to retain that source’s text.</p>
      <label className="block text-sm">Story world<textarea className={controlInput} value={story} rows={2} maxLength={10000} disabled={pending || !data.canEdit} onChange={event => setStory(event.target.value)} /></label>
      <label className="block text-sm">Visual style<input className={controlInput} value={style} maxLength={10000} disabled={pending || !data.canEdit} onChange={event => setStyle(event.target.value)} /></label>
      <label className="block text-sm">Additional continuity rules · one per line<textarea className={controlInput} value={rules} rows={3} maxLength={20000} disabled={pending || !data.canEdit} onChange={event => setRules(event.target.value)} /></label>
      <Button type="button" disabled={!data.canEdit || pending || !approved(character?.state)} onClick={() => void saveBible()}>Save a new draft guide</Button>
      {createdBible ? <div className="space-y-3 rounded-xl border border-border p-4"><p className="font-medium">Guide version {createdBible.versionNumber} saved</p><p className="text-sm text-muted-foreground">Review and approve this version below. Choose it when you plan your next video. Saving it does not change an approved plan.</p>{bible ? <><div className="space-y-2 text-sm"><p className="whitespace-pre-wrap">{bible.snapshot.story || 'No story-world notes.'}</p><p className="whitespace-pre-wrap">{bible.snapshot.visualStyle || 'No visual-style notes.'}</p><ul className="list-disc space-y-1 pl-5">{bible.snapshot.resourceBindings.map(binding => <li key={binding.resourceId}>{data.resources.find(item => item.id === binding.resourceVersionId)?.name ?? binding.resourceId} · exact reference {binding.resourceVersionId}</li>)}</ul><ul className="list-disc space-y-1 pl-5">{bible.snapshot.rules.map((rule, index) => <li key={index}>{rule}</li>)}</ul></div><ApprovalControls data={data} resourceType="continuityBible" resourceId={createdBible.bibleId} state={bible.state} /></> : <p role="status" className="text-sm text-muted-foreground">Loading your saved guide…</p>}<a className="inline-flex min-h-11 items-center text-sm text-primary underline" href="#project-continuity-bible">Review the saved guide and its selected media</a></div> : null}
    </section>
    {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
      {step ? <Button type="button" disabled={pending} variant="secondary" onClick={()=>go(step-1)}>Back</Button> : <button type="button" className="min-h-11 text-sm text-muted-foreground" onClick={()=>go(2)}>Use a saved character</button>}
      {step < 3 ? <Button type="button" disabled={pending || (step===0 ? !image : step===1 ? !approved(image?.state) : !approved(character?.state))} onClick={()=>go(step+1)}>{['Review image','Character details','Create guide'][step]} →</Button>
        : <a href="#project-continuity-bible" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary">View guides →</a>}
    </div>
  </section>;
}
