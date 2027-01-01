'use client';

import { useRef, useState } from 'react';
import { useQuery } from 'convex/react';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';

export function VoiceComparison({ originalId, takeUrl }: { originalId: string; takeUrl: string }) {
  const original = useQuery(api.assetStorage.resolveAuthorizedMedia, { assetId: originalId as Id<'assets'> });
  const source = useRef<HTMLAudioElement>(null);
  const take = useRef<HTMLAudioElement>(null);
  return <div className="mt-3 min-w-0 space-y-3 text-sm">
    <p className="text-muted-foreground">Listen for the same accent, tone and pace. Check the last sentence as closely as the first.</p>
    {original?.url ? <div>
      <p className="mb-1 font-medium">Original recording</p>
      <audio ref={source} controls preload="none" src={original.url} aria-label="Original voice recording"
        className="w-full" onPlay={() => take.current?.pause()} />
    </div> : <p>{original === undefined ? 'Loading the original recording…' : 'Original recording unavailable.'}</p>}
    <div>
      <p className="mb-1 font-medium">Generated speech</p>
      <audio ref={take} controls preload="none" src={takeUrl} aria-label="Preview generated speech"
        className="w-full" onPlay={() => source.current?.pause()} />
    </div>
  </div>;
}

export function LibrarySpeech({ jobId, assetId, url }: { jobId: string; assetId: string; url: string }) {
  const [open, setOpen] = useState(false);
  const result = useQuery(api.generationJobs.get, open ? { jobId: jobId as Id<'generationJobs'> } : 'skip');
  return <details className="my-3" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer py-2 text-sm font-medium">Review speech</summary>
    {open && (result === undefined ? <p role="status">Loading speech…</p>
      : result?.reference && result.job?.assetId === assetId
        ? <VoiceComparison originalId={result.reference} takeUrl={url} />
        : <audio controls preload="none" src={url} aria-label="Review generated speech" className="w-full" />)}
  </details>;
}
