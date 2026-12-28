import type { VideoSample } from 'mediabunny';

export interface Cue {
    start: number;
    end: number;
    text: string;
}

export interface LocalEdit {
    start: number;
    end: number;
    captions: Cue[];
    fade: boolean;
}

function seconds(value: string) {
    const match = /^(\d{1,3}):([0-5]\d):([0-5]\d)[,.](\d{3})$/.exec(value);
    if (!match) throw Error('Check the timestamps in your SRT file.');
    return +match[1] * 3600 + +match[2] * 60 + +match[3] + +match[4] / 1000;
}

// Only timed plain text goes to the renderer. Never interpret subtitle markup.
export function readSubtitles(input: string): Cue[] {
    const blocks = input
        .replace(/\r\n?/g, '\n')
        .trim()
        .split(/\n[ \t]*\n+/);
    if (blocks.length > 3000) throw Error('Choose a file with up to 3,000 captions.');
    let lastEnd = 0;
    return blocks.map((block, index) => {
        const lines = block.split('\n').map((line) => line.trim());
        if (/^\d+$/.test(lines[0])) lines.shift();
        const times = lines.shift()?.split(/\s*-->\s*/);
        const text = lines
            .join(' ')
            .replace(/<\/?[ibu]>/gi, '')
            .replace(/\s+/g, ' ')
            .trim();
        if (times?.length !== 2 || !text || text.length > 180)
            throw Error(
                'Check the timing and text of caption ' + (index + 1) + ' (up to 180 characters).',
            );
        const start = seconds(times[0]),
            end = seconds(times[1]);
        if (end <= start || start < lastEnd)
            throw Error('Caption ' + (index + 1) + ' overlaps or has an invalid time range.');
        lastEnd = end;
        return { start, end, text };
    });
}

export function cutCaptions(cues: Cue[], start: number, end: number): Cue[] {
    return cues
        .filter((c) => c.end > start && c.start < end)
        .map((c) => ({
            start: Math.max(0, c.start - start),
            end: Math.min(c.end, end) - start,
            text: c.text,
        }));
}

export function captionAt(cues: Cue[], time: number) {
    let low = 0,
        high = cues.length;
    while (low < high) {
        const mid = (low + high) >>> 1;
        if (cues[mid].end <= time) low = mid + 1;
        else high = mid;
    }
    const cue = cues[low];
    return cue && cue.start <= time ? cue.text : '';
}

export function fadeOpacity(time: number, duration: number) {
    const ramp = Math.min(0.32, duration / 2);
    return Math.max(0, Math.min(1, (ramp - Math.min(time, duration - time)) / ramp));
}

// Mediabunny applies the frame transform and resets timestamps to the cut
// before calling this hook. Reuse one canvas for the entire export.
export function paintEdit(width: number, height: number, edit: LocalEdit) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error('This browser cannot draw captions.');
    const duration = edit.end - edit.start;
    const font = Math.round(Math.min(width, height) * 0.044);
    const lineHeight = Math.round(font * 1.25);
    ctx.font = 'bold ' + font + 'px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const maxWidth = width * 0.8;
    let lastText = '',
        lines: string[] = [];
    return (sample: VideoSample) => {
        const time = sample.timestamp;
        const text = captionAt(edit.captions, time);
        const opacity = edit.fade ? fadeOpacity(time, duration) : 0;
        if (!text && !opacity) return sample;
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, width, height);
        sample.draw(ctx, 0, 0, width, height);
        if (text) {
            if (lastText !== text) {
                lastText = text;
                lines = [];
                let line = '';
                for (const word of text.split(' ')) {
                    const next = line ? line + ' ' + word : word;
                    if (line && ctx.measureText(next).width > maxWidth) {
                        lines.push(line);
                        line = word;
                    } else line = next;
                }
                lines.push(line);
            }
            const top = height * 0.81 - lines.length * lineHeight;
            const box =
                Math.min(maxWidth, Math.max(...lines.map((l) => ctx.measureText(l).width))) + font;
            ctx.fillStyle = 'rgba(10,12,14,0.78)';
            ctx.beginPath();
            ctx.roundRect(
                (width - box) / 2,
                top - font * 0.25,
                box,
                lines.length * lineHeight + font * 0.5,
                font * 0.3,
            );
            ctx.fill();
            ctx.fillStyle = '#fff';
            lines.forEach((line, i) =>
                ctx.fillText(line, width / 2, top + (i + 0.5) * lineHeight, maxWidth),
            );
        }
        if (opacity) {
            ctx.fillStyle = 'rgba(0,0,0,' + opacity + ')';
            ctx.fillRect(0, 0, width, height);
        }
        return canvas;
    };
}
