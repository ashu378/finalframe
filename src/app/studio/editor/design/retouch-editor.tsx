import { compatiblePhoto, PHOTO_ACCEPT } from '@/lib/photo-input';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
    ArrowLeft,
    ArrowRight,
    ArrowUp,
    Camera,
    Contrast,
    Expand,
    ImagePlus,
    Mountain,
    Palette,
    Redo2,
    Sun,
    Trash2,
    Undo2,
    WandSparkles,
    X,
    type LucideIcon,
} from 'lucide-react';
import { clamp, originalCrop, type Artwork, type Box } from './document';
import { Slider } from './inspector';
import { decode, loadFonts, paint, surface } from './render';
import {
    blankSelection,
    editModes,
    editSelection,
    expansion,
    noMargins,
    regions,
    sizeLimit,
    viewport,
    type Change,
    type Margins,
    type Mode,
    type SelectionState,
} from './retouch-selection';
import {
    initialDirection,
    prepareRetouch,
    type Direction,
    type RetouchOptions,
    type RetouchPlan,
} from './retouch';
import { RetouchStage } from './retouch-stage';
import s from './design.module.css';
import css from './retouch.module.css';

type Details = { icon: LucideIcon; help: string; example: string };
const info: Record<Mode, Details> = {
    Inpaint: {
        icon: WandSparkles,
        help: 'Mark where the new detail should go. Describe it or insert a reference photo.',
        example: 'A brass lamp with a green glass shade',
    },
    'Remove object': {
        icon: Trash2,
        help: 'Cover the entire object, including its shadow. Only the pink area will be replaced.',
        example: 'Continue the cobblestones behind the bicycle',
    },
    'Expand canvas': {
        icon: Expand,
        help: 'Choose the margins, then drag the artwork to position it. The original stays intact.',
        example: 'Continue the coastline into the distance',
    },
    'Replace background': {
        icon: Mountain,
        help: 'Brush over the subject to keep it. The pink area around it will change.',
        example: 'An empty subway platform at midnight',
    },
    'Change angle': {
        icon: Camera,
        help: 'Plan a new view of the whole scene. Negative orbit turns left. Negative elevation lowers the camera.',
        example: 'Maintain eye contact with the camera',
    },
    Relight: {
        icon: Sun,
        help: 'Choose the position of the main light and how it should fall across the scene.',
        example: 'Add soft shadows and a subtle catchlight',
    },
    Restyle: {
        icon: Palette,
        help: 'Change the visual treatment of the full frame while keeping the composition.',
        example: 'Fine paper grain with soft pastel tones',
    },
};
const errorText = (e: unknown) =>
    e instanceof Error ? e.message : 'Could not prepare the edit. Try a smaller design.';

function Expansion({ box, value, set }: { box: Box; value: Margins; set: (v: Margins) => void }) {
    const options = [
        ['All sides', undefined],
        ['1:1', 1],
        ['16:9', 16 / 9],
        ['9:16', 9 / 16],
    ] as const;
    const size = viewport(box, value);
    return (
        <>
            <div className={css.presets}>
                {options.map(([label, ratio]) => {
                    const next = expansion(box, ratio),
                        view = viewport(box, next);
                    return (
                        <button
                            className={s.secondary}
                            key={label}
                            disabled={sizeLimit(view) || (view.w === box.w && view.h === box.h)}
                            onClick={() => set(next)}
                        >
                            {label}
                        </button>
                    );
                })}
            </div>
            {(['left', 'right', 'top', 'bottom'] as const).map((edge) => {
                const horizontal = edge === 'left' || edge === 'right';
                const bound = horizontal
                    ? Math.min(6144 - size.w, Math.floor(24_000_000 / size.h) - size.w)
                    : Math.min(6144 - size.h, Math.floor(24_000_000 / size.w) - size.h);
                const limit = Math.max(
                    value[edge],
                    Math.min(horizontal ? box.w * 2 : box.h * 2, bound + value[edge]),
                );
                return (
                    <Slider
                        key={edge}
                        name={edge[0].toUpperCase() + edge.slice(1)}
                        value={value[edge]}
                        unit=" px"
                        max={limit}
                        set={(n) => set({ ...value, [edge]: n })}
                    />
                );
            })}
            <div className={s.row}>
                <span>
                    {size.w} × {size.h} px
                </span>
                <span className={s.spacer} />
                <button onClick={() => set(noMargins)}>Reset edges</button>
            </div>
        </>
    );
}

