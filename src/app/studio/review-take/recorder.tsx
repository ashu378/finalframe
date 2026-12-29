'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, MonitorUp, Square, Video, X } from 'lucide-react';
import styles from './recorder.module.css';

interface Props {
    disabled: boolean;
    onUse: (media: File) => Promise<boolean>;
}

export function Recorder({ disabled, onUse }: Props) {
    const [open, setOpen] = useState(false);
    return (
        <div className={styles.wrap}>
            <button
                type="button"
                className={styles.toggle}
                aria-expanded={open}
                disabled={disabled}
                onClick={() => setOpen(!open)}
            >
                {open ? <X size={17} /> : <Video size={17} />}{' '}
                {open ? 'Close recorder' : 'Record camera or screen'}
            </button>
            {open && (
                <Session
                    disabled={disabled}
                    onUse={async (file) => {
                        const added = await onUse(file);
                        if (added) setOpen(false);
                        return added;
                    }}
                />
            )}
        </div>
    );
}

function Session({ disabled, onUse }: Props) {
    const [script, setScript] = useState(''),
        [speed, setSpeed] = useState(130);
    const [phase, setPhase] = useState<'off' | 'waiting' | 'ready' | 'recording' | 'finishing'>('off');
    const [source, setSource] = useState<'camera' | 'screen'>('camera');
    const [message, setMessage] = useState(''),
        [seconds, setSeconds] = useState(0);
    const [take, setTake] = useState<{ url: string; file: File }>();
    const preview = useRef<HTMLVideoElement>(null),
        stream = useRef<MediaStream | null>(null);
    const recorder = useRef<MediaRecorder | null>(null);
    const transaction = useRef(0);
    const words = script.trim().split(/\s+/).length;
    function stopDevices() {
        stream.current?.getTracks().forEach((t) => t.stop());
        stream.current = null;
    }
    const stop = useCallback(() => {
        const current = recorder.current;
        if (current?.state === 'recording') {
            setPhase('finishing');
            current.stop();
        } else if (!current) setPhase('off');
        stopDevices();
    }, []);
    useEffect(() => {
        const counter = transaction;
        window.addEventListener('pagehide', stop);
        return () => {
            window.removeEventListener('pagehide', stop);
            counter.current++;
            if (recorder.current?.state === 'recording') recorder.current.stop();
            stopDevices();
        };
    }, [stop]);
    useEffect(
        () => () => {
            if (take) URL.revokeObjectURL(take.url);
        },
        [take],
    );
    useEffect(() => {
        if (phase !== 'recording') return;
        const started = performance.now();
        const task = setInterval(() => {
            const elapsed = Math.floor((performance.now() - started) / 1000);
            setSeconds(elapsed);
            if (elapsed >= 295) stop();
        }, 250);
        return () => clearInterval(task);
    }, [phase, stop]);
    function mime(kind: string) {
        return [
            'video/mp4;codecs=avc1.42E01E' + (kind === 'camera' ? ',mp4a.40.2' : ''),
            'video/mp4',
        ].find((t) => window.MediaRecorder?.isTypeSupported(t));
    }
    async function enable(kind: 'camera' | 'screen') {
        const run = ++transaction.current;
        setPhase('waiting');
        setMessage('');
        try {
            if (!mime(kind) || !navigator.mediaDevices)
                throw Error(
                    'Use Chrome or Safari with MP4 recording support or choose an existing video.',
                );
            if (kind === 'screen' && !navigator.mediaDevices.getDisplayMedia)
                throw Error('Screen recording needs a desktop browser.');
            const media =
                kind === 'camera'
                    ? await navigator.mediaDevices.getUserMedia({
                          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
                          audio: true,
                      })
                    : await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
            if (run !== transaction.current) {
                media.getTracks().forEach((t) => t.stop());
                return;
            }
            stream.current = media;
            media.getTracks().forEach((t) => {
                t.onended = stop;
            });
            if (preview.current) preview.current.srcObject = media;
            setSource(kind);
            setPhase('ready');
        } catch (e) {
            stopDevices();
            setPhase('off');
            setMessage(
                e instanceof DOMException
                    ? 'Recording permission was unavailable. Choose a file or try again.'
                    : e instanceof Error
                      ? e.message
                      : 'Could not open this source.',
            );
        }
    }
    function start() {
        if (!stream.current || recorder.current) return;
        const run = transaction.current;
        const parts: Blob[] = [];
        let failed = false;
        try {
            const r = new MediaRecorder(stream.current, {
                mimeType: mime(source),
                videoBitsPerSecond: 4500000,
            });
            recorder.current = r;
            r.ondataavailable = (e) => {
                if (e.data.size) parts.push(e.data);
            };
            r.onerror = () => {
                failed = true;
                stop();
            };
            r.onstop = () => {
                if (transaction.current !== run) return;
                recorder.current = null;
                stopDevices();
                setPhase('off');
                const file = new File(parts, [source, Date.now()].join('-') + '.mp4', {
                    type: 'video/mp4',
                });
                if (!file.size || failed) setMessage('No complete recording. Try a new take.');
                else setTake({ file, url: URL.createObjectURL(file) });
            };
            r.start(1000);
            setPhase('recording');
            setSeconds(0);
        } catch {
            stopDevices();
            recorder.current = null;
            setPhase('off');
            setMessage('MP4 capture failed here. Choose an existing MP4 instead.');
        }
    }
    return (
        <div className={styles.box}>
            {phase === 'off' && !take && (
                <>
                    <p>Nothing is uploaded. Preview first, then start recording.</p>
                    <div className={styles.row}>
                        <button type="button" disabled={disabled} onClick={() => void enable('camera')}>
                            <Camera size={18} />
                            Camera + mic
                        </button>
                        <button type="button" disabled={disabled} onClick={() => void enable('screen')}>
                            <MonitorUp size={18} />
                            Screen only
                        </button>
                    </div>
                </>
            )}
            {phase === 'waiting' && <p role="status">Choose what to share in your browser.</p>}
            <div className={styles.stage} hidden={!['ready', 'recording'].includes(phase)}>
                <video aria-label="Live preview" autoPlay muted playsInline ref={preview} />
                {script.trim() && source === 'camera' && (
                    <div className={styles.prompt}>
                        <div
                            className={phase === 'recording' ? styles.roll : undefined}
                            style={{ animationDuration: Math.max(4, (words * 60) / speed) + 's' }}
                        >
                            {script}
                        </div>
                    </div>
                )}
            </div>
            {phase === 'recording' && (
                <button type="button" className={styles.stop} onClick={stop}>
                    <Square size={16} />
                    Stop recording · {seconds}s
                </button>
            )}
            {phase === 'finishing' && <p>Finishing take…</p>}
            {!take && (phase === 'ready' || phase === 'off') && (
                <>
                    <label>
                        Teleprompter for camera (optional)
                        <textarea
                            value={script}
                            rows={3}
                            onChange={(e) => setScript(e.target.value)}
                            maxLength={10000}
                            placeholder="Paste the words you want to say…"
                        />
                    </label>
                    {script.trim() && (
                        <label>
                            Reading speed · {speed} words per minute
                            <input
                                type="range"
                                min={80}
                                max={210}
                                value={speed}
                                onChange={(e) => setSpeed(e.target.valueAsNumber)}
                            />
                        </label>
                    )}
                </>
            )}
            {phase === 'ready' && (
                <div className={styles.row}>
                    <button type="button" disabled={disabled} onClick={start}>
                        Start recording
                    </button>
                    <button type="button" onClick={stop}>
                        Turn off
                    </button>
                    <small>Stops after 4 min 55 s</small>
                </div>
            )}
            {take && (
                <>
                    <video src={take.url} controls playsInline aria-label="Recorded take" />
                    <div className={styles.row}>
                        <button type="button" disabled={disabled} onClick={() => onUse(take.file)}>
                            Use this take
                        </button>
                        <a href={take.url} download={take.file.name}>
                            Download recording
                        </a>
                        <button type="button" disabled={disabled} onClick={() => setTake(undefined)}>
                            Discard take
                        </button>
                    </div>
                </>
            )}
            {message && <p role="alert">{message}</p>}
        </div>
    );
}
