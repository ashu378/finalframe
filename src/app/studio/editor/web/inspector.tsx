import { PHOTO_ACCEPT } from '@/lib/photo-input';
import { useRef } from 'react';
import Image from 'next/image';
import { AlignLeft, AlignCenter, ImagePlus, Upload, X, Check, ArrowUpRight } from 'lucide-react';
import { fonts, linkAllowed, photos, type Block, type Page, type Asset } from './site';
import s from './web.module.css';

export const tabs = ['Content', 'Style', 'Photos'] as const;
export type Tab = (typeof tabs)[number];
type Props = {
    page: Page;
    block: Block;
    edit: (patch: Partial<Block>, key?: string) => void;
    update: (p: Page, key?: string) => void;
    tab: Tab;
    switchTab: (tab: Tab) => void;
    upload: (files: File[]) => void;
    done: () => void;
};
const themes = [
    ['#f6f5ea', '#10272a', '#effd73'],
    ['#15161a', '#f4f5f9', '#c8b1ff'],
    ['#fff4e8', '#2c100b', '#ff7949'],
    ['#edf3ff', '#16214e', '#92befe'],
    ['#fde3d9', '#431d2c', '#fea7c7'],
];
export function Inspector({ page, block: b, edit, update, tab, switchTab, upload, done }: Props) {
    const input = useRef<HTMLInputElement>(null);
    const asset = [...photos, ...page.assets].find((a) => a.id === b.image);
    const visual = ['Hero', 'Story', 'Gallery'].includes(b.kind);
    function text(
        key: 'title' | 'body' | 'button' | 'link' | 'label' | 'alt' | 'rows',
        label: string,
        maxLength: number,
        rows = 0,
    ) {
        const props = {
            'aria-label': label,
            value: b[key],
            maxLength,
            onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                edit({ [key]: e.target.value }, key),
        };
        return (
            <label className={s.field}>
                {label}
                {rows ? <textarea rows={rows} {...props} /> : <input {...props} />}
            </label>
        );
    }
    function attach(a: Asset) {
        edit({ image: a.id, alt: a.name.replace(/\.[^.]+$/, '') });
    }
    function range(key: 'space' | 'size' | 'focus', title: string, min: number, max: number) {
        return (
            <label className={s.slider}>
                {title}
                <output>
                    {b[key]}
                    {key === 'focus' ? '%' : 'px'}
                </output>
                <input
                    type="range"
                    min={min}
                    max={max}
                    value={b[key]}
                    aria-label={title}
                    onChange={(e) => edit({ [key]: +e.target.value }, key)}
                />
            </label>
        );
    }
    return (
        <aside className={s.inspector}>
            <nav className={s.tabs}>
                {tabs.map((t) => (
                    <button key={t} aria-pressed={tab === t} onClick={() => switchTab(t)}>
                        {t}
                    </button>
                ))}
            </nav>
            <div className={s.scroll}>
                {tab === 'Content' && (
                    <div className={s.group}>
                        <h3>{b.kind} section</h3>
                        {text('label', 'Section label', 100)}
                        {text('title', 'Headline', 240, 2)}
                        {text('body', 'Description', 1500, 3)}
                        {['List', 'FAQ'].includes(b.kind) && (
                            <>
                                {text('rows', b.kind === 'FAQ' ? 'Questions' : 'Items', 2400, 7)}
                                <p>
                                    Use one line per item. Separate the title and description with a
                                    | character.
                                </p>
                            </>
                        )}
                        {visual && (
                            <div>
                                <button
                                    className={s.imageButton}
                                    onClick={() => switchTab('Photos')}
                                >
                                    {asset && (
                                        <Image
                                            unoptimized
                                            width={440}
                                            height={140}
                                            src={asset.src}
                                            alt=""
                                        />
                                    )}
                                    <ImagePlus />
                                    {asset ? 'Change photo' : 'Choose a photo'}
                                </button>
                                {asset && text('alt', 'Image description', 180)}
                            </div>
                        )}
                        {text('button', 'Button label', 100)}
                        {b.button && (
                            <>
                                {text('link', 'Button link', 400)}
                                <div className={s.wrap}>
                                    {['#next', '#list', '#contact', '#top'].map((link) => (
                                        <button
                                            key={link}
                                            onClick={() => edit({ link })}
                                            aria-pressed={b.link === link}
                                        >
                                            {link}
                                        </button>
                                    ))}
                                </div>
                                {b.link && linkAllowed(b.link) ? (
                                    <p>
                                        {b.link === 'mailto:hello@example.com'
                                            ? 'Replace this example address before sharing.'
                                            : 'Use a section, https://, mailto: or tel: link.'}
                                    </p>
                                ) : (
                                    <p role="alert">Enter a valid link to show this button.</p>
                                )}
                            </>
                        )}
                    </div>
                )}
                {tab === 'Style' && (
                    <>
                        <div className={s.group}>
                            <h3>Page style</h3>
                            <div className={s.themes}>
                                {themes.map(([paper, ink, accent], i) => (
                                    <button
                                        key={paper}
                                        aria-label={'Apply palette ' + (i + 1)}
                                        aria-pressed={
                                            paper === page.paper &&
                                            ink === page.ink &&
                                            accent === page.accent
                                        }
                                        onClick={() => update({ ...page, paper, ink, accent })}
                                    >
                                        <i style={{ background: paper }} />
                                        <i style={{ background: ink }} />
                                        <i style={{ background: accent }} />
                                    </button>
                                ))}
                            </div>
                            {(['paper', 'ink', 'accent'] as const).map((key) => (
                                <label key={key} className={s.color}>
                                    {key[0].toUpperCase() + key.slice(1)}
                                    <span>{page[key].toUpperCase()}</span>
                                    <input
                                        aria-label={key + ' color'}
                                        type="color"
                                        value={page[key]}
                                        onChange={(e) =>
                                            update({ ...page, [key]: e.target.value }, key)
                                        }
                                    />
                                </label>
                            ))}
                            <label className={s.field}>
                                Title font
                                <select
                                    aria-label="Title font"
                                    value={page.font}
                                    onChange={(e) =>
                                        update({ ...page, font: e.target.value as Page['font'] })
                                    }
                                >
                                    {fonts.map((f) => (
                                        <option key={f}>{f}</option>
                                    ))}
                                </select>
                            </label>
                            <label className={s.slider}>
                                Corner radius <output>{page.radius}px</output>
                                <input
                                    aria-label="Corner radius"
                                    type="range"
                                    min={0}
                                    max={50}
                                    value={page.radius}
                                    onChange={(e) =>
                                        update({ ...page, radius: +e.target.value }, 'radius')
                                    }
                                />
                            </label>
                        </div>
                        <div className={s.group}>
                            <h3>{b.kind} style</h3>
                            {(b.kind === 'Hero' || (b.kind === 'Story' && asset)) && (
                                <label className={s.field}>
                                    Layout
                                    <select
                                        aria-label="Layout"
                                        value={b.layout}
                                        onChange={(e) =>
                                            edit({ layout: e.target.value as Block['layout'] })
                                        }
                                    >
                                        {['Cover', 'Split', 'Inset'].map((l) => (
                                            <option key={l}>{l}</option>
                                        ))}
                                    </select>
                                </label>
                            )}
                            <div className={s.line}>
                                Alignment
                                <i />
                                <button
                                    aria-label="Align left"
                                    aria-pressed={b.align === 'Left'}
                                    onClick={() => edit({ align: 'Left' })}
                                >
                                    <AlignLeft />
                                </button>
                                <button
                                    aria-label="Align center"
                                    aria-pressed={b.align === 'Center'}
                                    onClick={() => edit({ align: 'Center' })}
                                >
                                    <AlignCenter />
                                </button>
                            </div>
                            <div className={s.tones}>
                                {(['Paper', 'Ink', 'Accent'] as const).map((t) => (
                                    <button
                                        key={t}
                                        aria-pressed={b.color === t}
                                        onClick={() => edit({ color: t })}
                                    >
                                        {t}
                                    </button>
                                ))}
                            </div>
                            {range('size', 'Headline size', 24, 140)}
                            {range('space', 'Spacing', 20, 140)}
                            {asset && range('focus', 'Image focus', 0, 100)}
                        </div>
                    </>
                )}
                {tab === 'Photos' && (
                    <div className={s.group}>
                        <h3>Photos</h3>
                        {!visual ? (
                            <p>Choose a Hero, Story or Gallery section to place a photo.</p>
                        ) : (
                            <>
                                <input
                                    hidden
                                    ref={input}
                                    type="file"
                                    multiple
                                    accept={PHOTO_ACCEPT}
                                    aria-label="Choose photo files"
                                    onChange={(e) => {
                                        const files = Array.from(e.target.files || []);
                                        e.target.value = '';
                                        if (files.length) upload(files);
                                    }}
                                />
                                <button className={s.subtle} onClick={() => input.current?.click()}>
                                    <Upload />
                                    Upload photos
                                </button>
                                <p>HEIC, HEIF, JPEG, PNG or WebP. Up to 4 MB after conversion.</p>
                                {asset && (
                                    <>
                                        <button
                                            className={s.subtle}
                                            onClick={() => edit({ image: '', alt: '' })}
                                        >
                                            <X />
                                            Remove photo
                                        </button>
                                        {range('focus', 'Image focus', 0, 100)}
                                    </>
                                )}
                                <h3>Photo library</h3>
                                <div className={s.library}>
                                    {[...page.assets, ...photos].map((a) => (
                                        <div key={a.id}>
                                            <button
                                                title={a.name}
                                                aria-label={'Use ' + a.name}
                                                aria-pressed={a.id === b.image}
                                                onClick={() => attach(a)}
                                            >
                                                <Image
                                                    unoptimized
                                                    width={220}
                                                    height={160}
                                                    src={a.src}
                                                    alt=""
                                                    loading="lazy"
                                                />
                                                {a.id === b.image && <Check />}
                                            </button>
                                            {a.id.startsWith('asset-') &&
                                                !page.sections.some((t) => t.image === a.id) && (
                                                    <button
                                                        title="Delete unused photo"
                                                        aria-label={'Delete ' + a.name}
                                                        className={s.remove}
                                                        onClick={() =>
                                                            update({
                                                                ...page,
                                                                assets: page.assets.filter(
                                                                    (t) => t.id !== a.id,
                                                                ),
                                                            })
                                                        }
                                                    >
                                                        <X />
                                                    </button>
                                                )}
                                        </div>
                                    ))}
                                </div>
                            </>
                        )}
                    </div>
                )}
            </div>
            <button className={s.done} onClick={done}>
                Back to page <ArrowUpRight />
            </button>
        </aside>
    );
}