function DirectionControls({
    mode,
    value,
    set,
}: {
    mode: Mode;
    value: Direction;
    set: (v: Direction) => void;
}) {
    if (mode === 'Change angle') {
        const presets = [
            ['Profile', 90, 0],
            ['Reverse', 180, 0],
            ['Overhead', 0, 90],
            ['Low angle', 0, -35],
        ] as const;
        return (
            <>
                <div className={css.presets}>
                    {presets.map(([name, angle, elevation]) => (
                        <button
                            key={name}
                            className={s.secondary}
                            aria-pressed={angle === value.angle && elevation === value.elevation}
                            onClick={() => set({ ...value, angle, elevation })}
                        >
                            {name}
                        </button>
                    ))}
                </div>
                <Slider
                    name="Orbit"
                    min={-180}
                    max={180}
                    unit="°"
                    value={value.angle}
                    set={(angle) => set({ ...value, angle })}
                />
                <Slider
                    name="Elevation"
                    min={-90}
                    max={90}
                    unit="°"
                    value={value.elevation}
                    set={(elevation) => set({ ...value, elevation })}
                />
                <Slider
                    name="Focal length"
                    min={14}
                    max={180}
                    unit=" mm"
                    value={value.lens}
                    set={(lens) => set({ ...value, lens })}
                />
            </>
        );
    }
    if (mode === 'Relight') {
        const lights = [
            'upper left',
            'above',
            'upper right',
            'left',
            'front',
            'right',
            'lower left',
            'below',
            'lower right',
        ];
        return (
            <>
                <div className={s.row}>Light from {value.light}</div>
                <div className={css.light}>
                    {lights.map((light, i) => (
                        <button
                            key={light}
                            title={'Light from ' + light}
                            aria-label={'Light from ' + light}
                            aria-pressed={value.light === light}
                            onClick={() => set({ ...value, light })}
                        >
                            {i === 4 ? (
                                <Sun />
                            ) : (
                                <ArrowUp
                                    style={{
                                        transform:
                                            'rotate(' +
                                            [-45, 0, 45, -90, 0, 90, -135, 180, 135][i] +
                                            'deg)',
                                    }}
                                />
                            )}
                        </button>
                    ))}
                </div>
                <Slider
                    name="Intensity"
                    min={1}
                    value={value.intensity}
                    unit="%"
                    set={(intensity) => set({ ...value, intensity })}
                />
                <Slider
                    name="Temperature"
                    min={1500}
                    max={10000}
                    unit=" K"
                    value={value.warmth}
                    set={(warmth) => set({ ...value, warmth })}
                />
                <div className={css.temperature} />
            </>
        );
    }
    return (
        <label className={css.label}>
            Visual style
            <select
                aria-label="Visual style"
                value={value.style}
                onChange={(e) => set({ ...value, style: e.target.value })}
            >
                {[
                    'Analog film',
                    'Editorial photography',
                    'Black and white print',
                    'Watercolor',
                    'Colored pencil',
                    'Ink drawing',
                    'Clay sculpture',
                    'Oil painting',
                    'Screen print',
                    'Paper collage',
                    '3D animation',
                ].map((style) => (
                    <option key={style}>{style}</option>
                ))}
            </select>
        </label>
    );
}

