'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, AudioLines, Clapperboard, Files, UserRound } from 'lucide-react';

const main = [
  ['presenter', 'Talking avatar', 'Pair a portrait with a recording.', Clapperboard],
  ['prepare', 'Create media', 'Generate speech, images or sound.', AudioLines],
  ['guided-character-setup', 'Recurring character', 'Keep the same look across scenes.', UserRound],
  ['files', 'Project files', 'Upload, listen and review.', Files],
] as const;
const more = [
  ['voices', 'Manage voices'], ['extract', 'Extract audio'], ['references', 'Brand & locations'],
  ['project-continuity-bible', 'Story guides'], ['draft-cast-bindings', 'Assign cast'],
] as const;
const tasks = [...main, ...more];
type MediaTask = typeof tasks[number][0];

export function MediaTasks({ children, hasPlan }: { children: Record<MediaTask, ReactNode>; hasPlan: boolean }) {
  const router = useRouter();
  const [task, setTask] = useState<MediaTask>();
  const [visited, setVisited] = useState<MediaTask[]>([]);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function sync(event?: Event) {
      const next = tasks.find(([key]) => '#' + key === window.location.hash)?.[0];
      root.current?.querySelectorAll('audio,video').forEach(el => (el as HTMLMediaElement).pause());
      if (event?.type==='hashchange' && (next==='presenter' || next==='files')) router.refresh();
      setTask(next);
      if (next) setVisited(previous => previous.includes(next) ? previous : [...previous, next]);
      if (next || window.location.hash === '#tasks') requestAnimationFrame(() => {
        root.current?.focus({ preventScroll: true });
        root.current?.scrollIntoView({ block: 'start' });
      });
    }
    sync();
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, [router]);
  return <div ref={root} tabIndex={-1} className="mx-auto w-full max-w-4xl scroll-mt-5 space-y-4 outline-none">
    {!task ? <nav aria-label="Media tasks" className="space-y-4">
      <h2 className="text-lg font-semibold">What would you like to do?</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {main.map(([key,title,description,Icon]) => <a key={key} href={'#'+key}
          className="ff-card group flex min-w-0 items-center gap-3 p-4 transition-colors hover:border-primary focus-visible:outline-primary sm:gap-4 sm:p-5">
          <span className="rounded-xl bg-primary/10 p-3 text-primary"><Icon size={21} aria-hidden /></span>
          <span className="min-w-0 flex-1"><strong className="block font-semibold">{title}</strong>
            <span className="mt-1 block text-sm text-muted-foreground">{description}</span>
          </span><ArrowRight size={17} aria-hidden className="shrink-0 text-muted-foreground group-hover:text-primary"/>
        </a>)}
      </div>
      <div className="flex flex-wrap gap-x-5 border-t border-border pt-2">
        {more.map(([key,title]) => key==='draft-cast-bindings' && !hasPlan ? null :
          <a key={key} href={'#'+key} className="inline-flex min-h-11 items-center text-sm text-muted-foreground hover:text-primary">{title}</a>)}
      </div>
    </nav> : <div className="flex items-center justify-between gap-3">
      <a href="#tasks" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium hover:text-primary"><ArrowLeft size={16} aria-hidden/>All tasks</a>
      <select aria-label="Switch media task" value={task} onChange={e => { window.location.hash=e.target.value; }}
        className="min-h-11 max-w-[62%] rounded-xl border border-border bg-background px-3 text-sm">
        {tasks.map(([key,title]) => <option key={key} value={key}>{title}</option>)}
      </select>
    </div>}
    {visited.map(key => <div key={key} hidden={key !== task}>{children[key]}</div>)}
  </div>;
}
