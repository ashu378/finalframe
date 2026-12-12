import type { QueryCtx, MutationCtx } from './_generated/server';

/** A valid JWT is not enough after reset/sign-out has revoked its session. */
export async function hasActiveSession(ctx: Pick<QueryCtx | MutationCtx, 'auth' | 'db'>) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return false;
  const [userId, rawSessionId] = identity.subject.split('|');
  if (!userId || !rawSessionId) return false;
  const sessionId = ctx.db.normalizeId('authSessions', rawSessionId);
  if (!sessionId) return false;
  const session = await ctx.db.get(sessionId);
  if (!session || session.userId !== userId || session.expirationTime <= Date.now()) return false;
  const user = await ctx.db.get(session.userId);
  return !!user && user.status !== 'disabled' && sessionAllowed(session, user.sessionRevocation);
}

/** Apply this before issuing tokens and when accepting existing tokens. */
export function sessionAllowed(
  session: { _id: string; _creationTime: number },
  boundary?: { through: number; keep?: string },
) {
  return !boundary || session._id === boundary.keep || session._creationTime > boundary.through;
}
