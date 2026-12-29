'use client';

import { PerformancePanel } from '@/components/production-workspace/performance-panel';

import { useState, type RefObject } from 'react';
import { cutCaptions, readSubtitles, type Cue } from '@/lib/short-films/local-edit';
import { FormatExport } from '../format-export';
import styles from './local-cut.module.css';

export function LocalCut({
    file,
    video,
}: {
    file: File;
    video: RefObject<HTMLVideoElement | null>;
}) {
    const [source] = useState(() => ({
        duration: video.current?.duration ?? 0,
        width: video.current?.videoWidth ?? 0,
        height: video.current?.videoHeight ?? 0,
    }));
    const { duration, width, height } = source;
    const [startText, setStart] = useState('0');
    const [endText, setEnd] = useState(String(duration));
    const [fade, setFade] = useState(false);
    const [track, setTrack] = useState<{ name: string; cues: Cue[] }>();
    const [error, setError] = useState('');
    const [reading, setReading] = useState(false);
    const [busy, setBusy] = useState(false);
    const [revision, setRevision] = useState(0);
    const start = Number(startText),
        end = Number(endText);
    const valid =
        !!startText &&
        !!endText &&
        start >= 0 &&
        end <= duration &&
        end > start &&
        Number.isFinite(end);
    const captions = valid && track ? cutCaptions(track.cues, start, end) : [];
    const mark = () =>
        String(Math.min(duration, Number((video.current?.currentTime ?? 0).toFixed(3))));
    const format = width === height ? 'square' : width > height ? 'wide' : 'vertical';

    async function importSrt(srt: File) {
        setTrack(undefined);
        setError('');
        setReading(true);
        try {
            if (srt.size > 512 * 1024) throw Error('Choose an SRT file under 512 KB.');
            const cues = readSubtitles(await srt.text());
            if (cues[0].start >= duration) throw Error('The captions start after this video ends.');
            setRevision((n) => n + 1);
            setTrack({ name: srt.name, cues });
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not read these captions.');
        } finally {
            setReading(false);
        }
    }

    return (
        <div className={styles.edit}>
            <p className={styles.badge}>Local edit · 0 credits</p>
            <fieldset disabled={busy || reading}>
                <legend>Keep this range</legend>
                <div className={styles.range}>
                    <label>
                        Start (sec)
                        <input
                            type="number"
                            step="any"
                            min={0}
                            max={duration}
                            value={startText}
                            onChange={(e) => setStart(e.target.value)}
                        />
                        <button type="button" onClick={() => setStart(mark())}>
                            Set start here
                        </button>
                    </label>
                    <label>
                        End (sec)
                        <input
                            type="number"
                            step="any"
                            min={0}
                            max={duration}
                            value={endText}
                            onChange={(e) => setEnd(e.target.value)}
                        />
                        <button type="button" onClick={() => setEnd(mark())}>
                            Set end here
                        </button>
                    </label>
                </div>
                {valid ? (
                    <p>
                        {(end - start).toFixed(2)} seconds selected
                        {' · '}
                        <button
                            type="button"
                            onClick={() => {
                                setStart('0');
                                setEnd(String(duration));
                            }}
                        >
                            Use full video
                        </button>
                    </p>
                ) : (
                    <p role="alert">
                        Choose an end after the start, up to {duration.toFixed(3)} seconds.
                    </p>
                )}
                <label className={styles.toggle}>
                    <input
                        type="checkbox"
                        checked={fade}
                        onChange={(e) => setFade(e.target.checked)}
                    />
                    Fade picture in and out
                </label>
                <label className={styles.file}>
                    {track ? 'Replace captions' : 'Add captions from an SRT file'}
                    <input
                        aria-label="Burn in captions (optional SRT)"
                        type="file"
                        accept=".srt,application/x-subrip"
                        onChange={(e) => {
                            const srt = e.currentTarget.files?.[0];
                            e.currentTarget.value = '';
                            if (srt) void importSrt(srt);
                        }}
                    />
                </label>
                {track && (
                    <p>
                        {track.name} · {captions.length} of {track.cues.length} captions in this cut
                    </p>
                )}
                {error && <p role="alert">{error}</p>}
                {(track || error) && (
                    <button
                        type="button"
                        onClick={() => {
                            setTrack(undefined);
                            setError('');
                        }}
                    >
                        Remove captions
                    </button>
                )}
            </fieldset>
            {valid && !error && !reading && <PerformancePanel key={[start,end,revision].join('-')}
                disabled={busy} source={[{file,start,duration:end-start,captions:track?.cues}]}
                jump={at=>{if(video.current)video.current.currentTime=start+at;}}/>}
            {valid && !error && !reading && (!track || captions.length > 0) ? (
                <FormatExport
                    key={JSON.stringify([start, end, fade, !!track, revision])}
                    sourceFile={file}
                    slug={(file.name.replace(/\.mp4$/i, '') || 'take') + '-cut'}
                    initialFormat={format}
                    edit={{ start, end, captions, fade }}
                    onBusy={setBusy}
                />
            ) : track && valid && !captions.length ? (
                <p role="alert">Adjust the range or remove the captions to export.</p>
            ) : null}
        </div>
    );
}
