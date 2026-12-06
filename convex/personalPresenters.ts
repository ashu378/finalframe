import { v } from 'convex/values';
import {
    query,
    mutation,
    type QueryCtx,
    type MutationCtx,
} from './_generated/server';
import { requireCurrentMember, requireProjectRole } from './authorization';
import type { Doc, Id } from './_generated/dataModel';
import { createProjectForMember } from './projects';

async function current(ctx: MutationCtx | QueryCtx) {
    const member = await requireCurrentMember(ctx);
    const profile = await ctx.db
        .query('personalPresenters')
        .withIndex('by_owner_studio', (q) =>
            q.eq('ownerId', member.user._id).eq('studioId', member.studio._id),
        )
        .unique();
    return { member, profile };
}

export const home = mutation({
    args: {},
    returns: v.string(),
    handler: async (ctx) => {
        const { member, profile } = await current(ctx);
        if (profile) {
            const { project } = await requireProjectRole(
                ctx,
                profile.projectId,
                ['OWNER'],
            );
            if (project.deletedAt || project.archivedAt)
                throw new Error(
                    'Restore the presenter project before continuing.',
                );
            return project.externalId;
        }
        const project = await createProjectForMember(ctx, {
            name: 'My presenter',
            contentType: 'ugc',
        });
        await ctx.db.insert('personalPresenters', {
            ownerId: member.user._id,
            studioId: member.studio._id,
            projectId: project.projectId,
        });
        return project.externalId;
    },
});

export const get = query({
    args: { target: v.optional(v.string()) },
    returns: v.union(
        v.null(),
        v.object({
            project: v.string(),
            name: v.string(),
            portrait: v.id('assets'),
            recording: v.id('assets'),
            voice: v.id('voices'),
            clone: v.boolean(),
            portraitUrl: v.optional(v.string()),
            recordingUrl: v.optional(v.string()),
        }),
    ),
    handler: async (ctx, { target }) => {
        const { profile } = await current(ctx);
        if (
            !profile?.portrait ||
            !profile.recording ||
            !profile.voice ||
            profile.revokedAt
        )
            return null;
        const { project } = await requireProjectRole(ctx, profile.projectId, [
            'OWNER',
        ]);
        const voice = await ctx.db.get(profile.voice);
        if (
            project.deletedAt ||
            project.archivedAt ||
            !voice ||
            voice.revokedAt ||
            voice.deletedAt ||
            voice.status !== 'READY'
        )
            return null;
        if (target && target !== project.externalId) {
            const other = await ctx.db
                .query('projects')
                .withIndex('by_external_id', (q) => q.eq('externalId', target))
                .unique();
            if (
                !other ||
                other.studioId !== profile.studioId ||
                other.ownerUserId !== profile.ownerId ||
                other.archivedAt ||
                other.deletedAt
            )
                return null;
            await requireProjectRole(ctx, other._id, ['OWNER']);
            const local = await ctx.db
                .query('voices')
                .withIndex('by_idempotency', (q) =>
                    q.eq(
                        'idempotencyKey',
                        'presenter:' + other._id + ':' + voice._id,
                    ),
                )
                .unique();
            if (
                !local ||
                local.revokedAt ||
                !local.sampleAssetIds.length ||
                !local.personalPortraitAssetId
            )
                return null;
            return {
                project: other.externalId,
                name: profile.name || 'My presenter',
                portrait: local.personalPortraitAssetId,
                recording: local.sampleAssetIds[0],
                voice: local._id,
                clone: local.kind === 'CLONED',
            };
        }
        const [picture, recording] = await Promise.all([
            ctx.db.get(profile.portrait),
            ctx.db.get(profile.recording),
        ]);
        if (
            !picture?.storageId ||
            !recording?.storageId ||
            picture.deletedAt ||
            recording.deletedAt
        )
            return null;
        const [portraitUrl, recordingUrl] = await Promise.all([
            ctx.storage.getUrl(picture.storageId),
            ctx.storage.getUrl(recording.storageId),
        ]);
        return {
            portraitUrl: portraitUrl || undefined,
            recordingUrl: recordingUrl || undefined,
            project: project.externalId,
            name: profile.name || 'My presenter',
            portrait: profile.portrait,
            recording: profile.recording,
            voice: profile.voice,
            clone: voice.kind === 'CLONED',
        };
    },
});

