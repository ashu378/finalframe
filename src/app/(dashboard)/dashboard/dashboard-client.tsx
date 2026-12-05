'use client';

import Link from 'next/link';
import { ArrowRight, Film, FolderOpen, Package, Sparkles } from 'lucide-react';
import { CREATOR_PATHS } from '@/lib/production/creator-intent';
import { countProjectLifecycles, projectLifecyclePresentation, type LifecycleProjectCard } from '@/lib/project/lifecycle-presentation';

interface DashboardClientProps { userAccount: string; projects: LifecycleProjectCard[]; projectsLimited?: boolean; studioId?: string; title?: string; stats?: { totalProjects: number; activeJobs: number; totalAssets: number; creditsRemaining: number; summaryLimited?: boolean }; activities?: { id: string; type: string; label: string; description: string; timestamp: string }[]; }

export function DashboardClient({ userAccount, projects, projectsLimited, stats, activities }: DashboardClientProps) {
  const projectCounts = countProjectLifecycles(projects);
  return <div className="space-y-10">
    <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0"><h1 className="ff-display text-3xl font-semibold sm:text-4xl">Your next video starts here.</h1><p className="mt-3 max-w-xl text-base leading-7 text-muted-foreground">Bring an idea, start with your footage, or pick up where you left off.</p></div>
      <span className="max-w-full break-all rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground">{userAccount}</span>
    </header>

    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_19rem]">
      <section aria-labelledby="starting-points" className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="border-b border-border p-5 sm:p-7"><h2 id="starting-points" className="ff-display text-2xl font-semibold">What would you like to make?</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">Choose a starting point. You will review the plan and cost before new media is made.</p></div>
        <div className="divide-y divide-border">{CREATOR_PATHS.map((mode, index) => <Link href={`/dashboard/create?intent=${mode.id}`} key={mode.id} className="group flex min-w-0 items-start gap-4 p-5 transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:items-center sm:px-7"><span className={`grid size-12 shrink-0 place-items-center rounded-xl ${index === 0 ? 'bg-primary text-primary-foreground' : 'bg-secondary text-foreground'}`} aria-hidden="true">{index === 0 ? <Sparkles className="size-5" /> : index === 1 ? <Film className="size-5" /> : <FolderOpen className="size-5" />}</span><span className="min-w-0 flex-1"><span className="block text-base font-semibold">{mode.label}</span><span className="mt-1 block max-w-xl text-sm leading-6 text-muted-foreground">{mode.description}</span></span><ArrowRight className="mt-3 size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-1 motion-reduce:transition-none sm:mt-0" aria-hidden="true" /></Link>)}</div>
      </section>
      <aside className="space-y-5" aria-label="Workspace at a glance">
        <Link href="/dashboard/create?mode=AD" className="group flex min-h-12 items-center gap-3 rounded-xl border border-border px-4 py-3 hover:border-primary/50">
          <Package className="size-5 shrink-0 text-primary" aria-hidden="true" />
          <span className="flex-1">
            <span className="block text-sm font-semibold">Make a product ad</span>
            <span className="mt-1 block text-xs leading-5 text-muted-foreground">Start with a product photo, screenshot, or idea.</span>
          </span>
          <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
        </Link>
        <section aria-label="Studio summary" className="rounded-2xl bg-secondary/50 p-5"><h2 className="text-sm font-semibold">Your workspace</h2><dl className="mt-4 grid grid-cols-2 gap-x-5 gap-y-5">{[[stats?.totalProjects ?? 0,'Projects'],[stats?.totalAssets ?? 0,'Media files'],[stats?.creditsRemaining ?? 0,'Credits available'],[stats?.activeJobs ?? 0,'Tasks running']].map(([value,label]) => <div key={label as string}><dt className="text-xs leading-5 text-muted-foreground">{label as string}</dt><dd className="ff-tabular mt-1 text-2xl font-semibold">{value as number}</dd></div>)}</dl>{stats?.summaryLimited && <p className="mt-4 border-t border-border pt-3 text-xs leading-5 text-muted-foreground">These counts cover recent work and may not include your full history.</p>}</section>
        <Link href="/dashboard/templates" className="group flex min-h-12 items-center justify-between gap-3 rounded-xl border border-border px-4 py-3 text-sm hover:border-primary/50"><span>Need an idea? Explore templates</span><ArrowRight className="size-4 shrink-0" aria-hidden="true" /></Link>
      </aside>
    </div>

    <section aria-labelledby="recent-projects"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 id="recent-projects" className="ff-display text-2xl font-semibold">Continue a project</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">{projectCounts.total} project{projectCounts.total === 1 ? '' : 's'} shown{projectsLimited ? '. Find the rest in your library.' : '.'} See episode progress inside each project.</p></div><Link href="/dashboard/projects" className="ff-button-quiet min-h-11">View all projects<ArrowRight className="size-4" aria-hidden="true" /></Link></div>
      {projectCounts.total === 0 ? <div className="mt-5 flex flex-col items-start gap-5 rounded-2xl border border-dashed border-border p-6 sm:flex-row sm:items-center sm:p-8"><span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-secondary"><Film className="size-6" aria-hidden="true" /></span><div className="flex-1"><h3 className="text-lg font-semibold">{projectsLimited ? 'Find your next project.' : 'Your first video starts with an idea.'}</h3><p className="mt-2 max-w-lg text-sm leading-6 text-muted-foreground">{projectsLimited ? 'Browse older projects, search by name, or bring an archived project back.' : 'A sentence is enough to begin. You can review the plan before anything is made.'}</p></div><Link href={projectsLimited ? '/dashboard/projects' : '/dashboard/create'} className="ff-button-primary">{projectsLimited ? 'Open project library' : 'Start a video'}</Link></div> : <div className="mt-5 divide-y divide-border overflow-hidden rounded-2xl border border-border">{projects.map(project => {const status = projectLifecyclePresentation(project);return <Link key={project.id} href={`/dashboard/projects/${project.id}`} className="group flex min-w-0 items-center gap-4 px-4 py-5 transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-6"><span className="grid size-12 shrink-0 place-items-center rounded-xl bg-secondary"><Film className="size-5 text-muted-foreground" aria-hidden="true" /></span><span className="min-w-0 flex-1"><span className="block break-words font-semibold">{project.name}</span><span className="mt-1 block text-sm leading-6 text-muted-foreground">{status.description}</span></span><span className="hidden shrink-0 rounded-lg bg-secondary px-3 py-2 text-xs sm:inline-flex">{status.label}</span><ArrowRight className="size-4 shrink-0 text-muted-foreground group-hover:text-primary" aria-hidden="true" /></Link>})}</div>}
    </section>

    {activities && activities.length > 0 && <section aria-labelledby="recent-activity"><h2 id="recent-activity" className="text-lg font-semibold">Recent activity</h2><div className="mt-4 divide-y divide-border">{activities.slice(0,3).map(activity => <div key={activity.id} className="py-4 sm:grid sm:grid-cols-[1fr_2fr] sm:gap-6"><p className="text-sm font-semibold">{activity.label}</p><p className="mt-1 text-sm leading-6 text-muted-foreground sm:mt-0">{activity.description}</p></div>)}</div></section>}
    <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-6 text-sm text-muted-foreground"><span>Your projects, media and settings</span><div className="flex flex-wrap gap-5"><Link href="/dashboard/templates" className="ff-link inline-flex min-h-11 items-center">Explore templates</Link><Link href="/dashboard/assets" className="ff-link inline-flex min-h-11 items-center">Your media</Link><Link href="/dashboard/settings" className="ff-link inline-flex min-h-11 items-center">Account and credits</Link></div></footer>
  </div>;
}
