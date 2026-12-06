// Vercel builds run on Linux. Keep the native tools compressed in the function bundle.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { pipeline } = require('node:stream/promises');
const { createGzip } = require('node:zlib');
async function prepare() {
    if (process.env.VERCEL !== '1') return;
    if (
        process.platform !== 'linux' ||
        !['x64', 'arm64'].includes(process.arch)
    )
        throw new Error('Unsupported Vercel build architecture');
    const root = path.join(process.cwd(), '.media-tools');
    await fsp.mkdir(root, { recursive: true });
    const binary = (name) =>
        path.join(
            process.cwd(),
            'node_modules',
            '@seankit',
            name + '-linux-' + process.arch,
            'bin',
            name,
        );
    const testDir = await fsp.mkdtemp(
        path.join(os.tmpdir(), 'ff-media-check-'),
    );
    try {
        const filename = path.join(testDir, 'check.mp4');
        execFileSync(
            binary('ffmpeg'),
            [
                '-loglevel',
                'error',
                '-f',
                'lavfi',
                '-i',
                'color=size=64x64:rate=24',
                '-f',
                'lavfi',
                '-i',
                'sine=frequency=440',
                '-t',
                '0.3',
                '-c:v',
                'libx264',
                '-pix_fmt',
                'yuv420p',
                '-c:a',
                'aac',
                filename,
            ],
            { timeout: 30000 },
        );
        const probe = JSON.parse(
            execFileSync(binary('ffprobe'), [
                '-v',
                'error',
                '-show_entries',
                'stream=codec_name',
                '-of',
                'json',
                filename,
            ]),
        );
        if (
            !['h264', 'aac'].every((c) =>
                probe.streams.some((s) => s.codec_name === c),
            )
        )
            throw new Error('Native media smoke test failed');
        for (const name of ['ffmpeg', 'ffprobe'])
            await pipeline(
                fs.createReadStream(binary(name)),
                createGzip({ level: 4 }),
                fs.createWriteStream(
                    path.join(root, name + '-' + process.arch + '.gz'),
                ),
            );
        console.log('Native H.264 and AAC render verified for ' + process.arch);
    } finally {
        await fsp.rm(testDir, { recursive: true, force: true });
    }
}
prepare().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
});
