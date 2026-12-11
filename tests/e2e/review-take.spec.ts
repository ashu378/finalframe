import { expect, test } from '@playwright/test';
import path from 'node:path';

test('replays a shot and captures its displayed frame at the original resolution', async ({
    page,
}) => {
    await page.goto('/studio/review-take');
    const pathToFilm = path.resolve(
        'public/performances/remasters/late-order/305e226d4594/films.mp4',
    );
    await page.locator('input[type=file]').setInputFiles(pathToFilm);
    const player = page.locator('video');
    const halfSpeed = page.getByRole('button', { name: 'Half-speed playback' });
    await halfSpeed.click();
    await expect(halfSpeed).toHaveAttribute('aria-pressed', 'true');
    await player.evaluate(
        (video: HTMLVideoElement) =>
            new Promise<void>((done) => {
                video.addEventListener('seeked', () => done(), { once: true });
                video.currentTime = 8;
            }),
    );
    await page.getByRole('button', { name: 'Replay last 2 seconds' }).click();
    await expect
        .poll(() =>
            player.evaluate(
                (v: HTMLVideoElement) =>
                    !v.seeking &&
                    !v.paused &&
                    v.currentTime >= 6 &&
                    v.currentTime < 8,
            ),
        )
        .toBe(true);
    await page.getByRole('button', { name: 'Capture current frame' }).click();
    const frame = page.getByRole('link', {
        name: 'Download captured frame (PNG)',
    });
    await expect(frame).toHaveAttribute(
        'download',
        /films-6\.\d{3}s\.png/,
    );
    expect(
        await frame.evaluate(async (link: HTMLAnchorElement) => {
            const image = await createImageBitmap(
                await (await fetch(link.href)).blob(),
            );
            return [image.width, image.height];
        }),
    ).toEqual([960, 540]);
    await page
        .locator('input[type=file]')
        .setInputFiles(
            path.resolve('public/performances/remasters/late-order/305e226d4594/films.mp4'),
        );
    await expect(halfSpeed).toHaveAttribute('aria-pressed', 'false');
    await expect(frame).toHaveCount(0);
});