export const bind = mutation({
    args: {
        portrait: v.id('assets'),
        recording: v.id('assets'),
        voice: v.id('voices'),
        name: v.string(),
    },
    returns: v.null(),
    handler: async (ctx, args) => {
        const { member, profile } = await current(ctx);
        if (!profile || !args.name.trim() || args.name.length > 100)
            throw new Error('Set up the presenter project first.');
        await requireProjectRole(ctx, profile.projectId, ['OWNER']);
        const [portrait, recording, voice] = await Promise.all([
            ctx.db.get(args.portrait),
            ctx.db.get(args.recording),
            ctx.db.get(args.voice),
        ]);
        if (
            !portrait ||
            !recording ||
            !voice ||
            voice.projectId !== profile.projectId ||
            voice.createdByUserId !== member.user._id ||
            voice.status !== 'READY' ||
            voice.revokedAt ||
            !voice.sampleAssetIds.includes(args.recording) ||
            [portrait, recording].some(
                (a) =>
                    a.projectId !== profile.projectId ||
                    a.deletedAt ||
                    !a.storageId,
            ) ||
            !['image/jpeg', 'image/webp', 'image/png'].includes(
                portrait.mimeType || '',
            ) ||
            !recording.mimeType?.startsWith('audio/')
        )
            throw new Error(
                'Choose your own project portrait and voice recording.',
            );
        if (voice.kind === 'CLONED') {
            const consent =
                voice.currentConsentId &&
                (await ctx.db.get(voice.currentConsentId));
            if (
                consent?.subjectType !== 'SELF' ||
                consent.subjectUserId !== member.user._id ||
                !consent.permittedUses.includes('AVATAR_LIPSYNC')
            )
                throw new Error(
                    'Personal synthesis and lip sync require your recorded permission.',
                );
        }
        if (
            profile.voice &&
            profile.voice !== args.voice &&
            !profile.revokedAt
        ) {
            const old = await ctx.db.get(profile.voice);
            if (old && !old.revokedAt && !old.deletedAt)
                throw new Error(
                    'Revoke your previous presenter before enrolling a different voice.',
                );
        }
        await ctx.db.patch(profile._id, {
            ...args,
            name: args.name.trim(),
            revokedAt: undefined,
        });
        return null;
    },
});

export const retire = mutation({
    args: { voice: v.id('voices') },
    returns: v.null(),
    handler: async (ctx, { voice: id }) => {
        const { member, profile } = await current(ctx);
        if (!profile || profile.voice !== id)
            throw new Error('Presenter version has changed.');
        await requireProjectRole(ctx, profile.projectId, ['OWNER']);
        if (profile.revokedAt) return null;
        const voice = await ctx.db.get(id);
        if (!voice || voice.projectId !== profile.projectId)
            throw new Error('Presenter voice is unavailable.');
        const now = Date.now();
        if (!voice.revokedAt && voice.currentConsentId)
            await ctx.db.insert('voiceConsentEvents', {
                projectId: voice.projectId,
                voiceId: id,
                consentId: voice.currentConsentId,
                event: 'REVOKED',
                actorUserId: member.user._id,
                reason: 'Owner retired personal presenter',
                idempotencyKey: 'presenter-retire:' + id,
                createdAt: now,
            });
        await ctx.db.patch(id, {
            status: 'REVOKED',
            revokedAt: now,
            updatedAt: now,
        });
        await ctx.db.patch(profile._id, { revokedAt: now });
        return null;
    },
});

async function copyPersonalAsset(
    ctx: MutationCtx,
    assetId: Id<'assets'>,
    sourceProject: Id<'projects'>,
    project: Doc<'projects'>,
    actor: Id<'users'>,
) {
    const source = await ctx.db.get(assetId);
    if (
        !source?.storageId ||
        source.projectId !== sourceProject ||
        source.deletedAt ||
        source.studioId !== project.studioId
    )
        throw new Error('Presenter source is unavailable.');
    const now = Date.now();
    return ctx.db.insert('assets', {
        studioExternalId: project.studioExternalId,
        studioId: project.studioId,
        projectId: project._id,
        scope: 'PROJECT',
        originAssetId: assetId,
        source: source.source,
        storageId: source.storageId,
        roles: source.roles,
        name: source.name,
        mimeType: source.mimeType,
        checksum: source.checksum,
        byteSize: source.byteSize,
        metadata: source.metadata,
        rights: source.rights,
        moderation: source.moderation,
        retention: source.retention,
        provenance: { ...source.provenance, importedFromAssetId: assetId },
        importedByUserId: actor,
        importedAt: now,
        createdAt: now,
        updatedAt: now,
    });
}

