export const PHOTO_ACCEPT: string;
export function isHeicPhoto(file: Blob): boolean;
export function compatiblePhoto(file: File): Promise<File>;
export function compatibleFiles(files: Iterable<File>): Promise<File[]>;
