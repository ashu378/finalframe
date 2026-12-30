import { maxMeshes } from './glb';
import { useState } from 'react';
import {
    Box,
    Circle,
    Cylinder,
    Disc3,
    Donut,
    Milk,
    Package,
    Pipette,
    Eye,
    EyeOff,
    Copy,
    Trash2,
    Paintbrush,
    SunMedium,
    Camera,
    ImageUp,
    RotateCcw,
    X,
    type LucideIcon,
} from 'lucide-react';
import {
    cameraHome,
    clamp,
    colours,
    kinds,
    maxObjects,
    printable,
    sample,
    setups,
    type Kind,
    type Part,
    type Shot,
    type Transform,
} from './document';
import s from './model.module.css';

type Common = { doc: Shot; part: Part; patch: (changes: Partial<Part>, group?: string) => void };
const icons: Record<Kind, LucideIcon> = {
    Can: Cylinder,
    Bottle: Milk,
    Carton: Package,
    Tube: Pipette,
    Plinth: Disc3,
    Sphere: Circle,
    Ring: Donut,
    Cube: Box,
    Mesh: Box,
};
export function Tray({
    doc,
    part,
    add,
    choose,
    toggle,
    duplicate,
    remove,
    close,
    importMesh,
    rename,
}: Omit<Common, 'patch'> & {
    add: (type: Kind) => void;
    choose: (id: string) => void;
    toggle: (part: Part) => void;
    duplicate: () => void;
    remove: () => void;
    close: () => void;
    importMesh: () => void;
    rename: (name: string) => void;
}) {
    return (
        <>
            <section>
                <input
                    className={s.mobileName}
                    type="text"
                    aria-label="Scene name"
                    value={doc.name}
                    maxLength={64}
                    onChange={(e) => rename(e.target.value)}
                />
                <h3>
                    Add object{' '}
                    <button aria-label="Close objects" className={s.mobile} onClick={close}>
                        <X />
                    </button>
                </h3>
                <div className={s.catalog}>
                    {kinds.map((kind) => {
                        const Icon = icons[kind];
                        return (
                            <button
                                key={kind}
                                disabled={doc.parts.length >= maxObjects}
                                aria-label={'Add ' + kind}
                                onClick={() => add(kind)}
                            >
                                <Icon />
                                {kind}
                            </button>
                        );
                    })}
                </div>
                <button
                    className={s.secondary}
                    onClick={importMesh}
                    disabled={
                        doc.parts.length >= maxObjects ||
                        doc.parts.filter((p) => p.kind === 'Mesh').length >= maxMeshes
                    }
                >
                    <Box />
                    Import GLB
                </button>
                <p>Static triangle mesh, one finish. Embed all resources. Up to 6 MB.</p>
            </section>
            <section>
                <h3>
                    Scene{' '}
                    <small>
                        {doc.parts.length} / {maxObjects}
                    </small>
                </h3>
                <div className={s.stack}>
                    {doc.parts.map((p) => {
                        const Icon = icons[p.kind];
                        return (
                            <div className={s.layer} data-selected={part.id === p.id} key={p.id}>
                                <button
                                    aria-pressed={part.id === p.id}
                                    aria-label={'Select ' + p.name}
                                    onClick={() => choose(p.id)}
                                >
                                    <Icon />
                                    <span>{p.name || p.kind}</span>
                                    <i style={{ backgroundColor: p.color }} />
                                </button>
                                <button
                                    title={p.hidden ? 'Show' : 'Hide'}
                                    aria-label={(p.hidden ? 'Show ' : 'Hide ') + p.name}
                                    onClick={() => toggle(p)}
                                >
                                    {p.hidden ? <EyeOff /> : <Eye />}
                                </button>
                            </div>
                        );
                    })}
                </div>
                <div className={s.row}>
                    <button
                        disabled={
                            doc.parts.length >= maxObjects ||
                            (part.kind === 'Mesh' &&
                                doc.parts.filter((p) => p.kind === 'Mesh').length >= maxMeshes)
                        }
                        aria-label="Duplicate object"
                        onClick={duplicate}
                    >
                        <Copy />
                        Duplicate
                    </button>
                    <button
                        disabled={doc.parts.length === 1}
                        aria-label="Delete object"
                        onClick={remove}
                    >
                        <Trash2 />
                        Delete
                    </button>
                </div>
            </section>
            <p className={s.hint}>
                Save a .ff3d project to keep your objects, labels and motion editable.
            </p>
        </>
    );
}
type Control = {
    name: string;
    value: number;
    min: number;
    max: number;
    step?: number;
    on: (value: number) => void;
};
export function Range({ name, value, min, max, step = 1, on }: Control) {
    const [input, set] = useState<string>();
    const rounded = Math.round(value * 100) / 100;
    return (
        <div className={s.range}>
            <span>{name}</span>
            <input
                type="range"
                aria-label={name}
                value={value}
                min={min}
                max={max}
                step={step}
                onChange={(e) => on(e.target.valueAsNumber)}
            />
            <input
                type="number"
                aria-label={name + ' value'}
                value={input ?? rounded}
                min={min}
                max={max}
                step={step}
                onChange={(e) => set(e.target.value)}
                onBlur={() => {
                    if (input && Number.isFinite(Number(input))) on(clamp(Number(input), min, max));
                    set(undefined);
                }}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                }}
            />
        </div>
    );
}
function Colour({ name, value, on }: { name: string; value: string; on: (v: string) => void }) {
    return (
        <label className={s.colour}>
            {name}
            <span>{value.toUpperCase()}</span>
            <input aria-label={name} type="color" value={value} onChange={(e) => on(e.target.value)} />
        </label>
    );
}
export type Tab = 'Object' | 'Light' | 'Camera';
export function Inspector({
    doc,
    part,
    patch,
    update,
    move,
    at,
    tab,
    pick,
    upload,
}: Common & {
    update: (changes: Partial<Shot>, group?: string) => void;
    move: (changes: Partial<Transform>, group?: string) => void;
    at: number;
    tab: Tab;
    pick: (value: Tab) => void;
    upload: () => void;
}) {
    const pose = sample(part, at);
    const tabs: [Tab, LucideIcon][] = [
        ['Object', Paintbrush],
        ['Light', SunMedium],
        ['Camera', Camera],
    ];
    const axis = (key: keyof Transform, name: string, min: number, max: number, step = 0.01) => (
        <Range
            name={name}
            min={min}
            max={max}
            value={pose[key]}
            step={step}
            on={(v) => move({ [key]: v }, key)}
        />
    );
    return (
        <>
            <nav>
                {tabs.map(([name, Icon]) => (
                    <button key={name} aria-pressed={tab === name} onClick={() => pick(name)}>
                        <Icon />
                        {name}
                    </button>
                ))}
            </nav>
            {tab === 'Object' && (
                <>
                    <section>
                        <div className={s.row}>
                            <input
                                type="text"
                                aria-label="Object name"
                                value={part.name}
                                maxLength={48}
                                onChange={(e) => patch({ name: e.target.value }, 'objectName')}
                            />
                        </div>
                        <h3>Material</h3>
                        <Colour
                            name="Base colour"
                            value={part.color}
                            on={(color) => patch({ color }, 'colour')}
                        />
                        <div className={s.palette}>
                            {colours.map((color) => (
                                <button
                                    key={color}
                                    style={{ backgroundColor: color }}
                                    title={color}
                                    aria-label={'Use ' + color}
                                    aria-pressed={part.color === color}
                                    onClick={() => patch({ color })}
                                />
                            ))}
                        </div>
                        <div className={s.segment}>
                            {[
                                ['Matte', 0, 0.84],
                                ['Satin', 0.14, 0.32],
                                ['Metal', 0.9, 0.2],
                            ].map(([name, m, r]) => (
                                <button
                                    key={name}
                                    aria-pressed={part.metal === m && part.rough === r}
                                    onClick={() => patch({ metal: Number(m), rough: Number(r) })}
                                >
                                    {name}
                                </button>
                            ))}
                        </div>
                        <Range
                            name="Metalness"
                            min={0}
                            max={1}
                            step={0.01}
                            value={part.metal}
                            on={(metal) => patch({ metal }, 'metal')}
                        />
                        <Range
                            name="Roughness"
                            min={0}
                            max={1}
                            step={0.01}
                            value={part.rough}
                            on={(rough) => patch({ rough }, 'rough')}
                        />
                    </section>
                    {printable(part.kind) && (
                        <section>
                            <h3>Label</h3>
                            {part.artwork ? (
                                <div className={s.row}>
                                    <span
                                        className={s.thumb}
                                        style={{ backgroundImage: 'url(' + part.artwork + ')' }}
                                    />
                                    <button className={s.secondary} onClick={upload}>
                                        Replace art
                                    </button>
                                    <button
                                        title="Remove artwork"
                                        aria-label="Remove artwork"
                                        onClick={() => patch({ artwork: undefined })}
                                    >
                                        <Trash2 />
                                    </button>
                                </div>
                            ) : (
                                <>
                                    <input
                                        aria-label="Label text"
                                        placeholder="Leave blank for no label"
                                        type="text"
                                        maxLength={28}
                                        value={part.label}
                                        onChange={(e) => patch({ label: e.target.value }, 'label')}
                                    />
                                    <details className={s.copy}>
                                        <summary>Label details</summary>
                                        <input
                                            aria-label="Description"
                                            type="text"
                                            maxLength={60}
                                            value={part.description}
                                            onChange={(e) =>
                                                patch({ description: e.target.value }, 'description')
                                            }
                                        />
                                        <input
                                            aria-label="Fine print"
                                            type="text"
                                            maxLength={60}
                                            value={part.details}
                                            onChange={(e) =>
                                                patch({ details: e.target.value }, 'details')
                                            }
                                        />
                                        <label className={s.check}>
                                            <input
                                                type="checkbox"
                                                checked={part.motif}
                                                onChange={(e) => patch({ motif: e.target.checked })}
                                            />
                                            Sunburst &amp; edition mark
                                        </label>
                                    </details>
                                    <Colour
                                        name="Ink colour"
                                        value={part.ink}
                                        on={(ink) => patch({ ink }, 'ink')}
                                    />
                                    <button className={s.secondary} onClick={upload}>
                                        <ImageUp />
                                        Upload artwork
                                    </button>
                                </>
                            )}
                            <Range
                                name="Print size"
                                min={20}
                                max={150}
                                value={part.print}
                                on={(print) => patch({ print }, 'print')}
                            />
                        </section>
                    )}
                    <section>
                        <h3>Transform {part.keys.length > 0 && <small>Auto-key</small>}</h3>
                        {!!part.keys.length && <p>Transform edits add a key at the playhead.</p>}
                        {axis('x', 'X', -5, 5)}
                        {axis('y', 'Y', -3, 6)}
                        {axis('z', 'Z', -5, 5)}
                        {axis('size', 'Scale', 0.05, 4)}
                        {axis('yaw', 'Turn', -720, 720, 1)}
                        {axis('pitch', 'Pitch', -180, 180, 1)}
                        {axis('roll', 'Roll', -180, 180, 1)}
                    </section>
                </>
            )}
            {tab === 'Light' && (
                <>
                    <section>
                        <h3>Studio setup</h3>
                        {setups.map(({ name, ...settings }) => (
                            <button
                                key={name}
                                className={s.light}
                                aria-label={name}
                                onClick={() => update(settings)}
                            >
                                <i
                                    style={{
                                        background:
                                            'linear-gradient(120deg,' +
                                            settings.background +
                                            ',' +
                                            settings.rim +
                                            ')',
                                    }}
                                />
                                {name}
                            </button>
                        ))}
                    </section>
                    <section>
                        <h3>Lighting</h3>
                        <Colour
                            name="Background"
                            value={doc.background}
                            on={(background) => update({ background }, 'background')}
                        />
                        <Colour
                            name="Key light"
                            value={doc.light}
                            on={(light) => update({ light }, 'light')}
                        />
                        <Colour name="Rim light" value={doc.rim} on={(rim) => update({ rim }, 'rim')} />
                        <Range
                            name="Direction"
                            min={-180}
                            max={180}
                            value={doc.direction}
                            on={(direction) => update({ direction }, 'direction')}
                        />
                        <Range
                            name="Intensity"
                            min={0}
                            max={8}
                            step={0.05}
                            value={doc.power}
                            on={(power) => update({ power }, 'power')}
                        />
                        <label className={s.check}>
                            <input
                                type="checkbox"
                                checked={doc.shadows}
                                onChange={(e) => update({ shadows: e.target.checked })}
                            />
                            Cast shadows
                        </label>
                    </section>
                </>
            )}
            {tab === 'Camera' && (
                <section>
                    <h3>
                        Camera{' '}
                        <button
                            aria-label="Reset view"
                            title="Reset view"
                            onClick={() => update(cameraHome)}
                        >
                            <RotateCcw />
                        </button>
                    </h3>
                    <div className={s.segment}>
                        {[
                            ['Front', 0, 0],
                            ['Side', 90, 8],
                            ['High', 24, 52],
                        ].map(([name, orbit, elevation]) => (
                            <button
                                key={name}
                                onClick={() =>
                                    update({ orbit: Number(orbit), elevation: Number(elevation) })
                                }
                            >
                                {name}
                            </button>
                        ))}
                    </div>
                    <Range
                        name="Orbit"
                        min={-360}
                        max={360}
                        value={doc.orbit}
                        on={(orbit) => update({ orbit }, 'orbit')}
                    />
                    <Range
                        name="Elevation"
                        min={0}
                        max={80}
                        value={doc.elevation}
                        on={(elevation) => update({ elevation }, 'elevation')}
                    />
                    <Range
                        name="Distance"
                        min={3}
                        max={14}
                        step={0.05}
                        value={doc.distance}
                        on={(distance) => update({ distance }, 'distance')}
                    />
                    <p>Drag in Orbit mode to frame the shot. Use the mouse wheel to zoom.</p>
                </section>
            )}
        </>
    );
}
