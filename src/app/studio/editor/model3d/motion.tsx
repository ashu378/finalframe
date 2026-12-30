import {
    ChevronLeft,
    ChevronRight,
    DiamondMinus,
    DiamondPlus,
    Pause,
    Play,
    Repeat2,
} from 'lucide-react';
import { addKey, clamp, fps, preset, same, sample, type Ease, type Part, type Shot } from './document';
import s from './model.module.css';

export function toggleKey(part: Part, at: number) {
    if (!part.keys.some((k) => same(k.at, at))) return addKey(part, at);
    const keys = part.keys.filter((k) => !same(k.at, at));
    return { ...part, keys, pose: sample({ ...part, keys }, keys.length ? 0 : at) };
}

type Props = {
    doc: Shot;
    part: Part;
    at: number;
    playing: boolean;
    loop: boolean;
    seek: (at: number) => void;
    play: () => void;
    repeat: () => void;
    update: (doc: Shot) => void;
    change: (part: Part, group?: string) => void;
};
export function Motion({ doc, part, at, playing, loop, seek, play, repeat, update, change }: Props) {
    const count = doc.duration * fps;
    const current = part.keys.find((k) => same(k.at, at));
    const prev = part.keys.filter((k) => k.at < at - 1e-7).at(-1);
    const next = part.keys.find((k) => k.at > at + 1e-7);
    const snap = (n: number) => Math.round(n * count) / count;
    const styles = ['Spin', 'Float', 'Reveal', 'Still'] as const;
    function drag(e: React.PointerEvent<HTMLButtonElement>, i: number) {
        e.stopPropagation();
        const marker = e.currentTarget;
        marker.setPointerCapture(e.pointerId);
        const bounds = marker.parentElement!.getBoundingClientRect();
        const startX = e.clientX;
        const key = part.keys[i];
        const group = crypto.randomUUID();
        const left = i ? part.keys[i - 1].at + 1 / count : 0;
        const right = i + 1 < part.keys.length ? part.keys[i + 1].at - 1 / count : 1;
        seek(key.at);
        const move = (event: PointerEvent) => {
            if (left > right || Math.abs(event.clientX - startX) < 2) return;
            const at = clamp(snap(key.at + (event.clientX - startX) / bounds.width), left, right);
            const keys = part.keys.map((k) => (k === key ? { ...k, at } : k));
            change({ ...part, keys }, group);
            seek(at);
        };
        marker.addEventListener('pointermove', move);
        marker.addEventListener(
            'lostpointercapture',
            () => marker.removeEventListener('pointermove', move),
            { once: true },
        );
    }
    return (
        <div className={s.motion}>
            <div className={s.motionBar}>
                <div className={s.row}>
                    <button
                        title="Previous key"
                        aria-label="Previous key"
                        disabled={!prev}
                        onClick={() => prev && seek(prev.at)}
                    >
                        <ChevronLeft />
                    </button>
                    <button
                        className={s.play}
                        title="Space"
                        aria-label={playing ? 'Pause motion' : 'Play motion'}
                        onClick={play}
                    >
                        {playing ? <Pause /> : <Play fill="currentColor" />}
                    </button>
                    <button
                        title="Next key"
                        aria-label="Next key"
                        disabled={!next}
                        onClick={() => next && seek(next.at)}
                    >
                        <ChevronRight />
                    </button>
                    <button title="Loop" aria-label="Loop motion" aria-pressed={loop} onClick={repeat}>
                        <Repeat2 />
                    </button>
                </div>
                <output>{(doc.duration * at).toFixed(2)}s</output>
                <select
                    aria-label="Clip length"
                    value={doc.duration}
                    onChange={(e) => update({ ...doc, duration: +e.target.value })}
                >
                    {Array.from({ length: 12 }, (_, i) => (
                        <option value={i + 1} key={i}>
                            {i + 1} s
                        </option>
                    ))}
                </select>
                <i />
                <button
                    title="Toggle key (K)"
                    aria-label={current ? 'Delete key' : 'Add key'}
                    aria-pressed={!!current}
                    onClick={() => change(toggleKey(part, at))}
                >
                    {current ? <DiamondMinus /> : <DiamondPlus />}
                    {current ? 'Delete key' : 'Add key'}
                </button>
                <select
                    title="Ease into key"
                    aria-label="Key easing"
                    disabled={!current || !prev}
                    value={current?.ease ?? 'Smooth'}
                    onChange={(e) => {
                        change({
                            ...part,
                            keys: part.keys.map((k) =>
                                k === current ? { ...k, ease: e.target.value as Ease } : k,
                            ),
                        });
                    }}
                >
                    <option>Linear</option>
                    <option>Smooth</option>
                    <option>Hold</option>
                </select>
            </div>
            <div className={s.track}>
                <div className={s.ticks}>
                    {Array.from({ length: doc.duration + 1 }, (_, i) => (
                        <span key={i}>{i}s</span>
                    ))}
                </div>
                <input
                    type="range"
                    min="0"
                    max={count}
                    step={1}
                    value={Math.round(at * count)}
                    aria-label="Motion playhead"
                    onChange={(e) => seek(e.target.valueAsNumber / count)}
                />
                <div className={s.keybar}>
                    {part.keys.map((k, i) => (
                        <button
                            key={i}
                            style={{ left: k.at * 100 + '%' }}
                            aria-label={'Key ' + (i + 1)}
                            aria-pressed={same(k.at, at)}
                            title={(k.at * doc.duration).toFixed(2) + 's · Drag to retime'}
                            onPointerDown={(e) => drag(e, i)}
                            onClick={(e) => {
                                if (!e.detail) seek(k.at);
                            }}
                        />
                    ))}
                    <div className={s.cursor} style={{ left: at * 100 + '%' }} />
                </div>
            </div>
            <div className={s.presets}>
                <b title={part.name}>{part.name}</b>
                <small>{part.keys.length} keys</small>
                {styles.map((name) => (
                    <button
                        key={name}
                        title={'Replace object motion · ' + name}
                        onClick={() => {
                            change(preset(part, name, at));
                            seek(0);
                        }}
                    >
                        {name}
                    </button>
                ))}
            </div>
        </div>
    );
}
