'use client';

import { useMemo, useState } from 'react';
import { Film, Loader2, LockKeyhole, MousePointer2 } from 'lucide-react';
import type { TimelineTrack, TimelineVersion, TransitionKind } from '@/lib/render/contracts';
import { TimelineOperationToolbar, type TimelineToolbarEvent } from './timeline-operation-toolbar';
import { ClipCaptionEditor, type CaptionEditValue } from './clip-caption-editor';

export type TimelineEditEvent =
  | { type: 'select-clip'; clipId: string | null }
  | { type: 'undo' }
  | { type: 'redo' }
  | ({ type: 'captions'; clipId: string } & CaptionEditValue)
  | (Exclude<TimelineToolbarEvent, { type: 'undo' } | { type: 'redo' }> & { clipId: string; trackId: string });

export interface TimelineEditorProps {
  timeline?: Pick<TimelineVersion, 'id' | 'status' | 'durationSeconds' | 'tracks'> | { id: string; status: TimelineVersion['status']; durationSeconds: number; tracks: TimelineTrack[] };
  isLoading?: boolean;
  readOnly?: boolean;
  saveStatus?: 'saved' | 'saving' | 'unsaved' | 'error';
  canUndo?: boolean;
  canRedo?: boolean;
  onEdit: (event: TimelineEditEvent) => void;
  finishingV5Enabled?: boolean;
  frameRate?: number;
}

