'use client';

import { useEffect, useRef, useState } from 'react';
import {
    ArrowRight,
    ArrowLeft,
    Clapperboard,
    MonitorPlay,
    Play,
    Scissors,
    Check,
    Heart,
    MessageCircle,
    ScanFace,
    Mic,
    Camera,
    Film,
    Layers,
} from 'lucide-react';
import { showcaseItems } from '@/content/marketing';
import s from './tour.module.css';

const stops = [
    {
        name: 'Workflows',
        heading: 'What do you want to make?',
        copy: 'Start with a script, website or recording. Final Frame can plan the shots and show you the cost before you approve generation.',
        steps: ['Brief', 'Shots', 'Review'],
        href: '/dashboard/create?involvement=HANDLE_FOR_ME',
        action: 'Plan a video',
    },
    {
        name: 'Picture',
        heading: 'Frame the story.',
        copy: 'Try a different crop or title for the same scene. Design lets you crop a photo, mask a layer, change the type and save an editable project.',
        steps: ['Original', 'Portrait', 'Title'],
        href: '/studio/editor?view=design',
        action: 'Explore graphics',
    },
    {
        name: 'Presenter',
        heading: 'Start with your voice.',
        copy: 'Record a take with the scrolling script, or save your own portrait and voice. Speaking new scripts requires your separate permission.',
        steps: ['Camera', 'Script', 'Take'],
        href: '/dashboard/presenter',
        action: 'Set up my presenter',
    },
    {
        name: 'Video',
        heading: 'Cut a scene by its lines.',
        copy: 'Try Table Seven. Open Captions to cut a line with its sound, drag clips on the timeline or add a title. Save a copy to try a different edit.',
        steps: ['Footage', 'Transcript', 'Second cut'],
        href: '/studio/editor?demo=table-seven',
        action: 'Try this edit · 7 MB',
    },
    {
        name: 'Review',
        heading: 'Catch a missed beat.',
        copy: 'Scan for timing and movement issues on your device. Replay flagged moments before buying another take. Offscreen voices can trigger a warning.',
        steps: ['Lip timing', 'Movement', 'Replay'],
        href: '/studio/review-take',
        action: 'Check footage',
    },
    {
        name: 'Social',
        heading: 'One cut, different audiences.',
        copy: 'Keep a caption for each channel. Download the copy or connect Zernio for scheduling and keyword replies. Posting requires your confirmation.',
        steps: ['YouTube', 'Instagram', 'TikTok'],
        href: '/studio/social',
        action: 'Open Social studio',
    },
];
const sample = showcaseItems.find((item) => item.id === 'late-order')!;
const icons = [Clapperboard, Layers, Mic, Scissors, ScanFace, MessageCircle];

function Example({ scene, beat, cutDemo }: { scene: number; beat: number; cutDemo: () => void }) {
    const [play, setPlay] = useState(false);
    const Icon = icons[scene];
    const player = useRef<HTMLVideoElement>(null);
    // The 'Decaf?' line in the sample's WebVTT runs from 12.64 to 13.22.
    // Jump over the actual picture and audio in the second-cut preview.
    useEffect(() => {
        const el = player.current;
        if (!el || scene !== 3) return;
        el.currentTime = 11.7;
        let frame = 0;
        function tick() {
            if (!el) return;
            if (beat === 2 && el.currentTime >= 12.64 && el.currentTime < 13.22) el.currentTime = 13.22;
            if (el.currentTime >= 16) {
                el.pause();
                setPlay(false);
                return;
            }
            frame = requestAnimationFrame(tick);
        }
        tick();
        return () => cancelAnimationFrame(frame);
    }, [scene, beat, play]);
    const vertical = (scene === 5 && beat > 0) || (scene === 1 && beat === 1);
    const text = [
        [
            'A customer asks for coffee, without the coffee.',
            'The order   /   The question   /   The twist',
            'Review the plan before spending',
        ],
        ['Table Seven · 16:9', 'Reframe · 9:16', 'TABLE SEVEN'],
        ['Camera + microphone', 'A flat white with no coffee.', 'Listen to your take'],
        ['Table Seven.mp4', '“Decaf?”', 'V2 · One line removed'],
        ['Check the dialogue', 'Watch hands and expressions', 'Review with sound'],
        ['Table Seven | A short comedy', 'An unusual coffee order.', 'What would you serve?'],
    ][scene][beat];
    return (
        <div className={s.example}>
            <div className={s.bar}>
                <span>
                    <Icon /> {stops[scene].name}
                </span>
                <span>Table Seven</span>
            </div>
            <div className={s.frame} data-tall={vertical}>
                {play ? (
                    <video
                        ref={player}
                        controls
                        autoPlay
                        playsInline
                        src={sample.video}
                        aria-label="Play Table Seven"
                    >
                        <track
                            kind="captions"
                            srcLang="en"
                            label="English"
                            src={sample.captions}
                            default
                        />
                    </video>
                ) : (
                    <div className={s.shot} style={{ backgroundImage: 'url(' + sample.image + ')' }}>
                        {scene === 2 && beat === 0 && (
                            <span className={s.camera}>
                                <Camera /> Preview
                            </span>
                        )}
                        {scene === 4 && beat !== 2 && (
                            <div className={s.guide} data-mouth={beat === 0} />
                        )}
                        {scene === 5 && vertical && (
                            <span className={s.rail}>
                                <Heart />
                                <MessageCircle />
                            </span>
                        )}
                        {scene === 3 && beat !== 1 && (
                            <span className={s.film}>
                                <Film /> {beat === 2 ? 'V2' : 'V1'}
                            </span>
                        )}
                        <button
                            type="button"
                            className={s.play}
                            aria-label="Play sample with sound"
                            title="Play Table Seven · 7 MB"
                            onClick={() => setPlay(true)}
                        >
                            <Play fill="currentColor" />
                        </button>
                        <strong data-title={scene === 1 && beat === 2}>{text}</strong>
                    </div>
                )}
            </div>
            {scene === 3 && (
                <div className={s.timeline}>
                    <div className={s.strip}>
                        <i />
                        {beat !== 2 && <i />}
                        <i />
                    </div>
                    {beat === 1 ? (
                        <button type="button" onClick={cutDemo}>
                            <Scissors /> Cut “Decaf?”
                        </button>
                    ) : (
                        <span>
                            {beat === 0 ? 'Play the original exchange' : 'Play without “Decaf?”'}
                        </span>
                    )}
                </div>
            )}
        </div>
    );
}

