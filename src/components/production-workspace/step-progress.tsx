'use client';
export function StepProgress({ labels, step }: { labels: string[]; step: number }) {
  return <div role="group" aria-label="Setup progress" className="space-y-2">
    <p aria-live="polite" className="text-sm font-medium text-muted-foreground">Step {step+1} of {labels.length} · <span className="text-foreground">{labels[step]}</span></p>
    <div aria-hidden className="flex gap-1.5">{labels.map((label,i) =>
      <span key={label} className={'h-1 flex-1 rounded-full '+(i<=step?'bg-primary':'bg-secondary')} />)}</div>
  </div>;
}
