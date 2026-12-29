'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { Download, Image as Picture, X } from 'lucide-react';
import { formats, type FilmFormat } from '@/lib/short-films/catalog';
import css from './shot-canvas.module.css';

// Freeze the decoded frame once, before titles, captions and transitions.
// Reframing for a poster must not change a shot's edit or play position.
export function Cover({
    media,
    stop,
    title,
    format,
}: {
    media: RefObject<HTMLVideoElement | null>;
    stop: () => void;
    title: string;
    format: FilmFormat;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const stage = useRef<HTMLCanvasElement>(null);
    const [photo, setPhoto] = useState<HTMLCanvasElement>();
    const [headline, setHeadline] = useState('');
    const [shape, setShape] = useState<FilmFormat>(format);
    const [error, setError] = useState('');
    const [zoom, setZoom] = useState(100);
    const [x, setX] = useState(50),
        [y, setY] = useState(50);
    const [style, setStyle] = useState('poster');
    const { width: w, height: h } = formats[shape];

    function capture() {
        stop();
        const video = media.current;
        if (!video || video.seeking || video.readyState < 2) {
            setError('Wait for the frame to load or move the playhead, then try again.');
            return;
        }
        const page = document.createElement('canvas');
        const scale = Math.min(1, 2560 / Math.max(video.videoWidth, video.videoHeight));
        page.width = Math.round(video.videoWidth * scale);
        page.height = Math.round(video.videoHeight * scale);
        const context = page.getContext('2d');
        if (!context) {
            setError('Your device could not open the cover editor.');
            return;
        }
        context.drawImage(video, 0, 0, page.width, page.height);
        setPhoto(page);
        setError('');
        setShape(format);
        setHeadline(title);
        setZoom(100);
        setX(50);
        setY(50);
        dialog.current?.showModal();
    }

    useEffect(() => {
        const ctx = stage.current?.getContext('2d');
        if (!photo || !ctx) return;
        const scale = (Math.max(w / photo.width, h / photo.height) * zoom) / 100;
        const width = photo.width * scale,
            height = photo.height * scale;
        ctx.drawImage(photo, ((w - width) * x) / 100, ((h - height) * y) / 100, width, height);
        if (!headline.trim()) return;
        const high = style === 'top';
        const shade = ctx.createLinearGradient(0, high ? 0 : h, 0, h / 2);
        shade.addColorStop(0, '#080908e6');
        shade.addColorStop(1, '#08090800');
        ctx.fillStyle = shade;
        ctx.fillRect(0, 0, w, h);
        const size = Math.min(w, h);
        const left = w * 0.065,
            baseline = high ? h * 0.19 : h * 0.89;
        ctx.fillStyle = '#c6f33b';
        ctx.fillRect(left, baseline - size * 0.121, w * 0.09, Math.round(size * 0.008));
        ctx.font =
            style === 'serif'
                ? 'bold ' + size * 0.095 + 'px Georgia, serif'
                : 'bold ' + size * 0.09 + 'px Arial,sans-serif';
        ctx.fillStyle = '#fff';
        ctx.fillText(headline.trim(), left, baseline, w - left * 2);
    }, [photo, w, h, x, y, zoom, headline, style]);

    function save() {
        stage.current?.toBlob((blob) => {
            if (!blob) {
                setError('Could not save this cover. Try another size.');
                return;
            }
            const link = document.createElement('a');
            link.download = 'Final Frame cover ' + w + 'x' + h + '.png';
            link.href = URL.createObjectURL(blob);
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 30000);
        }, 'image/png');
    }
    return (
        <>
            <button type="button" onClick={capture}>
                <Picture />
                Make cover
            </button>
            {!photo && error && <p role="alert">{error}</p>}
            <dialog
                className={css.cover}
                ref={dialog}
                aria-label="Make a cover"
                onClose={() => {
                    setPhoto(undefined);
                    setError('');
                }}
            >
                <div className={css.toolbar}>
                    <strong>Make a cover</strong>
                    <button
                        type="button"
                        aria-label="Close cover"
                        onClick={() => dialog.current?.close()}
                    >
                        <X />
                    </button>
                </div>
                {photo && (
                    <div className={css.grid}>
                        <div className={css.stage}>
                            <canvas ref={stage} aria-label="Cover preview" width={w} height={h} />
                        </div>
                        <div className={css.inspector}>
                            <label>
                                Cover size
                                <select
                                    value={shape}
                                    onChange={(e) => setShape(e.target.value as FilmFormat)}
                                >
                                    {Object.entries(formats).map(([key, f]) => (
                                        <option value={key} key={key}>
                                            {f.name}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <label>
                                Cover title
                                <input
                                    maxLength={64}
                                    value={headline}
                                    placeholder="Optional headline"
                                    onChange={(e) => setHeadline(e.target.value)}
                                />
                            </label>
                            {headline.trim() && (
                                <label>
                                    Title style
                                    <select value={style} onChange={(e) => setStyle(e.target.value)}>
                                        <option value="poster">Bold · bottom</option>
                                        <option value="top">Bold · top</option>
                                        <option value="serif">Serif · bottom</option>
                                    </select>
                                </label>
                            )}
                            <label>
                                Zoom
                                <input
                                    type="range"
                                    min={100}
                                    max={220}
                                    value={zoom}
                                    onChange={(e) => setZoom(e.target.valueAsNumber)}
                                />
                            </label>
                            <label>
                                Horizontal position
                                <input
                                    type="range"
                                    value={x}
                                    onChange={(e) => setX(e.target.valueAsNumber)}
                                />
                            </label>
                            <label>
                                Vertical position
                                <input
                                    type="range"
                                    value={y}
                                    onChange={(e) => setY(e.target.valueAsNumber)}
                                />
                            </label>
                            <button type="button" className={css.auto} onClick={save}>
                                <Download />
                                Save cover PNG
                            </button>
                            {error && <p role="alert">{error}</p>}
                        </div>
                    </div>
                )}
            </dialog>
        </>
    );
}