/** Explicitly grant the selected voice to another project owned by the same user. */
export const useInProject = mutation({
    args: { target: v.string(), consent: v.literal(true) },
    returns: v.null(),
    handler: async (ctx, { target }) => {
        const { profile, member } = await current(ctx);
        if (
            !profile?.voice ||
            !profile.recording ||
            !profile.portrait ||
            profile.revokedAt
        )
            throw new Error('Enroll your presenter first.');
        await requireProjectRole(ctx, profile.projectId, ['OWNER']);
        const project = await ctx.db
            .query('projects')
            .withIndex('by_external_id', (q) => q.eq('externalId', target))
            .unique();
        if (
            !project ||
            project.ownerUserId !== member.user._id ||
            project.studioId !== member.studio._id ||
            project.archivedAt ||
            project.deletedAt
        )
            throw new Error('Choose an active project that you own.');
        await requireProjectRole(ctx, project._id, ['OWNER']);
        if (project._id === profile.projectId) return null;
        const source = await ctx.db.get(profile.voice);
        if (
            !source ||
            source.projectId !== profile.projectId ||
            source.revokedAt ||
            source.deletedAt ||
            source.status !== 'READY'
        )
            throw new Error('Presenter permission has expired.');
        const key = 'presenter:' + project._id + ':' + source._id;
        const prior = await ctx.db
            .query('voices')
            .withIndex('by_idempotency', (q) => q.eq('idempotencyKey', key))
            .unique();
        if (prior) {
            if (prior.revokedAt)
                throw new Error('Permission in this project was revoked.');
            return null;
        }
        const original = source.currentConsentId
            ? await ctx.db.get(source.currentConsentId)
            : null;
        if (
            source.kind === 'CLONED' &&
            (!original ||
                original.subjectUserId !== member.user._id ||
                (original.expiresAt && original.expiresAt <= Date.now()))
        )
            throw new Error('Current personal voice consent is required.');
        const portrait = await copyPersonalAsset(
            ctx,
            profile.portrait,
            profile.projectId,
            project,
            member.user._id,
        );
        const audio = await copyPersonalAsset(
            ctx,
            profile.recording,
            profile.projectId,
            project,
            member.user._id,
        );
        const now = Date.now(),
            id = await ctx.db.insert('voices', {
                studioExternalId: project.studioExternalId,
                studioId: project.studioId,
                projectId: project._id,
                originVoiceId: source._id,
                createdByUserId: member.user._id,
                importedByUserId: member.user._id,
                importedAt: now,
                kind: source.kind,
                name: source.name,
                status: 'READY',
                sampleAssetIds: [audio],
                personalPortraitAssetId: portrait,
                idempotencyKey: key,
                createdAt: now,
                updatedAt: now,
            });
        if (original && source.kind === 'CLONED') {
            const consentId = await ctx.db.insert('voiceConsents', {
                projectId: project._id,
                voiceId: id,
                subjectType: 'SELF',
                subjectUserId: member.user._id,
                grantedByUserId: member.user._id,
                consentVersion: 'personal-presenter-project-v1',
                permittedUses: original.permittedUses,
                projectScope: 'PROJECT',
                grantedAt: now,
                expiresAt: original.expiresAt,
                thirdPartyDisclosureAcceptedAt: now,
                idempotencyKey: key,
            });
            await ctx.db.patch(id, { currentConsentId: consentId });
            await ctx.db.insert('voiceConsentEvents', {
                projectId: project._id,
                voiceId: id,
                consentId,
                event: 'GRANTED',
                actorUserId: member.user._id,
                idempotencyKey: key,
                createdAt: now,
            });
        }
        return null;
    },
});
