import { useState } from 'react';
import { Volume2, Diamond, RotateCcw, Trash2, Copy, Lock, Captions, Type, Film } from 'lucide-react';
import {
    adjust,
    bound,
    frame,
    fps,
    limit,
    titleOf,
    type Lane,
    type Item,
    pose,
} from '@/lib/timeline/model';
import type { Controls } from './controls';
import s from './editor.module.css';

function NumberField({
    label,
    value,
    on,
    min,
    max,
    step = 0.01,
}: {
    label: string;
    value: number;
    on: (v: number) => void;
    min: number;
    max: number;
    step?: number;
}) {
    const [typing, set] = useState<string>();
    return (
        <label>
            {label}
            <input
                type="number"
                aria-label={label}
                min={min}
                max={max}
                step={step}
                value={typing ?? Number(value.toFixed(3))}
                onChange={(e) => set(e.target.value)}
                onBlur={() => {
                    if (typing && Number.isFinite(+typing)) on(bound(+typing, min, max));
                    set(undefined);
                }}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                }}
            />
        </label>
    );
}
function Slider({
    label,
    value,
    on,
    min,
    max,
}: {
    label: string;
    value: number;
    on: (n: number) => void;
    min: number;
    max: number;
}) {
    return (
        <label className={s.slider}>
            {label}
            <input
                aria-label={label}
                type="range"
                value={Math.round(value)}
                min={min}
                max={max}
                onChange={(e) => on(e.target.valueAsNumber)}
            />
            <output>{Math.round(value)}</output>
        </label>
    );
}
export function Inspector({ ctl }: { ctl: Controls }) {
    const { p, selected: c, patch, seek } = ctl;
    const m = p.media.find((a) => a.id === c?.asset);
    if (!c)
        return (
            <div className={s.emptyInfo}>
                <Film />
                Select a clip on the timeline to edit its timing, picture or sound.
            </div>
        );
    const sound = c.lane === 'Audio' || c.lane === 'Voice',
        timed = m && m.kind !== 'image';
    const locked = p.locked.includes(c.lane);
    const Icon = c.lane === 'Captions' ? Captions : m ? Film : Type;
    function time(what: 'left' | 'move' | 'right', delta: number) {
        const next = adjust(c!, what, delta, m);
        patch(next);
        seek(next.start);
    }
    function tempo(rate: number) {
        const length = frame(Math.floor((c!.length * c!.rate * fps) / rate + 0.0001) / fps);
        patch({ rate, length });
    }
    function layer(value: Lane) {
        patch({ lane: value });
    }
    const choices: Lane[] = m
        ? sound
            ? ['Voice', 'Audio']
            : ['Video', 'Overlay']
        : ['Titles', 'Captions'];
    const heading = titleOf(p, c);
    const alternatives = p.media.filter(
        (a) =>
            a.id !== m?.id &&
            (sound ? a.audio : a.kind !== 'audio') &&
            (a.kind === 'image' || a.duration >= c.length * c.rate - 0.0001),
    );
    function replaceAsset(id: string) {
        const source = alternatives.find((a) => a.id === id);
        if (source) patch({ asset: source.id, offset: 0, rate: source.kind === 'image' ? 1 : c!.rate });
    }
    const modifyEnd = (v: Partial<Item>) => patch({ endPose: { ...pose(c, 1), ...v } });
    return (
        <fieldset disabled={locked} className={s.inspector}>
            <div className={s.clipName}>
                <Icon />
                <strong title={heading}>{heading}</strong>
                <button aria-label="Duplicate selection" onClick={ctl.duplicate}>
                    <Copy />
                </button>
                <button aria-label="Remove selection" onClick={ctl.remove}>
                    <Trash2 />
                </button>
            </div>
            {locked && (
                <p>
                    <Lock /> Unlock {c.lane} to edit it.
                </p>
            )}
            {!m && (
                <section>
                    <textarea
                        aria-label="Text content"
                        rows={3}
                        maxLength={180}
                        value={c.text}
                        onChange={(e) => patch({ text: e.target.value })}
                    />
                    <div className={s.pair}>
                        <select
                            aria-label="Typeface"
                            value={c.font}
                            onChange={(e) => patch({ font: e.target.value })}
                        >
                            {['Arial', 'Georgia', 'Impact', 'Courier New', 'Trebuchet MS'].map((f) => (
                                <option key={f}>{f}</option>
                            ))}
                        </select>
                        <input
                            type="color"
                            aria-label="Text colour"
                            value={c.color}
                            onChange={(e) => patch({ color: e.target.value })}
                        />
                    </div>
                    <label className={s.check}>
                        <input
                            type="checkbox"
                            checked={c.box}
                            onChange={(e) => patch({ box: e.target.checked })}
                        />{' '}
                        Background
                    </label>
                    {c.lane === 'Captions' && (
                        <button
                            onClick={() =>
                                ctl.change({
                                    ...p,
                                    items: p.items.map((i) =>
                                        i.lane !== 'Captions'
                                            ? i
                                            : {
                                                  ...i,
                                                  font: c.font,
                                                  box: c.box,
                                                  color: c.color,
                                                  x: c.x,
                                                  y: c.y,
                                                  scale: c.scale,
                                              },
                                    ),
                                })
                            }
                        >
                            Style all captions
                        </button>
                    )}
                </section>
            )}
            {m && alternatives.length > 0 && (
                <label>
                    Replace clip
                    <select
                        aria-label="Replace clip"
                        value=""
                        onChange={(e) => replaceAsset(e.target.value)}
                    >
                        <option value="" disabled>
                            Keep timing and layout
                        </option>
                        {alternatives.map((a) => (
                            <option key={a.id} value={a.id}>
                                {a.file.name}
                            </option>
                        ))}
                    </select>
                </label>
            )}
            <section>
                <h4>Timing</h4>
                <div className={s.pair}>
                    <NumberField
                        label="Start (s)"
                        min={0}
                        max={limit - c.length}
                        value={c.start}
                        on={(n) => time('move', n - c.start)}
                    />
                    <NumberField
                        label="Length (s)"
                        min={1 / fps}
                        max={limit}
                        value={c.length}
                        on={(n) => time('right', n - c.length)}
                    />
                </div>
                <div className={s.pair}>
                    <label>
                        Track
                        <select value={c.lane} onChange={(e) => layer(e.target.value as Lane)}>
                            {choices.map((l) => (
                                <option key={l} disabled={p.locked.includes(l)}>
                                    {l}
                                </option>
                            ))}
                        </select>
                    </label>
                    {timed && (
                        <label>
                            Speed
                            <select value={c.rate} onChange={(e) => tempo(+e.target.value)}>
                                {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map((v) => (
                                    <option key={v} value={v}>
                                        {v}×
                                    </option>
                                ))}
                            </select>
                        </label>
                    )}
                </div>
                {timed && (
                    <NumberField
                        label="Source in (s)"
                        value={c.offset}
                        min={0}
                        max={Math.max(0, m.duration - c.length * c.rate)}
                        on={(offset) => patch({ offset })}
                    />
                )}
            </section>
            {!sound && (
                <section>
                    <h4>
                        Layout
                        <button
                            title="Reset layout"
                            aria-label="Reset layout"
                            onClick={() =>
                                patch({ x: 50, y: 50, scale: 100, rotation: 0, endPose: undefined })
                            }
                        >
                            <RotateCcw />
                        </button>
                    </h4>
                    {m && (
                        <div className={s.pair}>
                            {(['fit', 'fill'] as const).map((k) => (
                                <button
                                    key={k}
                                    onClick={() => patch({ fit: k })}
                                    aria-pressed={c.fit === k}
                                >
                                    {k === 'fill' ? 'Fill frame' : 'Fit inside'}
                                </button>
                            ))}
                        </div>
                    )}
                    <div className={s.pair}>
                        <NumberField
                            label="X %"
                            min={-50}
                            max={150}
                            value={c.x}
                            on={(x) => patch({ x })}
                        />
                        <NumberField
                            label="Y %"
                            min={-50}
                            max={150}
                            value={c.y}
                            on={(y) => patch({ y })}
                        />
                    </div>
                    <Slider
                        label="Scale"
                        min={5}
                        max={400}
                        value={c.scale}
                        on={(scale) => patch({ scale })}
                    />
                    <Slider
                        label="Rotate"
                        min={-180}
                        max={180}
                        value={c.rotation}
                        on={(rotation) => patch({ rotation })}
                    />
                    <Slider
                        label="Opacity"
                        min={0}
                        max={100}
                        value={c.opacity * 100}
                        on={(v) => patch({ opacity: v / 100 })}
                    />
                </section>
            )}
            {m?.audio && (
                <section>
                    <h4>Sound</h4>
                    <Slider
                        label="Volume"
                        min={0}
                        max={100}
                        value={c.volume * 100}
                        on={(v) => patch({ volume: v / 100 })}
                    />
                    <div className={s.pair}>
                        <NumberField
                            label="Fade in (s)"
                            min={0}
                            max={c.length}
                            value={c.fadeIn}
                            on={(fadeIn) => patch({ fadeIn })}
                        />
                        <NumberField
                            label="Fade out (s)"
                            min={0}
                            max={c.length}
                            value={c.fadeOut}
                            on={(fadeOut) => patch({ fadeOut })}
                        />
                    </div>
                    {m.kind === 'video' && !sound && (
                        <button
                            disabled={p.locked.includes('Voice') || !c.volume}
                            onClick={() => {
                                const copy = { ...c, id: crypto.randomUUID(), lane: 'Voice' as const };
                                ctl.change(
                                    {
                                        ...p,
                                        items: [
                                            ...p.items.map((i) => (i === c ? { ...c, volume: 0 } : i)),
                                            copy,
                                        ],
                                    },
                                    copy.id,
                                );
                            }}
                        >
                            Detach audio
                        </button>
                    )}
                    {c.rate !== 1 && <small>Speed changes pitch.</small>}
                </section>
            )}
            {!sound && (
                <section>
                    <h4>Motion</h4>
                    <div className={s.pair}>
                        <label>
                            Entrance
                            <select
                                value={c.enter}
                                onChange={(e) => patch({ enter: e.target.value as Item['enter'] })}
                            >
                                <option value="none">Cut</option>
                                <option value="dissolve">Fade</option>
                                <option value="slide">Slide</option>
                                <option value="rise">Rise</option>
                                <option value="zoom">Zoom</option>
                            </select>
                        </label>
                        <NumberField
                            label="Fade out (s)"
                            min={0}
                            max={c.length}
                            value={c.exit}
                            on={(exit) => patch({ exit })}
                        />
                    </div>
                    <button
                        onClick={() => {
                            patch({
                                endPose: c.endPose
                                    ? undefined
                                    : { ...pose(c, 0), scale: Math.min(400, c.scale * 1.15) },
                            });
                            seek(c.start + c.length - 1 / fps);
                        }}
                        aria-pressed={!!c.endPose}
                    >
                        <Diamond />
                        {c.endPose ? 'Remove end keyframe' : 'Add end keyframe'}
                    </button>
                    {c.endPose && (
                        <>
                            <small>Animate from Layout to these values.</small>
                            <div className={s.pair}>
                                <NumberField
                                    label="End X %"
                                    min={-50}
                                    max={150}
                                    value={c.endPose.x}
                                    on={(x) => modifyEnd({ x })}
                                />
                                <NumberField
                                    label="End Y %"
                                    min={-50}
                                    max={150}
                                    value={c.endPose.y}
                                    on={(y) => modifyEnd({ y })}
                                />
                            </div>
                            <Slider
                                label="End scale"
                                min={5}
                                max={400}
                                value={c.endPose.scale}
                                on={(scale) => modifyEnd({ scale })}
                            />
                            <Slider
                                label="End angle"
                                min={-180}
                                max={180}
                                value={c.endPose.rotation}
                                on={(rotation) => modifyEnd({ rotation })}
                            />
                        </>
                    )}
                </section>
            )}
            {!sound && m && (
                <section>
                    <h4>Colour</h4>
                    <Slider
                        label="Light"
                        min={20}
                        max={180}
                        value={c.brightness}
                        on={(brightness) => patch({ brightness })}
                    />
                    <Slider
                        label="Saturation"
                        min={0}
                        max={200}
                        value={c.saturation}
                        on={(saturation) => patch({ saturation })}
                    />
                </section>
            )}
        </fieldset>
    );
}
