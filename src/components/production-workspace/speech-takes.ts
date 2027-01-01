import type { WorkspaceAssetView } from '@/lib/production/workspace-controls';

export function speechLabels(assets: WorkspaceAssetView[]) {
  const takes = assets.filter(a => a.speechJobId).sort((a,b) => (a.createdAt ?? 0)-(b.createdAt ?? 0));
  return new Map(takes.map((a,i) => [a.id, (i === takes.length-1?'Latest · ':'')+'Take '+(i+1)+' · ']));
}