export function TimelineEditor({ timeline, isLoading = false, readOnly = false, saveStatus, canUndo, canRedo, onEdit, finishingV5Enabled = false, frameRate = 30 }: TimelineEditorProps) {
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const selected = useMemo(() => timeline?.tracks.flatMap((track) => track.clips.map((clip) => ({ clip, track }))).find(({ clip }) => clip.id === selectedClipId), [timeline, selectedClipId]);
  const isLocked = readOnly || timeline?.status === 'LOCKED' || timeline?.status === 'APPROVED' || Boolean(selected?.track.locked);
  const picture = (kind: string) => ['VIDEO', 'IMAGE', 'GRAPHIC'].includes(kind);
  const ordered = selected?.track.clips.slice().sort((a, b) => a.startSeconds - b.startSeconds) ?? [];
  const selectedAt = ordered.findIndex(clip => clip.id === selected?.clip.id);
  const audioClip = selected?.clip.kind === 'AUDIO' || selected?.clip.kind === 'VIDEO' ? selected.clip : undefined;
  const canTransition = Boolean(selected && picture(selected.clip.kind) && ordered[selectedAt + 1] && picture(ordered[selectedAt + 1].kind));
  function transitionImpact(overlapSeconds: number) {
    const delta = Number(selected?.clip.transitionOut?.kind !== 'CUT' ? selected?.clip.transitionOut?.durationSeconds ?? 0 : 0) - Math.round(overlapSeconds * frameRate) / frameRate;
    const shiftedIds = new Set(ordered.slice(selectedAt + 1).map(clip => clip.id));
    const pictureEnd = Math.max(0, ...(timeline?.tracks.flatMap(track => track.clips.filter(clip => picture(clip.kind)).map(clip => clip.startSeconds + clip.durationSeconds + (shiftedIds.has(clip.id) ? delta : 0))) ?? []));
    let musicTailSeconds = 0; let protectedAudioOverrun = false;
    for (const track of timeline?.tracks ?? []) for (const clip of track.clips) if (clip.kind === 'AUDIO') {
      const overrun = clip.startSeconds + clip.durationSeconds - pictureEnd;
      if (overrun > 0.000001) { if (['music', 'ambience'].includes(String(clip.metadata?.audioRole ?? ''))) musicTailSeconds = Math.max(musicTailSeconds, overrun); else protectedAudioOverrun = true; }
    }
    return { musicTailSeconds, protectedAudioOverrun };
  }
  if (isLoading) return <div role="status" aria-label="Loading timeline" className="grid min-h-72 place-items-center rounded-2xl border border-border bg-card text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />Loading your edit</div>;
  if (!timeline) return <div className="grid min-h-72 place-items-center rounded-2xl border border-dashed border-border bg-card p-6 text-center"><Film className="mb-3 h-7 w-7 text-primary" aria-hidden="true" /><h2 className="font-semibold text-foreground">Your timeline will appear here</h2><p className="mt-1 max-w-sm text-sm text-muted-foreground">Generate or add a take before making edits.</p></div>;
  return <section aria-label="Practical timeline editor" className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-medium text-muted-foreground">Finishing studio</p><h2 className="mt-1 text-xl font-semibold tracking-tight text-foreground">Shape the timing</h2></div>{isLocked && <span className="inline-flex items-center gap-2 rounded-full bg-secondary px-3 py-2 text-xs font-medium text-muted-foreground"><LockKeyhole className="h-3.5 w-3.5" aria-hidden="true" />Locked version</span>}</div>
    <TimelineOperationToolbar frameRate={frameRate} key={JSON.stringify([selected?.clip.id, selected?.clip.sourceStartSeconds, selected?.clip.durationSeconds])} selectedClipId={selected?.clip.id} trimStartSeconds={selected?.clip.sourceStartSeconds ?? 0} trimEndSeconds={(selected?.clip.sourceStartSeconds ?? 0) + (selected?.clip.durationSeconds ?? 0)} transition={selected?.clip.transitionOut?.kind ?? 'CUT'} transitionDurationSeconds={selected?.clip.transitionOut?.durationSeconds} transitionAudioPolicy={(selected?.clip.transitionOut as { audioPolicy?: 'PRESERVE' | 'CROSSFADE' } | undefined)?.audioPolicy} finishingV5Enabled={finishingV5Enabled} canTransition={canTransition} transitionImpact={transitionImpact} canReplace={Boolean(selected && ['VIDEO', 'IMAGE', 'AUDIO'].includes(selected.clip.kind))} canMoveEarlier={selectedAt > 0} canMoveLater={selectedAt >= 0 && selectedAt < ordered.length - 1} canAdjustAudio={Boolean(audioClip)} audioMuted={audioClip?.muted === true} audioLevelDb={audioClip?.volumeDb ?? 0} maxAudioLevelDb={selected?.clip.kind === 'AUDIO' ? 6 : 0} disabled={!selected || saveStatus === 'saving'} readOnly={isLocked} canUndo={canUndo} canRedo={canRedo} saveStatus={saveStatus} onEvent={(event) => { if (event.type === 'undo' || event.type === 'redo') { onEdit(event); return; } if (selected) onEdit({ ...event, clipId: selected.clip.id, trackId: selected.track.id }); }} />
    {finishingV5Enabled && selected && [...['VIDEO', 'IMAGE', 'GRAPHIC'], 'CAPTIONS'].includes(selected.clip.kind) && <ClipCaptionEditor key={selected.clip.id} snapshot={selected.clip.metadata?.captionTrack as Record<string, unknown> | undefined} durationSeconds={selected.clip.durationSeconds} fps={frameRate} disabled={isLocked || saveStatus === 'saving'} onSave={value => onEdit({ type: 'captions', clipId: selected.clip.id, ...value })} />}
    <div className="overflow-x-auto rounded-2xl border border-border bg-card p-3 shadow-[0_18px_40px_rgba(0,0,0,.35)]"><div className="min-w-[620px] space-y-2"><div className="flex justify-between px-2 text-sm text-muted-foreground"><span>00:00</span><span>{Math.floor(timeline.durationSeconds / 60).toString().padStart(2, '0')}:{Math.floor(timeline.durationSeconds % 60).toString().padStart(2, '0')}</span></div>{timeline.tracks.length === 0 ? <p className="px-3 py-10 text-center text-sm text-muted-foreground">No tracks yet.</p> : timeline.tracks.slice().sort((a, b) => a.orderIndex - b.orderIndex).map((track) => <div key={track.id} className="grid grid-cols-[120px_minmax(0,1fr)] items-stretch gap-2"><div className="flex items-center gap-2 rounded-xl bg-secondary px-3 py-2 text-xs text-foreground"><span className="truncate">{track.name}</span>{track.locked && <LockKeyhole className="ml-auto h-3 w-3" aria-hidden="true" />}</div><div className="relative min-h-14 rounded-xl bg-secondary p-1">{track.clips.length === 0 ? <span className="flex h-full items-center px-3 text-xs text-muted-foreground">No clips</span> : track.clips.map((clip) => { const width = Math.max(12, (clip.durationSeconds / Math.max(timeline.durationSeconds, 1)) * 100); return <button key={clip.id} type="button" aria-pressed={selectedClipId === clip.id} aria-label={`Select ${clip.kind.toLowerCase()} clip`} onClick={() => { setSelectedClipId(clip.id); onEdit({ type: 'select-clip', clipId: clip.id }); }} className={`mr-1 inline-flex min-h-12 items-center overflow-hidden rounded-lg border px-3 text-left text-xs transition ${selectedClipId === clip.id ? 'border-primary bg-primary/15 text-white' : 'border-border bg-secondary text-foreground hover:border-primary'} ${isLocked || track.locked ? 'cursor-default' : 'cursor-pointer'}`} style={{ width: `${width}%` }}><span className="truncate">{clip.kind === 'CAPTIONS' ? 'Captions' : clip.kind[0] + clip.kind.slice(1).toLowerCase()}</span></button> })}</div></div>)}</div></div>
    {!selected && <p className="flex items-center gap-2 text-sm text-muted-foreground"><MousePointer2 className="h-4 w-4 text-primary" aria-hidden="true" />Select a clip to unlock timing, replacement, and sound controls.</p>}
  </section>;
}