export function StudioTour({
    standalone = false,
    firstVisit,
}: {
    standalone?: boolean;
    firstVisit?: string;
}) {
    const ref = useRef<HTMLDialogElement>(null);
    const [step, setStep] = useState(0),
        [beat, setBeat] = useState(0);
    const [open, setOpen] = useState(standalone);
    const current = stops[step];
    const key = 'ff-tour-v1-' + firstVisit;
    function show(i: number) {
        setStep(i);
        setBeat(0);
    }
    function remember() {
        if (firstVisit)
            try {
                localStorage.setItem(key, 'seen');
            } catch {
                /* optional */
            }
    }
    function close() {
        remember();
        setOpen(false);
        if (standalone) window.location.assign('/studio/review-take');
        else ref.current?.close();
    }
    useEffect(() => {
        if (!firstVisit) return;
        try {
            if (!localStorage.getItem(key)) {
                const id = window.setTimeout(() => setOpen(true), 0);
                return () => window.clearTimeout(id);
            }
        } catch {
            /* The replay button works without local storage. */
        }
    }, [firstVisit, key]);
    useEffect(() => {
        if (open && !standalone && !ref.current?.open) ref.current?.showModal();
    }, [open, standalone]);
    const panel = open && (
        <div
            className={s.tour}
            onKeyDown={(e) => {
                if (e.target instanceof HTMLVideoElement) return;
                if (e.key === 'ArrowRight' && step < stops.length - 1) show(step + 1);
                if (e.key === 'ArrowLeft' && step > 0) show(step - 1);
                if (standalone && e.key === 'Escape') close();
            }}
        >
            <div className={s.header}>
                <div className={s.markers}>
                    {stops.map((item, i) => (
                        <button
                            type="button"
                            key={item.name}
                            onClick={() => show(i)}
                            aria-current={step === i ? 'step' : undefined}
                            aria-label={'Show ' + item.name}
                        >
                            <i />
                        </button>
                    ))}
                </div>
                <button type="button" onClick={close}>
                    Skip tour
                </button>
            </div>
            <div className={s.body}>
                <div className={s.copy} aria-live="polite">
                    <small>
                        0{step + 1} / 0{stops.length}　{current.name}
                    </small>
                    <h2 id="guide-heading">{current.heading}</h2>
                    <p>{current.copy}</p>
                    <a href={current.href} onClick={remember}>
                        {current.action}
                        <ArrowRight />
                    </a>
                </div>
                <div className={s.viewer}>
                    <Example
                        cutDemo={() => setBeat(2)}
                        scene={step}
                        beat={beat}
                        key={step + '-' + beat}
                    />
                    <div className={s.tabs}>
                        {current.steps.map((label, i) => (
                            <button
                                key={label}
                                type="button"
                                aria-pressed={beat === i}
                                onClick={() => setBeat(i)}
                            >
                                {beat === i && <Check />}
                                {label}
                            </button>
                        ))}
                    </div>
                </div>
                <div className={s.actions}>
                    <button type="button" disabled={step === 0} onClick={() => show(step - 1)}>
                        <ArrowLeft /> Back
                    </button>
                    <button
                        type="button"
                        className={s.next}
                        onClick={() => (step === stops.length - 1 ? close() : show(step + 1))}
                    >
                        {step === stops.length - 1 ? 'Get started' : 'Next'}
                        <ArrowRight />
                    </button>
                </div>
            </div>
        </div>
    );
    if (standalone) return <div className={s.standalone}>{panel}</div>;
    return (
        <>
            <button
                type="button"
                className={s.trigger}
                onClick={() => {
                    show(0);
                    setOpen(true);
                }}
            >
                <MonitorPlay />
                Take a tour
            </button>
            <dialog
                ref={ref}
                className={s.modal}
                aria-labelledby="guide-heading"
                onCancel={(e) => {
                    e.preventDefault();
                    close();
                }}
            >
                {panel}
            </dialog>
        </>
    );
}
