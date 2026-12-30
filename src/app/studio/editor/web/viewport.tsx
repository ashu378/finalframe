import { useState, useRef, useEffect, useMemo } from 'react';
import { Monitor, Tablet, Smartphone } from 'lucide-react';
import { markup } from './markup';
import type { Page, Block } from './site';
import s from './web.module.css';
type Props = {
    page: Page;
    selected: string;
    preview: boolean;
    jump: { id: string };
    onPick: (id: string) => void;
    change: (id: string, changes: Partial<Block>) => void;
};
const devices = [
    ['Desktop', 1280, Monitor],
    ['Tablet', 768, Tablet],
    ['Mobile', 390, Smartphone],
] as const;

export function Viewport({ page, selected, preview, onPick, change, jump }: Props) {
    const frame = useRef<HTMLIFrameElement>(null),
        wrapper = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState({ w: 0, h: 0 });
    const [width, resize] = useState<number>(() => (window.innerWidth <= 720 ? 390 : 1280));
    const scroll = useRef(0);
    const html = useMemo(() => markup(page, preview ? 'preview' : 'edit'), [page, preview]);
    const scale = Math.min(1, size.w / width);
    const height = scale ? Math.floor(size.h / scale) : 800;
    useEffect(() => {
        const el = wrapper.current!;
        const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    function highlight(doc: Document) {
        doc.querySelectorAll('[data-selected]').forEach((el) =>
            el.removeAttribute('data-selected'),
        );
        doc.getElementById('s-' + selected)?.setAttribute('data-selected', '');
    }
    useEffect(() => {
        const doc = frame.current?.contentDocument;
        if (doc && !preview) highlight(doc);
        // Selection should not reload the iframe while editing.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selected, preview]);
    useEffect(() => {
        if (!jump.id) return;
        const doc = frame.current?.contentDocument;
        if (!doc) return;
        const target = doc.getElementById('s-' + jump.id);
        if (target) doc.defaultView?.scrollTo({ top: target.offsetTop, behavior: 'smooth' });
    }, [jump]);
    function ready() {
        const doc = frame.current?.contentDocument;
        if (!doc) return;
        if (!preview) highlight(doc);
        doc.defaultView?.scrollTo({ top: scroll.current, behavior: 'instant' });
        doc.defaultView?.addEventListener('scroll', () => {
            scroll.current = doc.defaultView?.scrollY || 0;
        });
        doc.addEventListener('click', (event) => {
            const el = event.target as HTMLElement;
            const anchor = el.closest('a');
            if (anchor) {
                event.preventDefault();
                const href = anchor.getAttribute('href');
                if (href?.startsWith('#') && (preview || el.closest('nav,footer'))) {
                    const destination = doc.getElementById(href.slice(1));
                    if (destination) {
                        destination.scrollIntoView();
                        if (!preview && destination.dataset.section)
                            onPick(destination.dataset.section);
                    }
                }
            }
            if (!preview) {
                const id = el.closest<HTMLElement>('section')?.dataset.section;
                if (id) onPick(id);
            }
        });
        if (preview) return;
        doc.addEventListener('dragover', (e) => e.preventDefault());
        doc.addEventListener('drop', (e) => e.preventDefault());
        doc.addEventListener('dblclick', (e) => {
            const el = (e.target as HTMLElement).closest<HTMLElement>('[data-field]');
            const id = el?.closest<HTMLElement>('section')?.dataset.section;
            const key = el?.dataset.field;
            if (!el || !id || !key || el.isContentEditable) return;
            const original = el.innerText;
            el.contentEditable = 'plaintext-only';
            el.focus();
            const selection = doc.getSelection();
            selection?.selectAllChildren(el);
            function keys(event: KeyboardEvent) {
                if (event.key === 'Escape') {
                    el!.innerText = original;
                    el!.blur();
                }
                if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    el!.blur();
                }
            }
            el.addEventListener('keydown', keys);
            el.addEventListener(
                'blur',
                () => {
                    el.contentEditable = 'false';
                    el.removeEventListener('keydown', keys);
                    const value = el.innerText
                        .trim()
                        .slice(0, key === 'title' ? 240 : key === 'body' ? 1500 : 100);
                    el.textContent = value;
                    if (value !== original) change(id, { [key]: value });
                },
                { once: true },
            );
        });
    }
    return (
        <main className={s.stage}>
            <div className={s.devices}>
                {devices.map(([title, w, Icon]) => (
                    <button
                        key={w}
                        aria-label={title + ' preview'}
                        title={title + ' preview'}
                        aria-pressed={width === w}
                        onClick={() => resize(w)}
                    >
                        <Icon />
                    </button>
                ))}
                <span>{width} px</span>
                <i /> <small>{Math.round(100 * scale)}%</small>
            </div>
            <div className={s.screen}>
                <div ref={wrapper} className={s.frame}>
                    <div style={{ width: width * scale, height: height * scale }}>
                        <iframe
                            ref={frame}
                            title="Website preview"
                            sandbox="allow-same-origin"
                            srcDoc={html}
                            onLoad={ready}
                            style={{ width, height, transform: 'scale(' + scale + ')' }}
                        />
                    </div>
                </div>
            </div>
            <div className={s.hint}>
                {preview
                    ? 'Section links work here. External links open in the downloaded page.'
                    : 'Select a section or double-click its text to edit.'}
            </div>
        </main>
    );
}
