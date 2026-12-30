export type CanvasKind = 'image' | 'video';

export type CanvasRequest = {
    kind: CanvasKind;
    title: string;
    prompt: string;
    durationSeconds: number;
    aspectRatio: '16:9' | '9:16' | '1:1';
    projectTitle?: string;
    projectId?: string;
    sceneId?: string;
    firstFrameAssetId?: string;
    referenceFile?: File;
};

export type CanvasQuote = {
    kind: CanvasKind;
    projectId: string;
    estimateId: string;
    hash: string;
    credits: number;
    maximumProviderCostUsd: number;
    model: string;
    expiresAt: number;
};

export type CanvasError = { ok: false; error: string; projectId?: string; retryable?: boolean };
export type CanvasPreview = { ok: true; quote: CanvasQuote } | CanvasError;
export type CanvasConfirmation = { ok: true; jobId: string } | CanvasError;
export type CanvasProgress =
    | { ok: true; status: 'pending'; progress: number }
    | { ok: true; status: 'completed'; progress: 100; assetId: string; url: string }
    | CanvasError;
