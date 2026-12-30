import { useState } from 'react';
import {
    Diamond,
    RotateCcw,
    Trash2,
    Copy,
    Lock,
    Captions,
    Type,
    Film,
    ChevronLeft,
    ChevronRight,
    FlipHorizontal2,
    FlipVertical2,
    AlignCenterHorizontal,
    AlignCenterVertical,
} from 'lucide-react';
import {
    adjust,
    bound,
    frame,
    fps,
    limit,
    titleOf,
    type Lane,
    type Item,
    type Ease,
    type Mask,
    type MotionPose,
    type Transition,
    keyAt,
    localFrame,
    editPose,
    pose,
    tc,
} from '@/lib/timeline/model';
import { neighbours, overlap, setTransition, swapClips } from '@/lib/timeline/transitions';
import fx from './finishing.module.css';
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
        const original = c!;
        const keys = new Map(
            original.keyframes?.map((key) => {
                const at = Math.min(length, frame((key.at * original.rate) / rate));
                return [at, { ...key, at }] as const;
            }),
        );
        patch({ rate, length, keyframes: original.keyframes && [...keys.values()] });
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
    const modifyEnd = (v: Partial<MotionPose>) => patch({ endPose: { ...pose(c, 1), ...v } });
    const { before, after } = neighbours(p, c);
    const join = !sound ? overlap(p, c) : undefined;
    const changeJoin = (style?: Transition, length?: number) => {
        try {
            const next = setTransition(p, c, style, length);
            const item = next.items.find((i) => i.id === c.id)!;
            const middle = (overlap(next, item)?.length ?? 0) / 2;
            if (ctl.change(next, c.id)) seek(item.start + middle);
        } catch (e) {
            ctl.notice((e as Error).message);
        }
    };
    const swap = (first: Item, second: Item) => {
        try {
            const next = swapClips(p, first, second);
            if (ctl.change(next, c.id)) seek(next.items.find((i) => i.id === c.id)!.start);
        } catch (e) {
            ctl.notice((e as Error).message);
        }
    };
    const at = localFrame(c, ctl.t);
    const keys = c.keyframes ?? [];
    const key = keys.find((k) => k.at === at);
    const prev = keys.filter((k) => k.at < at).at(-1);
    const next = keys.find((k) => k.at > at && k.at < c.length);
    const layout = keys.length ? pose(c, at / c.length) : c;
    const edit = (changes: Partial<MotionPose>) => patch(editPose(c, ctl.t, changes));
    const setMask = (change: Partial<Mask>) => patch({ mask: { ...c.mask!, ...change } });
    const mask = c.mask;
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
                {(before || after) && (
                    <div className={s.pair}>
                        <button
                            disabled={!before}
                            onClick={() => swap(before, c)}
                            aria-label="Move clip earlier"
                        >
                            <ChevronLeft /> Earlier
                        </button>
                        <button
                            disabled={!after}
                            onClick={() => swap(c, after)}
                            aria-label="Move clip later"
                        >
                            Later <ChevronRight />
                        </button>
                    </div>
                )}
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
                                patch({
                                    x: 50,
                                    y: 50,
                                    scale: 100,
                                    rotation: 0,
                                    flipX: false,
                                    flipY: false,
                                    endPose: undefined,
                                    keyframes: undefined,
                                })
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
                    <div className={fx.row}>
                        <button
                            title="Center horizontally"
                            aria-label="Center horizontally"
                            onClick={() => edit({ x: 50 })}
                        >
                            <AlignCenterHorizontal />
                        </button>
                        <button
                            title="Center vertically"
                            aria-label="Center vertically"
                            onClick={() => edit({ y: 50 })}
                        >
                            <AlignCenterVertical />
                        </button>
                        <button
                            title="Flip horizontally"
                            aria-label="Flip horizontally"
                            aria-pressed={!!c.flipX}
                            onClick={() => patch({ flipX: !c.flipX })}
                        >
                            <FlipHorizontal2 />
                        </button>
                        <button
                            title="Flip vertically"
                            aria-label="Flip vertically"
                            aria-pressed={!!c.flipY}
                            onClick={() => patch({ flipY: !c.flipY })}
                        >
                            <FlipVertical2 />
                        </button>
                    </div>
                    <div className={s.pair}>
                        <NumberField
                            label="X %"
                            min={-50}
                            max={150}
                            value={layout.x}
                            on={(x) => edit({ x })}
                        />
                        <NumberField
                            label="Y %"
                            min={-50}
                            max={150}
                            value={layout.y}
                            on={(y) => edit({ y })}
                        />
                    </div>
                    <Slider
                        label="Scale"
                        min={5}
                        max={400}
                        value={layout.scale}
                        on={(scale) => edit({ scale })}
                    />
                    <Slider
                        label="Rotate"
                        min={-180}
                        max={180}
                        value={layout.rotation}
                        on={(rotation) => edit({ rotation })}
                    />
                    <Slider
                        label="Opacity"
                        min={0}
                        max={100}
                        value={layout.opacity * 100}
                        on={(v) => edit({ opacity: v / 100 })}
                    />
                </section>
            )}
            {!sound && (
                <section>
                    <h4>
                        Keyframes <small>{tc(at)}</small>
                    </h4>
                    <div className={fx.row}>
                        <button
                            title="Previous keyframe"
                            aria-label="Previous keyframe"
                            disabled={!prev}
                            onClick={() => prev && seek(c.start + prev.at)}
                        >
                            <ChevronLeft />
                        </button>
                        <button
                            className={fx.action}
                            title={tc(at) + ' in clip'}
                            aria-label={key ? 'Remove keyframe' : 'Add keyframe'}
                            aria-pressed={!!key}
                            onClick={() => {
                                const keyframes = key ? keys.filter((k) => k !== key) : keyAt(c, at);
                                patch({ keyframes: keyframes.length ? keyframes : undefined });
                                seek(c.start + at);
                            }}
                        >
                            <Diamond /> {key ? 'Remove' : 'Add keyframe'}
                        </button>
                        <button
                            title="Next keyframe"
                            aria-label="Next keyframe"
                            disabled={!next}
                            onClick={() => next && seek(c.start + next.at)}
                        >
                            <ChevronRight />
                        </button>
                    </div>
                    {!!keys.length && (
                        <>
                            <small>
                                Auto-key is on. Layout edits and drags add a key at the playhead.
                            </small>
                            {key && (
                                <div className={s.pair}>
                                    <NumberField
                                        label="Key time (s)"
                                        value={key.at}
                                        min={prev ? prev.at + 1 / fps : 0}
                                        max={(next?.at ?? c.length) - 1 / fps}
                                        on={(n) => {
                                            const time = frame(n);
                                            patch({
                                                keyframes: keys.map((k) =>
                                                    k === key ? { ...k, at: time } : k,
                                                ),
                                            });
                                            seek(c.start + time);
                                        }}
                                    />
                                    <label>
                                        Ease into key
                                        <select
                                            aria-label="Keyframe easing"
                                            value={key.ease ?? 'linear'}
                                            disabled={!key.at}
                                            onChange={(e) =>
                                                patch({
                                                    keyframes: keyAt(c, at, {
                                                        ease: e.target.value as Ease,
                                                        curve: undefined,
                                                    }),
                                                })
                                            }
                                        >
                                            <option value="linear">Linear</option>
                                            <option value="smooth">Smooth</option>
                                            <option value="hold">Hold</option>
                                        </select>
                                    </label>
                                </div>
                            )}
                            <button
                                onClick={() =>
                                    patch({
                                        ...pose(c, at / c.length),
                                        keyframes: undefined,
                                        endPose: undefined,
                                    })
                                }
                            >
                                Keep current pose only
                            </button>
                        </>
                    )}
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
                    <h4>Transition</h4>
                    <label>
                        From previous clip
                        <select
                            aria-label="Transition in"
                            value={c.transition ?? ''}
                            disabled={!join && !c.transition}
                            onChange={(e) =>
                                changeJoin(
                                    (e.target.value || undefined) as Transition | undefined,
                                    join?.length || 0.5,
                                )
                            }
                        >
                            <option value="">Cut</option>
                            <option value="crossfade">Crossfade</option>
                            <option value="wipe">Wipe right</option>
                            <option value="iris">Iris</option>
                            <option value="push">Push left</option>
                        </select>
                    </label>
                    {join && c.transition && (
                        <NumberField
                            label="Overlap (s)"
                            min={1 / fps}
                            max={join.max}
                            step={1 / fps}
                            value={join.length}
                            on={(n) => changeJoin(c.transition, n)}
                        />
                    )}
                    <small>
                        {join
                            ? 'Overlaps picture and sound. Later clips on this track move with it.'
                            : 'Place this clip against the end of another on this track.'}
                    </small>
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
                    {(!keys.length || c.endPose) && (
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
                    )}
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
            {!sound && (
                <section>
                    <h4>Mask & blend</h4>
                    <div className={s.pair}>
                        <label>
                            Mask
                            <select
                                aria-label="Mask shape"
                                value={mask?.shape ?? ''}
                                onChange={(e) =>
                                    patch({
                                        mask: e.target.value
                                            ? {
                                                  width: 78,
                                                  height: 78,
                                                  x: 50,
                                                  y: 50,
                                                  invert: false,
                                                  ...mask,
                                                  shape: e.target.value as Mask['shape'],
                                              }
                                            : undefined,
                                    })
                                }
                            >
                                <option value="">None</option>
                                <option value="ellipse">Ellipse</option>
                                <option value="rect">Rectangle</option>
                                <option value="diamond">Diamond</option>
                            </select>
                        </label>
                        <label>
                            Blend
                            <select
                                aria-label="Blend mode"
                                value={c.blend ?? 'source-over'}
                                onChange={(e) => patch({ blend: e.target.value as Item['blend'] })}
                            >
                                <option value="source-over">Normal</option>
                                <option value="screen">Screen</option>
                                <option value="multiply">Multiply</option>
                                <option value="overlay">Overlay</option>
                                <option value="lighten">Lighten</option>
                                <option value="difference">Difference</option>
                            </select>
                        </label>
                    </div>
                    {mask && (
                        <>
                            <Slider
                                label="Width %"
                                value={mask.width}
                                min={1}
                                max={150}
                                on={(width) => setMask({ width })}
                            />
                            <Slider
                                label="Height %"
                                value={mask.height}
                                min={1}
                                max={150}
                                on={(height) => setMask({ height })}
                            />
                            <Slider
                                label="Mask X"
                                value={mask.x}
                                min={0}
                                max={100}
                                on={(x) => setMask({ x })}
                            />
                            <Slider
                                label="Mask Y"
                                value={mask.y}
                                min={0}
                                max={100}
                                on={(y) => setMask({ y })}
                            />
                            <label className={s.check}>
                                <input
                                    type="checkbox"
                                    checked={mask.invert}
                                    onChange={(e) => setMask({ invert: e.target.checked })}
                                />
                                Invert mask
                            </label>
                        </>
                    )}
                </section>
            )}
            {!sound && (
                <section>
                    <h4>
                        Colour & effects
                        <button
                            title="Reset effects"
                            aria-label="Reset effects"
                            onClick={() =>
                                patch({
                                    brightness: 100,
                                    saturation: 100,
                                    hue: 0,
                                    contrast: 100,
                                    blur: 0,
                                })
                            }
                        >
                            <RotateCcw />
                        </button>
                    </h4>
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
                    <Slider
                        label="Contrast"
                        min={0}
                        max={200}
                        value={c.contrast ?? 100}
                        on={(contrast) => patch({ contrast })}
                    />
                    <Slider
                        label="Hue"
                        min={-180}
                        max={180}
                        value={c.hue ?? 0}
                        on={(hue) => patch({ hue })}
                    />
                    <Slider
                        label="Blur"
                        min={0}
                        max={36}
                        value={c.blur ?? 0}
                        on={(blur) => patch({ blur })}
                    />
                </section>
            )}
        </fieldset>
    );
}
