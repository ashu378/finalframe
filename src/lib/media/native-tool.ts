import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';

type Tool = 'ffmpeg' | 'ffprobe';
const ready = new Map<Tool, Promise<string>>();
async function unpack(name: Tool) {
    const dir = await mkdtemp(join(tmpdir(), 'ff-native-'));
    const executable = join(dir, name);
    try {
        await pipeline(
            createReadStream(
                join(
                    process.cwd(),
                    '.media-tools',
                    name + '-' + process.arch + '.gz',
                ),
            ),
            createGunzip(),
            createWriteStream(executable, { flags: 'wx', mode: 0o700 }),
        );
        return executable;
    } catch (e) {
        await rm(dir, { recursive: true, force: true });
        throw e;
    }
}
export async function mediaTool(name: Tool) {
    const configured =
        name === 'ffmpeg' ? process.env.FFMPEG_PATH : process.env.FFPROBE_PATH;
    if (configured || process.env.VERCEL !== '1') return configured || name;
    let promise = ready.get(name);
    if (!promise) {
        promise = unpack(name).catch((e) => {
            ready.delete(name);
            throw e;
        });
        ready.set(name, promise);
    }
    return promise;
}
