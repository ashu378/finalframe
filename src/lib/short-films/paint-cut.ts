import type { VideoSample } from 'mediabunny';
import type { planAssembly } from './assembly';
import { captionAt } from './local-edit';
type Part = ReturnType<typeof planAssembly>['parts'][number];
function wrap(ctx: CanvasRenderingContext2D, text: string, limit: number) {
    const lines: string[] = [];
    for (const word of text.split(/\s+/)) {
        const last = lines.length - 1;
        if (last >= 0 && ctx.measureText(lines[last] + ' ' + word).width <= limit)
            lines[last] += ' ' + word;
        else lines.push(word);
    }
    return lines;
}

export function paint(
    ctx: CanvasRenderingContext2D,
    sample: VideoSample | HTMLVideoElement,
    part: Part,
    t: number,
    title: string,
    time: number,
    duration: number,
    sound: AudioBuffer | null,
) {
    const { width: w, height: h } = ctx.canvas;
    const scale = Math.min(w / part.scan.width, h / part.scan.height);
    const sw = Math.min(w, Math.round(part.scan.width * scale));
    const sh = Math.min(h, Math.round(part.scan.height * scale));
    const cue = captionAt(part.captions, t);
    const side = w - sw > w * 0.48 && (part.captions.length > 0 || title);
    const x = side ? w - sw : Math.round((w - sw) / 2);
    ctx.fillStyle = side ? '#f6ead1' : '#111713';
    ctx.fillRect(0, 0, w, h);
    if ('draw' in sample) sample.draw(ctx, x, Math.round((h - sh) / 2), sw, sh);
    else ctx.drawImage(sample, x, Math.round((h - sh) / 2), sw, sh);
    ctx.save();
    if (side) {
        // Portrait source on a landscape canvas. Keep the complete portrait,
        // with a timed typographic transcript in the space beside it.
        const margin = w * 0.053,
            width = x - margin * 2;
        ctx.fillStyle = '#b43719';
        ctx.fillRect(x - 7, 0, 7, h);
        ctx.fillRect(margin, h * 0.875, (width * time) / duration, 4);
        const opening = title && time < 2.4 && !cue;
        if (!opening) {
            ctx.font = 'bold 30px Arial, sans-serif';
            ctx.fillText(title, margin, h * 0.14, width);
        }
        if (cue) {
            let font = 82,
                lines: string[];
            do {
                ctx.font = 'bold ' + font + 'px Georgia, serif';
                lines = wrap(ctx, cue, width);
                if (lines.length * font * 1.1 <= h * 0.6) break;
                font -= 2;
            } while (font >= 24);
            const entry = part.captions.find((c) => c.start <= t && c.end > t)!;
            const rise = 12 * Math.pow(Math.max(0, 1 - (t - entry.start) / 0.18), 3);
            ctx.textBaseline = 'middle';
            lines.forEach((line, i) => {
                ctx.fillStyle = i === lines.length - 1 ? '#b43719' : '#1c211c';
                ctx.fillText(
                    line,
                    margin,
                    h * 0.5 + (i - (lines.length - 1) / 2) * font * 1.1 + rise,
                    width,
                );
            });
        } else if (opening) {
            const ease = 1 - Math.pow(Math.max(0, 1 - time / 0.65), 3);
            ctx.fillRect(margin, h * 0.395, width * 0.22 * ease, 7);
            ctx.fillStyle = '#1c211c';
            ctx.font = 'bold 102px Georgia, serif';
            ctx.fillText(title, margin, h * 0.58 + 22 * (1 - ease), width);
        } else {
            // Draw a short envelope of the original sound during pauses in
            // the captions. A silent take gets a stationary horizon instead.
            const samples = sound?.getChannelData(0);
            const middle = Math.round(t * 48000);
            const bars = 89;
            const step = width / bars;
            ctx.translate(margin, h / 2);
            ctx.beginPath();
            ctx.arc(width / 2, -h * 0.06, h * 0.155, Math.PI, 2 * Math.PI);
            ctx.fill();
            ctx.fillStyle = '#1c211c';
            for (let i = 0; i < bars; i++) {
                const from = middle + (i - 44) * 960;
                let power = 0;
                if (samples)
                    for (let j = Math.max(from, 0); j < Math.min(from + 960, samples.length); j += 4)
                        power += samples[j] * samples[j];
                const length = 6 + h * 0.28 * Math.min(1, Math.sqrt(power / 240) * 7);
                ctx.fillRect(step * (i + 0.25), -length / 2, step * 0.5, length);
            }
        }
    } else {
        const base = Math.min(w, h);
        ctx.textAlign = 'center';
        if (title && time < 2.8) {
            ctx.globalAlpha = Math.min(1, (2.8 - time) / 0.42);
            ctx.font = 'bold ' + Math.round(base * 0.06) + 'px Georgia, serif';
            const width = Math.min(w * 0.86, ctx.measureText(title).width + 54);
            ctx.fillStyle = '#151b17ee';
            ctx.fillRect((w - width) / 2, h * 0.067, width, base * 0.105);
            ctx.fillStyle = '#fff2da';
            ctx.fillText(title, w / 2, h * 0.067 + base * 0.072, width - 32);
            ctx.globalAlpha = 1;
        }
        if (cue) {
            const font = Math.round(base * 0.047);
            ctx.font = 'bold ' + font + 'px Arial, sans-serif';
            const lines = wrap(ctx, cue, w * 0.81);
            const height = font * (lines.length * 1.22 + 0.52);
            const top = h * (w >= h ? 0.926 : 0.808) - height;
            const width = Math.min(
                w * 0.86,
                Math.max(...lines.map((l) => ctx.measureText(l).width)) + font,
            );
            ctx.fillStyle = '#0c100dd9';
            ctx.beginPath();
            ctx.roundRect((w - width) / 2, top, width, height, 8);
            ctx.fill();
            ctx.fillStyle = '#fffaf0';
            lines.forEach((line, i) =>
                ctx.fillText(line, w / 2, top + font * (1.16 + i * 1.22), width - font * 0.65),
            );
        }
    }
    ctx.restore();
    // Transitions take place inside the incoming shot. Never move a dialogue cue or shorten audio.
    const length = part.end - part.start;
    const entrance = Math.min(1, t / Math.min(0.42, length / 3));
    const label = part.heading?.trim();
    if (label && t < 3.6) {
        const unit = Math.min(w, h);
        const font = Math.round(unit * 0.045);
        ctx.save();
        ctx.font = 'bold ' + font + 'px Arial, sans-serif';
        const width = Math.min(w * 0.87, ctx.measureText(label).width + font * 1.6);
        const left = w * 0.06 - Math.pow(1 - entrance, 3) * unit * 0.08;
        const bottom = h * 0.64;
        ctx.globalAlpha = Math.min(
            1,
            entrance * 2,
            (Math.min(3.6, length) - t) / Math.min(0.28, length / 3),
        );
        ctx.fillStyle = '#141912ed';
        ctx.fillRect(left, bottom - font * 1.7, width, font * 1.7);
        ctx.fillStyle = '#cff64a';
        ctx.fillRect(left, bottom - font * 1.7, font * 0.16, font * 1.7);
        ctx.fillStyle = '#fff';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, left + font * 0.8, bottom - font * 0.83, width - font * 1.35);
        ctx.restore();
    }
    if (entrance < 1 && part.transition && part.transition !== 'cut') {
        ctx.save();
        ctx.fillStyle = '#101411';
        if (part.transition === 'wipe') {
            const edge = w * (1 - (1 - entrance) ** 3);
            ctx.fillRect(edge, 0, w, h);
            ctx.fillStyle = '#cff64a';
            ctx.fillRect(edge, 0, w * 0.012, h);
        } else {
            ctx.globalAlpha = 1 - entrance;
            ctx.fillRect(0, 0, w, h);
        }
        ctx.restore();
    }
}
