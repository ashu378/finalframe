'use server';

import { api } from '../../../../convex/_generated/api';
import type { Id } from '../../../../convex/_generated/dataModel';
import { getAuthenticatedConvexClient } from '@/lib/convex/server';
import { confirmShotGeneration, previewShotGeneration } from '@/lib/generation/actions';
import {
    CanvasInputError,
    checkRequest,
    openCanvasProject,
    prepareScenes,
    saveCanvasShot,
} from './scenes';
import type {
    CanvasConfirmation,
    CanvasError,
    CanvasPreview,
    CanvasProgress,
    CanvasQuote,
    CanvasRequest,
} from './types';

export type { CanvasQuote, CanvasRequest } from './types';

function failure(error: unknown, fallback: string, projectId?: string): CanvasError {
    const message = error instanceof Error ? error.message : '';
    let safe = fallback;
    if (error instanceof CanvasInputError) safe = message;
    else if (
        /unauthenticated|not authenticated|verified Convex identity|authentication required|not signed in|unauthorized/i.test(
            message,
        )
    )
        safe = 'Sign in to Final Frame to use this studio.';
    else if (/insufficient credits|insufficient available|credit balance/i.test(message))
        safe = 'Your studio has insufficient credits for this request.';
    else if (/budget|paid testing|worker is disabled/i.test(message))
        safe = 'Generation is unavailable within this studio’s spending limits.';
    else if (
        /STORYBOARD_IMAGE_(ESTIMATE_EXPIRED|QUOTE_CHANGED|SHOT_CHANGED|SOURCE_CHANGED|VERSION_CHANGED)/.test(
            message,
        )
    )
        safe = 'The image quote expired or the scene changed. Review a new estimate.';
    else if (/STORYBOARD_IMAGE_(SOURCE_INVALID|UNAVAILABLE)|must be approved/.test(message))
        safe = 'Select an available reference image from this project.';
    else if (/IMAGE_PRICE|IMAGE_MODEL|catalog unavailable|model is unavailable/i.test(message))
        safe = 'The image model price could not be verified. Try again later.';
    return { ok: false, error: safe, ...(projectId ? { projectId } : {}) };
}

function validQuote(quote: CanvasQuote) {
    return (
        quote &&
        (quote.kind === 'image' || quote.kind === 'video') &&
        typeof quote.model === 'string' &&
        quote.model &&
        typeof quote.projectId === 'string' &&
        quote.projectId &&
        typeof quote.estimateId === 'string' &&
        quote.estimateId &&
        typeof quote.hash === 'string' &&
        /^[a-f0-9]{64}$/.test(quote.hash) &&
        Number.isSafeInteger(quote.credits) &&
        quote.credits > 0 &&
        Number.isFinite(quote.maximumProviderCostUsd) &&
        quote.maximumProviderCostUsd > 0 &&
        Number.isFinite(quote.expiresAt)
    );
}

export async function previewCanvasBatch(requests: CanvasRequest[]): Promise<CanvasPreview[]> {
    if (!Array.isArray(requests) || !requests.length || requests.length > 3)
        return [{ ok: false, error: 'Review up to three scenes at a time.' }];
    let projectId: string | undefined;
    try {
        requests.forEach(checkRequest);
        const first = requests[0];
        if (
            requests.some((item) => item.projectId !== first.projectId) ||
            new Set(requests.map((item) => item.sceneId || item.title)).size !== requests.length
        ) {
            throw new CanvasInputError('Choose separate scenes from a single canvas.');
        }
        const client = await getAuthenticatedConvexClient();
        const project = await openCanvasProject(client, first);
        projectId = project.projectId;
        const { prepared, session } = await prepareScenes(client, project, requests);
        return await Promise.all(
            prepared.map(async (scene): Promise<CanvasPreview> => {
                const { kind, durationSeconds, aspectRatio } = scene.request;
                try {
                    const { productionId, shotId, reference } = await saveCanvasShot(
                        client,
                        session,
                        scene,
                    );
                    let quote: CanvasQuote;
                    if (kind === 'image') {
                        const estimate = await client.action(api.storyboardImages.preview, {
                            shotId,
                            operation: 'FRAME',
                            referenceAssetIds: reference ? [reference] : [],
                            instructions: `Keep the subject and key details inside a centered ${aspectRatio} crop of the square storyboard frame.`,
                        });
                        if (
                            typeof estimate.estimateId !== 'string' ||
                            typeof estimate.requestHash !== 'string' ||
                            typeof estimate.maximumProviderCostUsd !== 'number' ||
                            typeof estimate.model !== 'string' ||
                            typeof estimate.expiresAt !== 'number' ||
                            !Array.isArray(estimate.alternatives) ||
                            estimate.alternatives.length !== 1
                        ) {
                            throw new CanvasInputError(
                                'Could not verify the single-image price. Try a fresh estimate.',
                            );
                        }
                        // One FRAME is exactly one preparation job, billed at one
                        // credit by createCanonicalPreparationJob in Convex.
                        quote = {
                            kind,
                            projectId: project.projectId,
                            estimateId: estimate.estimateId,
                            hash: estimate.requestHash,
                            credits: 1,
                            maximumProviderCostUsd: estimate.maximumProviderCostUsd,
                            model: estimate.model,
                            expiresAt: estimate.expiresAt,
                        };
                    } else {
                        const result = await previewShotGeneration({
                            productionId,
                            shotId,
                            requestId: crypto.randomUUID(),
                        });
                        if (!result.success || !result.quote) {
                            throw new CanvasInputError(
                                result.error ||
                                    'No video model supports this scene. Try a different duration or format.',
                            );
                        }
                        const estimate = result.quote;
                        if (
                            estimate.generationDurationSeconds !== undefined &&
                            estimate.generationDurationSeconds !== durationSeconds
                        ) {
                            throw new CanvasInputError(
                                'This model cannot generate the exact scene length. Try a different duration.',
                            );
                        }
                        quote = {
                            kind,
                            projectId: project.projectId,
                            estimateId: estimate.estimateId,
                            hash: estimate.quoteHash,
                            credits: estimate.totalCredits,
                            maximumProviderCostUsd: estimate.providerHoldMicros / 1e6,
                            model: estimate.model,
                            expiresAt: estimate.expiresAt,
                        };
                    }
                    if (!validQuote(quote) || quote.expiresAt <= Date.now())
                        throw new CanvasInputError('Get a fresh estimate before generating.');
                    return { ok: true, quote };
                } catch (error) {
                    return failure(
                        error,
                        `Could not verify the ${kind} cost. Check the scene and studio setup.`,
                        project.projectId,
                    );
                }
            }),
        );
    } catch (error) {
        return requests.map(() =>
            failure(
                error,
                'Could not open the canvas project. Check your studio and sign-in.',
                projectId,
            ),
        );
    }
}

