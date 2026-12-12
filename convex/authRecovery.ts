import { v } from 'convex/values';
import { internalMutation, type MutationCtx } from './_generated/server';
import type { Id } from './_generated/dataModel';
import { internal } from './_generated/api';
import { normalizeAuthEmail } from '../src/lib/auth/email-policy';

const sessionPage = 32;
const tokenPage = 128;

async function revoke(ctx: MutationCtx, userId: Id<'users'>, through: number, keep?: Id<'authSessions'>) {
  const user = await ctx.db.get(userId);
  if (!user || user.status === 'disabled' || (user.sessionRevocation && user.sessionRevocation.through >= through)) {
    throw new Error('Invalid session boundary');
  }
  await ctx.db.patch(userId, { sessionRevocation: { through, ...(keep ? { keep } : {}) } });
  await ctx.scheduler.runAfter(0, internal.authRecovery.pruneSessions, { userId });
}

/**
 * Nested auth:store mutations participate in the same Convex transaction.
 * Keep Convex Auth's own provider binding, verification, attempt limits and
 * password hashing. A failed credential write rolls back code consumption.
 * Never put codes or credentials into scheduled jobs.
 */
export const finishReset = internalMutation({
  args: { email: v.string(), code: v.string(), newPassword: v.string() },
  returns: v.union(v.null(), v.object({ userId: v.id('users'), sessionId: v.id('authSessions') })),
  handler: async (ctx, args): Promise<{ userId: Id<'users'>; sessionId: Id<'authSessions'> } | null> => {
    const email = normalizeAuthEmail(args.email);
    if (args.newPassword.length < 8 || !/^\d{6}$/.test(args.code)) return null;
    const account = await ctx.db.query('authAccounts').withIndex('providerAndAccountId',
      q => q.eq('provider', 'password').eq('providerAccountId', email)).unique();
    if (!account) return null;
    const result = await ctx.runMutation(internal.auth.store, { args: {
      type: 'verifyCodeAndSignIn', provider: 'password-reset',
      params: { email, code: args.code }, allowExtraProviders: true, generateTokens: false,
    } });
    // Return normally on rejection so the provider's rate limit writes commit.
    if (!result) return null;
    if (typeof result !== 'object' || !('userId' in result) || result.userId !== account.userId) throw new Error('Reset account mismatch');
    const session = await ctx.db.get('authSessions', result.sessionId);
    if (!session || session.userId !== account.userId || session.expirationTime <= Date.now()) {
      throw new Error('Reset session unavailable');
    }
    await ctx.runMutation(internal.auth.store, { args: {
      type: 'modifyAccount', provider: 'password', account: { id: email, secret: args.newPassword },
    } });
    await revoke(ctx, account.userId, session._creationTime, session._id);
    return { userId: account.userId, sessionId: session._id };
  },
});

// Runs after an atomic revocation. Every page rereads the current boundary.
// The newest retained session and sessions started later must survive.
export const pruneSessions = internalMutation({
  args: { userId: v.id('users') }, returns: v.null(),
  handler: async (ctx, { userId }): Promise<null> => {
    const boundary = (await ctx.db.get(userId))?.sessionRevocation;
    if (!boundary) return null;
    const page = await ctx.db.query('authSessions').withIndex('userId',
      q => q.eq('userId', userId).lte('_creationTime', boundary.through)).take(sessionPage + 1);
    for (const session of page.slice(0, sessionPage)) {
      if (session._id === boundary.keep) continue;
      await ctx.db.delete(session._id);
      const tokens = await ctx.db.query('authRefreshTokens').withIndex('sessionId',
        q => q.eq('sessionId', session._id)).take(17);
      for (const token of tokens.slice(0, 16)) await ctx.db.delete(token._id);
      if (tokens.length > 16) await ctx.scheduler.runAfter(0, internal.authRecovery.pruneTokens, { sessionId: session._id });
    }
    if (page.length > sessionPage) await ctx.scheduler.runAfter(0, internal.authRecovery.pruneSessions, { userId });
    return null;
  },
});

export const pruneTokens = internalMutation({
  args: { sessionId: v.id('authSessions') }, returns: v.null(),
  handler: async (ctx, { sessionId }): Promise<null> => {
    if (await ctx.db.get(sessionId)) return null;
    const page = await ctx.db.query('authRefreshTokens').withIndex('sessionId',
      q => q.eq('sessionId', sessionId)).take(tokenPage + 1);
    for (const token of page.slice(0, tokenPage)) await ctx.db.delete(token._id);
    if (page.length > tokenPage) await ctx.scheduler.runAfter(0, internal.authRecovery.pruneTokens, { sessionId });
    return null;
  },
});

// Repair an interrupted legacy reset only after confirming its credential
// write in server logs. The unused session bounds the affected sign-ins.
export const repairInterruptedReset = internalMutation({
  args: { userId: v.id('users'), sessionId: v.id('authSessions') }, returns: v.null(),
  handler: async (ctx, { userId, sessionId }): Promise<null> => {
    const session = await ctx.db.get(sessionId);
    if (!session) return null;
    if (session.userId !== userId || await ctx.db.query('authRefreshTokens')
        .withIndex('sessionId', q => q.eq('sessionId', sessionId)).first()) {
      throw new Error('Expected an unused session for the same account');
    }
    const current = (await ctx.db.get(userId))?.sessionRevocation;
    if (!current || current.through < session._creationTime) await revoke(ctx, userId, session._creationTime);
    return null;
  },
});
