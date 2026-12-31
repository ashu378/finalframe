export function checkPortrait(file: Blob): Promise<{ width: number; height: number }>;
export function preparePortrait(
    file: File,
    choice?: string,
): Promise<{ file: File; format: string; adjusted: boolean }>;
export function decodeVoice(file: Blob): Promise<AudioBuffer>;
export function voiceClip(buffer: AudioBuffer, start: number, end: number): File;
export function suggestedEnd(buffer: AudioBuffer): number;
