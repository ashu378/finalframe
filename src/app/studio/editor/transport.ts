import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { bound, fps, frame } from '@/lib/timeline/model';

type Options = {
    t: number;
    setT: Dispatch<SetStateAction<number>>;
    playing: boolean;
    run: (playing: boolean) => void;
    total: number;
    projectId: string;
    disabled: boolean;
};
type Marks = { from?: number; to?: number; loop?: boolean };

export function useTransport({ t, setT, playing, run, total, projectId, disabled }: Options) {
    const [speed, setSpeed] = useState(1);
    const [marks, setMarks] = useState<Marks>({});
    const from = bound(marks.from ?? 0, 0, Math.max(0, total - 1 / fps));
    const to = bound(marks.to ?? total, from + 1 / fps, Math.max(1 / fps, total));
    const marked = !!total && (marks.from !== undefined || marks.to !== undefined);
    const loop = !!(marks.loop && total);
    const low = loop ? from : 0;
    const high = loop ? to : total;

    useEffect(() => {
        setMarks({});
    }, [projectId]);

    useEffect(() => {
        if (!playing || !total || disabled) return;
        let id = 0;
        let last = performance.now();
        function tick(now: number) {
            const delta = (speed * (now - last)) / 1000;
            last = now;
            setT((previous) => {
                const next = previous + delta;
                if (!loop || (next >= low && next < high)) return bound(next, low, high);
                const length = high - low;
                return low + ((((next - low) % length) + length) % length);
            });
            id = requestAnimationFrame(tick);
        }
        id = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(id);
    }, [playing, speed, total, loop, low, high, setT, disabled]);

    useEffect(() => {
        if (playing && (disabled || !total || (!loop && (speed > 0 ? t >= total : t <= 0)))) run(false);
    }, [playing, speed, loop, t, total, run, disabled]);

    function seek(time: number) {
        run(false);
        setT(bound(frame(time), 0, total));
    }
    function start(rate: number) {
        if (!total) return;
        if (t < low || t >= high || (rate < 0 && t <= low))
            setT(rate > 0 ? low : Math.max(low, high - 1 / fps));
        setSpeed(rate);
        run(true);
    }
    function shuttle(direction: -1 | 1) {
        start(
            direction *
                (playing && Math.sign(speed) === direction ? Math.min(4, Math.abs(speed) * 2) : 1),
        );
    }
    function mark(edge: 'from' | 'to') {
        const at = bound(frame(t), 0, total);
        if (edge === 'from') {
            setMarks({
                ...marks,
                from: Math.min(at, total - 1 / fps),
                to: at >= to ? undefined : marks.to,
            });
        } else {
            setMarks({
                ...marks,
                from: at <= from ? undefined : marks.from,
                to: Math.max(1 / fps, at),
            });
        }
    }
    function toggleLoop() {
        setMarks({ ...marks, loop: !loop });
        if (!loop && (t < from || t >= to)) setT(from);
    }
    function clear() {
        setMarks({});
    }
    useEffect(() => {
        if (disabled || !total) return;
        function onKey(event: KeyboardEvent) {
            if (
                event.defaultPrevented ||
                event.metaKey ||
                event.ctrlKey ||
                event.isComposing ||
                (event.target instanceof HTMLElement &&
                    event.target.closest('input,textarea,select,[contenteditable=true],dialog'))
            )
                return;
            if (event.code === 'KeyX' && event.altKey) clear();
            else if (event.altKey) return;
            else if (event.code === 'KeyL' && event.shiftKey) toggleLoop();
            else if (event.shiftKey) return;
            else if (event.code === 'KeyJ') shuttle(-1);
            else if (event.code === 'KeyK') seek(t);
            else if (event.code === 'KeyL') shuttle(1);
            else if (event.code === 'KeyI') mark('from');
            else if (event.code === 'KeyO') mark('to');
            else return;
            event.preventDefault();
        }
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    });
    return {
        seek,
        play: () => (playing ? seek(t) : start(1)),
        speed: playing ? speed : 1,
        shuttle,
        from,
        to,
        marked,
        mark,
        loop,
        toggleLoop,
        clear,
    };
}
export type Transport = ReturnType<typeof useTransport>;