export async function previewCanvasGeneration(input: CanvasRequest): Promise<CanvasPreview> {
    return (await previewCanvasBatch([input]))[0];
}

/** The user confirms a specific estimate. Convex loads the price and input
 * from its authenticated, immutable estimate, checks expiry and source
 * versions, and returns the same job on a replay. Never regenerate a quote
 * during confirmation or forward client-supplied costs to a worker. */
export async function confirmCanvasGeneration(quote: CanvasQuote): Promise<CanvasConfirmation> {
    if (!validQuote(quote)) return { ok: false, error: 'Review a new estimate before generating.' };
    try {
        let jobId: string | undefined;
        if (quote.kind === 'image') {
            const client = await getAuthenticatedConvexClient();
            const result = await client.mutation(api.storyboardImages.confirm, {
                estimateId: quote.estimateId as Id<'storyboardImageEstimates'>,
                requestHash: quote.hash,
            });
            jobId = result?.jobIds?.[0];
        } else {
            const result = await confirmShotGeneration({
                estimateId: quote.estimateId,
                quoteHash: quote.hash,
            });
            if (!result.success)
                return { ok: false, error: result.error || 'Check the saved job before trying again.' };
            jobId = result.jobId;
        }
        if (!jobId) throw new Error('MISSING_JOB');
        return { ok: true, jobId };
    } catch (error) {
        return failure(
            error,
            'Could not verify the submission. Check your saved jobs before requesting a new estimate.',
        );
    }
}

export async function confirmCanvasBatch(quotes: CanvasQuote[]): Promise<CanvasConfirmation[]> {
    if (!Array.isArray(quotes) || !quotes.length || quotes.length > 3)
        return [{ ok: false, error: 'Confirm up to three scenes at a time.' }];
    if (
        quotes.some((quote) => !validQuote(quote) || quote.projectId !== quotes[0].projectId) ||
        new Set(quotes.map((quote) => quote.estimateId)).size !== quotes.length
    ) {
        return quotes.map(() => ({ ok: false, error: 'Review separate estimates from one canvas.' }));
    }
    return Promise.all(quotes.map(confirmCanvasGeneration));
}

export async function pollCanvasBatch(jobIds: string[]): Promise<CanvasProgress[]> {
    if (!Array.isArray(jobIds) || !jobIds.length || jobIds.length > 24)
        return [{ ok: false, error: 'Check up to 24 jobs at a time.' }];
    const retry: CanvasError = {
        ok: false,
        retryable: true,
        error: 'Check your connection and sign-in, then refresh this saved job.',
    };
    const client = await getAuthenticatedConvexClient().catch(() => null);
    if (!client) return jobIds.map(() => retry);
    return Promise.all(
        jobIds.map(async (id): Promise<CanvasProgress> => {
            try {
                const { job } = await client.query(api.generationJobs.get, {
                    jobId: id as Id<'generationJobs'>,
                });
                const modality = job && 'modality' in job ? job.modality : undefined;
                if (modality !== 'IMAGE' && modality !== 'VIDEO')
                    return { ok: false, error: 'This job is unavailable.' };
                if (['FAILED', 'CANCELED', 'CANCELLED'].includes(job.status)) {
                    return {
                        ok: false,
                        error:
                            job.errorMessage ||
                            (job.status === 'FAILED'
                                ? 'The generation failed.'
                                : 'Generation canceled.'),
                    };
                }
                if (job.status !== 'COMPLETED')
                    return {
                        ok: true,
                        status: 'pending',
                        progress: Math.max(0, Math.min(99, Number(job.progress) || 0)),
                    };
                const assetId = job.assetId as Id<'assets'>;
                if (!assetId) return retry;
                // The existing download route streams video only. Resolve stills
                // afresh via the authenticated asset query after every reconnect.
                const url =
                    modality === 'VIDEO'
                        ? `/api/download/asset/${assetId}`
                        : (await client.query(api.assetStorage.resolveAuthorizedMedia, { assetId }))
                              ?.url;
                if (!url) return retry;
                return { ok: true, status: 'completed', progress: 100, assetId, url };
            } catch {
                return retry;
            }
        }),
    );
}

export async function pollCanvasGeneration(jobId: string): Promise<CanvasProgress> {
    return (await pollCanvasBatch([jobId]))[0];
}
