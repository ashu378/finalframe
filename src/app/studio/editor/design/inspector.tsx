import { useState } from 'react';
import {
    AlignCenter,
    AlignLeft,
    AlignRight,
    Bold,
    Check,
    FlipHorizontal2,
    FlipVertical2,
    Italic,
    RotateCcw,
    Scaling,
    SquareDashed,
} from 'lucide-react';
import {
    center,
    clamp,
    extend,
    fit,
    fonts,
    originalColor,
    originalCrop,
    sizes,
    templates,
    type Layer,
    type Artwork,
    type Tool,
    type Box,
} from './document';
import s from './design.module.css';
function Field({
    name,
    label,
    value,
    min = -16384,
    max = 16384,
    set,
}: {
    name: string;
    label?: string;
    value: number;
    min?: number;
    max?: number;
    set: (v: number) => void;
}) {
    const [draft, edit] = useState<string>();
    return (
        <label className={s.field}>
            <span>{label || name}</span>
            <input
                aria-label={name}
                type="number"
                value={draft ?? Math.round(value)}
                min={min}
                max={max}
                onChange={(e) => edit(e.target.value)}
                onFocus={(e) => e.target.select()}
                onBlur={() => {
                    if (draft && Number.isFinite(+draft)) set(clamp(Math.round(+draft), min, max));
                    edit(undefined);
                }}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                    if (e.key === 'Escape') {
                        e.preventDefault();
                        edit(undefined);
                    }
                }}
            />
        </label>
    );
}
export function Slider({
    name,
    value,
    min = 0,
    max = 100,
    unit = '',
    set,
}: {
    name: string;
    value: number;
    min?: number;
    max?: number;
    unit?: string;
    set: (v: number) => void;
}) {
    return (
        <label className={s.slider}>
            <span>
                {name}
                <output>
                    {Math.round(value)}
                    {unit}
                </output>
            </span>
            <input
                aria-label={name}
                type="range"
                value={value}
                min={min}
                max={max}
                onChange={(e) => set(+e.target.value)}
            />
        </label>
    );
}
const swatches = ['#ffffff', '#18191d', '#c7f43c', '#ffc761', '#ff6448', '#c69aff', '#85b9ff'];
function Color({ name, value, set }: { name: string; value: string; set: (v: string) => void }) {
    return (
        <div className={s.color}>
            <label className={s.row}>
                {name}
                <input
                    type="color"
                    aria-label={name}
                    value={value}
                    onChange={(e) => set(e.target.value)}
                />
                <output>{value.toUpperCase()}</output>
            </label>
            <div className={s.row}>
                {swatches.map((c) => (
                    <button
                        key={c}
                        aria-label={'Use ' + c}
                        title={c}
                        style={{ background: c }}
                        onClick={() => set(c)}
                    >
                        {value === c && <Check />}
                    </button>
                ))}
            </div>
        </div>
    );
}
type CanvasProps = {
    doc: Artwork;
    change: (next: Artwork, key?: string) => void;
    start: (index: number) => void;
};
export function CanvasSettings({ doc, change, start }: CanvasProps) {
    const [scale, toggle] = useState(true);
    const setSize = (box: Box) => change(extend(doc, box, scale));
    return (
        <>
            <section>
                <h3>Canvas size</h3>
                <select
                    aria-label="Canvas preset"
                    value={sizes.findIndex(([, w, h]) => w === doc.w && h === doc.h)}
                    onChange={(e) => {
                        const [, w, h] = sizes[+e.target.value];
                        setSize({ w, h });
                    }}
                >
                    <option value={-1} disabled>
                        Custom dimensions
                    </option>
                    {sizes.map(([name, w, h], i) => (
                        <option key={name} value={i}>
                            {name} · {w} × {h}
                        </option>
                    ))}
                </select>
                <div className={s.row}>
                    <Field
                        name="Canvas width"
                        label="W"
                        value={doc.w}
                        min={1}
                        max={4096}
                        set={(w) => setSize({ w, h: doc.h })}
                    />
                    <Field
                        name="Canvas height"
                        label="H"
                        value={doc.h}
                        min={1}
                        max={4096}
                        set={(h) => setSize({ w: doc.w, h })}
                    />
                </div>
                <label className={s.row}>
                    <input type="checkbox" checked={scale} onChange={(e) => toggle(e.target.checked)} />{' '}
                    Scale layers to fit
                </label>
                <button
                    className={s.secondary}
                    disabled={doc.w === 4096 && doc.h === 4096}
                    onClick={() =>
                        change(
                            extend(doc, {
                                w: Math.min(4096, Math.ceil(doc.w * 1.2)),
                                h: Math.min(4096, Math.ceil(doc.h * 1.2)),
                            }),
                        )
                    }
                >
                    <Scaling /> Extend canvas 20%
                </button>
            </section>
            <section>
                <h3>Background</h3>
                <Color
                    name="Fill"
                    value={doc.background}
                    set={(background) =>
                        change({ ...doc, background, transparent: false }, 'background')
                    }
                />
                <label className={s.row}>
                    <input
                        type="checkbox"
                        checked={doc.transparent}
                        onChange={(e) => change({ ...doc, transparent: e.target.checked })}
                    />{' '}
                    Transparent PNG
                </label>
            </section>
            <section>
                <h3>Starter layouts</h3>
                <div className={s.templates}>
                    {templates.map((name, i) => (
                        <button key={name} data-layout={i} onClick={() => start(i)}>
                            {name}
                        </button>
                    ))}
                    <button onClick={() => start(-1)}>
                        <SquareDashed />
                        Blank
                    </button>
                </div>
                <p>Replace this canvas with an editable layout. Undo to return to the current design.</p>
            </section>
        </>
    );
}
type LayerProps = {
    doc: Artwork;
    layer: Layer;
    tool: Tool;
    brush: number;
    setBrush: (n: number) => void;
    patch: (update: Partial<Layer>, key?: string) => void;
};
export function LayerSettings({ doc, layer: l, tool, brush, setBrush, patch }: LayerProps) {
    const text = l.kind === 'text';
    const masking = tool === 'Erase' || tool === 'Restore';
    if (l.locked || l.hidden)
        return (
            <section>
                <h3>{l.name}</h3>
                <p>{l.locked ? 'Unlock this layer to edit it.' : 'Show this layer to edit it.'}</p>
                <button
                    className={s.secondary}
                    onClick={() => patch(l.locked ? { locked: false } : { hidden: false })}
                >
                    {l.locked ? 'Unlock layer' : 'Show layer'}
                </button>
            </section>
        );
    return (
        <>
            {text && (
                <section>
                    <h3>Text</h3>
                    <textarea
                        aria-label="Text content"
                        rows={3}
                        maxLength={2000}
                        value={l.text}
                        onChange={(e) =>
                            patch(
                                {
                                    text: e.target.value,
                                    name: e.target.value.trim().slice(0, 35) || 'Text',
                                },
                                'text',
                            )
                        }
                    />
                    <select
                        aria-label="Typeface"
                        value={l.font}
                        onChange={(e) => patch({ font: e.target.value })}
                    >
                        {fonts.map((f) => (
                            <option key={f}>{f}</option>
                        ))}
                    </select>
                    <div className={s.row}>
                        <button
                            title="Bold"
                            aria-label="Bold"
                            aria-pressed={l.bold}
                            onClick={() => patch({ bold: !l.bold })}
                        >
                            <Bold />
                        </button>
                        <button
                            title="Italic"
                            aria-label="Italic"
                            aria-pressed={l.italic}
                            onClick={() => patch({ italic: !l.italic })}
                        >
                            <Italic />
                        </button>
                        <span className={s.spacer} />
                        {(['left', 'center', 'right'] as const).map((align, i) => {
                            const Icon = [AlignLeft, AlignCenter, AlignRight][i];
                            return (
                                <button
                                    title={'Align ' + align}
                                    key={align}
                                    aria-label={'Align ' + align}
                                    aria-pressed={l.align === align}
                                    onClick={() => patch({ align })}
                                >
                                    <Icon />
                                </button>
                            );
                        })}
                    </div>
                    <div className={s.row}>
                        <Field
                            name="Tracking"
                            min={-10}
                            max={50}
                            value={l.spacing}
                            set={(spacing) => patch({ spacing })}
                        />
                        <Field
                            name="Line %"
                            min={50}
                            max={250}
                            value={l.leading * 100}
                            set={(v) => patch({ leading: v / 100 })}
                        />
                    </div>
                    <Color
                        name="Text color"
                        value={l.color}
                        set={(color) => patch({ color }, 'color')}
                    />
                    <p>
                        Type fits its frame. Drag a corner to scale it or press Enter in the text box for
                        a new line.
                    </p>
                </section>
            )}
            {l.kind === 'shape' && (
                <section>
                    <h3>{l.shape}</h3>
                    <Color
                        name={l.outline ? 'Stroke' : 'Fill'}
                        value={l.color}
                        set={(color) => patch({ color }, 'color')}
                    />
                    <Slider
                        name="Outline"
                        max={Math.max(10, Math.ceil(Math.min(l.w, l.h) / 3))}
                        value={l.outline}
                        unit=" px"
                        set={(outline) => patch({ outline }, 'outline')}
                    />
                    {l.shape === 'Rectangle' && (
                        <Slider
                            name="Corners"
                            max={Math.ceil(Math.min(l.w, l.h) / 2)}
                            value={l.radius}
                            unit=" px"
                            set={(radius) => patch({ radius }, 'radius')}
                        />
                    )}
                </section>
            )}
            {l.kind === 'photo' &&
                (masking ? (
                    <section>
                        <h3>{tool} mask</h3>
                        <Slider
                            name="Brush size"
                            min={1}
                            max={Math.max(200, Math.ceil(doc.w / 3))}
                            unit=" px"
                            value={brush}
                            set={setBrush}
                        />
                        <button
                            className={s.secondary}
                            disabled={!l.mask.length}
                            onClick={() => patch({ mask: [] })}
                        >
                            <RotateCcw /> Clear mask
                        </button>
                        <p>Paint on the selected photo. Restore brings the original pixels back.</p>
                    </section>
                ) : (
                    <section>
                        <h3>
                            Photo{' '}
                            <button
                                title="Reset crop"
                                aria-label="Reset crop"
                                onClick={() => patch(originalCrop)}
                            >
                                <RotateCcw />
                            </button>
                        </h3>
                        <div className={s.row}>
                            {[false, true].map((fill) => (
                                <button
                                    key={String(fill)}
                                    className={s.secondary}
                                    onClick={() =>
                                        patch({
                                            ...fit(doc, { w: l.image.width, h: l.image.height }, fill),
                                            angle: 0,
                                        })
                                    }
                                >
                                    {fill ? 'Fill canvas' : 'Fit photo'}
                                </button>
                            ))}
                        </div>
                        <Slider
                            name="Crop zoom"
                            min={100}
                            max={600}
                            value={l.zoom * 100}
                            unit="%"
                            set={(v) => patch({ zoom: v / 100 }, 'zoom')}
                        />
                        <p>
                            {tool === 'Crop'
                                ? 'Drag the photo to reframe. Drag an edge to adjust the crop.'
                                : 'Select Crop to move the photo inside its frame.'}
                        </p>
                    </section>
                ))}
            {l.kind === 'photo' && !masking && (
                <section>
                    <h3>
                        Adjust{' '}
                        <button
                            title="Reset color"
                            aria-label="Reset color"
                            onClick={() => patch(originalColor)}
                        >
                            <RotateCcw />
                        </button>
                    </h3>
                    {(['brightness', 'contrast', 'saturation', 'warmth'] as const).map((key) => (
                        <Slider
                            name={key[0].toUpperCase() + key.slice(1)}
                            key={key}
                            min={-100}
                            value={l[key]}
                            set={(v) => patch({ [key]: v }, key)}
                        />
                    ))}
                </section>
            )}
            <section>
                <h3>Transform</h3>
                <div className={s.row}>
                    <Field name="Center X" label="X" value={l.x} set={(x) => patch({ x })} />
                    <Field name="Center Y" label="Y" value={l.y} set={(y) => patch({ y })} />
                </div>
                <div className={s.row}>
                    <Field name="Layer width" label="W" min={1} value={l.w} set={(w) => patch({ w })} />
                    <Field name="Layer height" label="H" min={1} value={l.h} set={(h) => patch({ h })} />
                </div>
                <div className={s.row}>
                    <Field
                        name="Rotation"
                        label="°"
                        value={l.angle}
                        min={-360}
                        max={360}
                        set={(angle) => patch({ angle })}
                    />
                    <button
                        title="Flip horizontally"
                        aria-label="Flip horizontally"
                        aria-pressed={l.flipX}
                        onClick={() => patch({ flipX: !l.flipX })}
                    >
                        <FlipHorizontal2 />
                    </button>
                    <button
                        title="Flip vertically"
                        aria-label="Flip vertically"
                        aria-pressed={l.flipY}
                        onClick={() => patch({ flipY: !l.flipY })}
                    >
                        <FlipVertical2 />
                    </button>
                    <button className={s.secondary} onClick={() => patch(center(doc))}>
                        Center
                    </button>
                </div>
                <Slider
                    name="Opacity"
                    unit="%"
                    value={l.opacity}
                    set={(opacity) => patch({ opacity }, 'opacity')}
                />
            </section>
        </>
    );
}