type Props = {
    doc: Artwork;
    name: string;
    onClose: () => void;
    onRetouch: (plan: RetouchPlan) => Promise<void>;
};
export function RetouchEditor({ doc, name, onClose, onRetouch }: Props) {
    const dialog = useRef<HTMLDialogElement>(null),
        picker = useRef<HTMLInputElement>(null),
        inspector = useRef<HTMLDivElement>(null);
    const [mode, choose] = useState<Mode>('Inpaint');
    const [descriptions, write] = useState<Partial<Record<Mode, string>>>({});
    const [selections, update] = useState<Partial<Record<Mode, SelectionState>>>({});
    const [margins, expand] = useState(() => expansion(doc));
    const [direction, adjust] = useState(initialDirection);
    const maxBrush = Math.max(2, Math.round(Math.min(doc.w, doc.h) * 0.8));
    const [wand, showTolerance] = useState(false),
        [tolerance, match] = useState(14);
    const [diameter, resize] = useState(Math.max(1, Math.round(maxBrush / 10)));
    const [source, ready] = useState<HTMLCanvasElement>();
    const [placement, position] = useState(originalCrop);
    const [insert, setInsert] = useState<{ image: ImageBitmap; name: string }>();
    const [error, fail] = useState(''),
        [busy, work] = useState('');
    const state = selections[mode] ?? blankSelection(mode === 'Replace background');
    const selection = state.current;
    const description = descriptions[mode] ?? '';
    const ingredient = mode === 'Inpaint' ? insert?.image : undefined;
    const options: RetouchOptions = {
        mode,
        selection,
        description,
        direction,
        margins,
        ingredient,
        placement,
    };
    const masked = regions(mode),
        expanding = mode === 'Expand canvas';
    const required = (mode === 'Inpaint' && !ingredient) || mode === 'Replace background';
    const view = viewport(doc, margins);
    const disabled =
        !!busy ||
        !source ||
        (masked && !selection.marks.length) ||
        (required && !description.trim()) ||
        (expanding && (sizeLimit(view) || (view.w === doc.w && view.h === doc.h)));
    useEffect(() => {
        const el = dialog.current!;
        el.showModal();
        el.focus({ preventScroll: true });
        let active = true;
        void loadFonts()
            .then(() => {
                if (!active) return;
                const c = surface(doc.w, doc.h);
                paint(c, doc);
                ready(c.canvas);
            })
            .catch((e) => fail(errorText(e)));
        return () => {
            active = false;
            el.close();
        };
    }, [doc]);
    useEffect(
        () => () => {
            insert?.image.close();
        },
        [insert],
    );
    function select(next: Mode) {
        if (next === mode) return;
        choose(next);
        showTolerance(false);
        fail('');
        inspector.current?.scrollTo(0, 0);
    }
    function edit(change: Change) {
        update((prev) => ({
            ...prev,
            [mode]: editSelection(prev[mode] ?? blankSelection(mode === 'Replace background'), change),
        }));
        fail('');
    }
    function keys(e: KeyboardEvent) {
        e.stopPropagation();
        if (
            busy ||
            !masked ||
            (e.target instanceof HTMLElement && e.target.closest('textarea,input,select'))
        )
            return;
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z')
            edit({ type: e.shiftKey ? 'redo' : 'undo' });
        else if (e.key === '[' || e.key === ']')
            resize(clamp(Math.round(diameter * (e.key === '[' ? 0.8 : 1.25)), 1, maxBrush));
        else return;
        e.preventDefault();
    }
    async function upload(file: File) {
        work('Opening reference…');
        fail('');
        try {
            setInsert({ name: file.name, image: await decode(await compatiblePhoto(file)) });
            position(originalCrop);
        } catch (e) {
            fail(errorText(e));
        } finally {
            work('');
        }
    }
    async function submit() {
        if (disabled || !source) return;
        work('Preparing reference…');
        fail('');
        try {
            await onRetouch(await prepareRetouch(source, options, name));
        } catch (e) {
            fail(errorText(e));
        } finally {
            work('');
        }
    }
    return (
        <dialog
            className={s.studio + ' ' + css.retouch}
            ref={dialog}
            aria-label="AI edit"
            onKeyDown={keys}
            onCancel={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!busy) onClose();
            }}
            onPaste={(e) => e.stopPropagation()}
            onDrop={(e) => {
                e.stopPropagation();
                e.preventDefault();
            }}
        >
            <div className={s.shell} inert={!!busy}>
                <header className={s.header}>
                    <button aria-label="Back to design" title="Back to design" onClick={onClose}>
                        <ArrowLeft />
                    </button>
                    <strong>AI edit</strong>
                    <span className={css.title}>{name}</span>
                    <select
                        className={css.mobile}
                        aria-label="Edit mode"
                        value={mode}
                        onChange={(e) => select(e.target.value as Mode)}
                    >
                        {editModes.map((m) => (
                            <option key={m}>{m}</option>
                        ))}
                    </select>
                    <span className={s.spacer} />
                    <button className={s.primary} disabled={disabled} onClick={submit}>
                        Add to Scenes
                        <ArrowRight />
                    </button>
                </header>
                {error && (
                    <div className={s.error} role="alert">
                        {error}
                        <button aria-label="Dismiss error" onClick={() => fail('')}>
                            <X />
                        </button>
                    </div>
                )}
                <div className={s.workspace}>
                    <aside className={s.assets + ' ' + css.navigation}>
                        <h3>Area edits</h3>
                        {editModes.map((m) => {
                            const Icon = info[m].icon;
                            return (
                                <div key={m}>
                                    {m === 'Change angle' && <h3>Full frame</h3>}
                                    <button aria-pressed={mode === m} onClick={() => select(m)}>
                                        <Icon />
                                        {m}
                                    </button>
                                </div>
                            );
                        })}
                        <span className={s.spacer} />
                        <p>Review the reference and price in Scenes before generating.</p>
                    </aside>
                    {source ? (
                        <RetouchStage
                            key={mode}
                            source={source}
                            options={options}
                            diameter={diameter}
                            tolerance={tolerance}
                            showTolerance={showTolerance}
                            add={(mark) => edit({ type: 'add', mark })}
                            expand={expand}
                        />
                    ) : (
                        <div />
                    )}
                    <aside className={s.inspector}>
                        <div className={s.settings} ref={inspector}>
                            <section>
                                <h3>{mode}</h3>
                                <p>
                                    {mode === 'Replace background' && !selection.invert
                                        ? 'Mark the background you want to replace. Everything outside the selection stays intact.'
                                        : info[mode].help}
                                </p>
                                {masked && (
                                    <>
                                        <div className={s.row + ' ' + css.editTools}>
                                            <button
                                                title="Undo selection"
                                                aria-label="Undo selection"
                                                disabled={!state.undo.length}
                                                onClick={() => edit({ type: 'undo' })}
                                            >
                                                <Undo2 />
                                            </button>
                                            <button
                                                title="Redo selection"
                                                aria-label="Redo selection"
                                                disabled={!state.redo.length}
                                                onClick={() => edit({ type: 'redo' })}
                                            >
                                                <Redo2 />
                                            </button>
                                            <button
                                                title="Invert selection"
                                                aria-pressed={selection.invert}
                                                onClick={() => edit({ type: 'invert' })}
                                            >
                                                <Contrast />
                                                Invert
                                            </button>
                                            <button
                                                disabled={!selection.marks.length}
                                                onClick={() => edit({ type: 'clear' })}
                                            >
                                                Clear
                                            </button>
                                        </div>
                                        {wand ? (
                                            <>
                                                <Slider
                                                    name="Color tolerance"
                                                    value={tolerance}
                                                    unit="%"
                                                    set={match}
                                                />
                                                <p>
                                                    Click a color to select connected pixels. Hold Alt to
                                                    subtract. Tolerance applies to the next click.
                                                </p>
                                            </>
                                        ) : (
                                            <Slider
                                                name="Brush size"
                                                min={1}
                                                max={maxBrush}
                                                unit=" px"
                                                value={diameter}
                                                set={resize}
                                            />
                                        )}
                                        <div className={css.swatch}>
                                            <i />
                                            Pink pixels will change
                                        </div>
                                        {mode === 'Inpaint' && (
                                            <>
                                                <input
                                                    ref={picker}
                                                    type="file"
                                                    accept={PHOTO_ACCEPT + ',image/gif,image/avif,image/bmp'}
                                                    hidden
                                                    aria-label="Reference image"
                                                    onChange={(e) => {
                                                        const file = e.target.files?.[0];
                                                        if (file) void upload(file);
                                                        e.target.value = '';
                                                    }}
                                                />
                                                <div className={s.row}>
                                                    <button
                                                        className={s.secondary + ' ' + css.upload}
                                                        onClick={() => picker.current?.click()}
                                                    >
                                                        <ImagePlus />
                                                        <span>
                                                            {insert?.name || 'Insert reference photo'}
                                                        </span>
                                                    </button>
                                                    {insert && (
                                                        <button
                                                            aria-label="Remove reference"
                                                            onClick={() => setInsert(undefined)}
                                                        >
                                                            <X />
                                                        </button>
                                                    )}
                                                </div>
                                                {insert && (
                                                    <details className={css.placement}>
                                                        <summary>Position reference</summary>
                                                        <Slider
                                                            name="Reference zoom"
                                                            min={100}
                                                            max={500}
                                                            unit="%"
                                                            value={placement.zoom * 100}
                                                            set={(zoom) =>
                                                                position({
                                                                    ...placement,
                                                                    zoom: zoom / 100,
                                                                })
                                                            }
                                                        />
                                                        <Slider
                                                            name="Horizontal focus"
                                                            unit="%"
                                                            value={placement.focusX}
                                                            set={(focusX) =>
                                                                position({ ...placement, focusX })
                                                            }
                                                        />
                                                        <Slider
                                                            name="Vertical focus"
                                                            unit="%"
                                                            value={placement.focusY}
                                                            set={(focusY) =>
                                                                position({ ...placement, focusY })
                                                            }
                                                        />
                                                        <button
                                                            className={s.secondary}
                                                            onClick={() => position(originalCrop)}
                                                        >
                                                            Reset position
                                                        </button>
                                                    </details>
                                                )}
                                            </>
                                        )}
                                    </>
                                )}
                                {expanding && <Expansion box={doc} value={margins} set={expand} />}
                                {!masked && !expanding && (
                                    <DirectionControls mode={mode} value={direction} set={adjust} />
                                )}
                            </section>
                            <section>
                                <label className={css.label}>
                                    <span>Instructions{required ? '' : ' (optional)'}</span>
                                    <textarea
                                        aria-label="Retouch instructions"
                                        placeholder={info[mode].example}
                                        rows={4}
                                        maxLength={420}
                                        value={description}
                                        onChange={(e) =>
                                            write({ ...descriptions, [mode]: e.target.value })
                                        }
                                    />
                                </label>
                                <p>
                                    {masked || expanding
                                        ? 'Only the marked pixels are replaced when the result returns. The full visible design is included in the guide.'
                                        : 'The full design is used as the reference. All pixels may change.'}
                                </p>
                                <p className={css.mobile}>
                                    Review the reference and price in Scenes before generating.
                                </p>
                            </section>
                        </div>
                    </aside>
                </div>
            </div>
            {busy && (
                <div className={s.cover}>
                    <strong role="status">{busy}</strong>
                </div>
            )}
        </dialog>
    );
}
