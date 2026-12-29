'use client';

import { useEffect, useRef, useState } from 'react';
import {
    Heart,
    Share2,
    ArrowUpFromLine,
    CalendarClock,
    Check,
    Clapperboard,
    Copy,
    Link2,
    MessageCircle,
    Send,
} from 'lucide-react';
import {
    networks,
    network,
    supportsReplies,
    direct,
    makeCaption,
    scheduledInstant,
    reminder,
    postPayload,
    rulePayload,
    type Network,
    type RequestData,
    type Draft,
    type Rule,
    type Channel,
    type QueueItem,
    type Automation,
} from '@/lib/social/campaign';
import s from './social.module.css';

type ResponseData = {
    accounts?: Channel[];
    queue?: QueueItem[];
    rules?: Automation[];
    id?: string;
    status?: string;
    error?: string;
    uploadId?: string;
    uploadUrl?: string;
};
type Page = 'Post' | 'Replies' | 'Queue';
const blank: Rule = { keyword: '', reply: '', message: '', incoming: false, story: false, postId: '' };
const names = Object.entries(networks);
const dateText = (date: string) =>
    new Date(date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function LocalVideo({ file }: { file: File }) {
    const ref = useRef<HTMLVideoElement>(null);
    useEffect(() => {
        const element = ref.current!,
            url = URL.createObjectURL(file);
        element.src = url;
        return () => {
            element.pause();
            URL.revokeObjectURL(url);
        };
    }, [file]);
    return <video controls playsInline preload="metadata" ref={ref} aria-label="Post video preview" />;
}

export function SocialDesk({
    movie,
    title = '',
    lines = [],
}: {
    movie?: File;
    title?: string;
    lines?: string[];
}) {
    const [page, setPage] = useState<Page>('Post');
    const [platform, setPlatform] = useState<Network>('instagram');
    const [captions, setCaptions] = useState<Partial<Record<Network, string>>>({});
    const [headline, setHeadline] = useState(title.slice(0, 100));
    const [cameroon, setCameroon] = useState(false);
    const [when, setWhen] = useState('');
    const [synthetic, setSynthetic] = useState(true);
    const [visibility, setVisibility] = useState<Draft['visibility']>('private');
    const [audience, setAudience] = useState<Draft['audience']>('');
    const [file, choose] = useState<File | undefined>(movie);
    const [accounts, setAccounts] = useState<Channel[]>([]);
    const [connected, setConnected] = useState(false);
    const [accountId, setAccount] = useState('');
    const [queue, setQueue] = useState<QueueItem[]>();
    const [rules, setRules] = useState<Automation[]>();
    const [rule, setRule] = useState<Rule>(blank);
    const [review, setReview] = useState(false);
    const [message, setMessage] = useState(''),
        [error, setError] = useState(''),
        [busy, setBusy] = useState('');
    const token = useRef(''),
        field = useRef<HTMLInputElement>(null);
    const lock = useRef(false);
    const attempt = useRef<{ id: string; uploaded?: string } | null>(null);
    const account = accounts.find((row) => row.id === accountId && row.platform === platform);
    const choices = accounts.filter((a) => a.platform === platform);
    const caption = captions[platform] ?? makeCaption(platform, headline, lines);
    const draft: Draft = {
        date: scheduledInstant(when, cameroon),
        title: headline,
        text: caption,
        synthetic,
        visibility,
        audience,
    };
    const isDm = direct(platform);
    const portrait = ['tiktok', 'instagram'].includes(platform);
    const task = platform === 'tiktok' ? 'Schedule TikTok inbox draft' : 'Schedule post';
    const [result, setResult] = useState('');
    const [timeZone, setTimeZone] = useState('');
    useEffect(() => {
        setTimeZone(zone());
    }, []);
    function reset() {
        setReview(false);
        setMessage('');
        setError('');
        setResult('');
        attempt.current = null;
    }
    function changeNetwork(n: Network) {
        reset();
        setPlatform(n);
        setAccount('');
        setRule(blank);
    }
    async function run(label: string, doIt: () => Promise<void>) {
        if (lock.current) return;
        lock.current = true;
        setBusy(label);
        setMessage('');
        setError('');
        try {
            await doIt();
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Please try again.');
        } finally {
            setBusy('');
            lock.current = false;
        }
    }
    async function api(input: RequestData, id = crypto.randomUUID() as string, key = token.current) {
        const r = await fetch('/api/social', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            cache: 'no-store',
            redirect: 'error',
            body: JSON.stringify({ key, command: { ...input, requestId: id } }),
        }).catch(() => {
            throw Error('Connection interrupted. Check your queue or rules before retrying.');
        });
        const data = (await r.json()) as ResponseData;
        if (!r.ok || data.error) throw Error(data.error || 'Could not complete that action.');
        return data;
    }
    function connect() {
        void run('Checking channels…', async () => {
            const key = field.current?.value.trim() || '';
            if (!key) throw Error('Enter your own Zernio API key here.');
            const response = await api({ action: 'accounts' }, undefined, key);
            if (!response.accounts?.length)
                throw Error('Connect an active supported channel in Zernio first.');
            if (field.current) field.current.value = '';
            token.current = key;
            setAccounts(response.accounts);
            setConnected(true);
            const matching = response.accounts.filter((a) => a.platform === platform);
            reset();
            if (matching.length === 1) setAccount(matching[0].id);
            if (!matching.length)
                setMessage('Switch to a connected channel to schedule. Your draft is still here.');
        });
    }
    function disconnect() {
        reset();
        token.current = '';
        setConnected(false);
        setAccounts([]);
        setAccount('');
        setQueue(undefined);
        setRules(undefined);
        setRule(blank);
    }
    function prepare() {
        reset();
        try {
            if (!account) throw Error('Select a connected channel first.');
            if (page === 'Post') {
                if (
                    !file ||
                    !file.size ||
                    file.size > 512 * 1024 * 1024 ||
                    !file.name.toLowerCase().endsWith('.mp4')
                )
                    throw Error('Choose an MP4 under 512 MB.');
                postPayload(account, draft, '', '');
            } else rulePayload(account, rule);
            attempt.current = { id: crypto.randomUUID() };
            setReview(true);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Review the details.');
        }
    }
    function finish() {
        const request = attempt.current;
        if (!request || !account || !review) return;
        void run(page === 'Post' ? 'Preparing upload…' : 'Saving paused rule…', async () => {
            let response: ResponseData;
            if (page === 'Post' && file) {
                postPayload(account, draft, '', request.id);
                if (!request.uploaded) {
                    const ticket = await api({ action: 'upload', size: file.size }, request.id);
                    if (!ticket.uploadUrl || !ticket.uploadId) throw Error('Missing upload ticket.');
                    setBusy('Uploading MP4 to Zernio…');
                    const stored = await fetch(ticket.uploadUrl, {
                        method: 'PUT',
                        body: file,
                        credentials: 'omit',
                        redirect: 'error',
                        referrerPolicy: 'no-referrer',
                        headers: { 'Content-Type': 'video/mp4' },
                    }).catch(() => null);
                    if (!stored?.ok)
                        throw Error('Upload could not be verified. No scheduling request was sent.');
                    request.uploaded = ticket.uploadId;
                }
                setBusy('Checking the platform and scheduling…');
                response = await api(
                    { action: 'schedule', account, draft, uploadId: request.uploaded, confirmed: true },
                    request.id,
                );
                setQueue(undefined);
            } else if (page === 'Replies') {
                response = await api({ action: 'create', rule, account, confirmed: true }, request.id);
                setRules(undefined);
            } else return;
            setResult(
                (page === 'Post' ? 'Post' : 'Rule') + ' · ' + response.status + ' · ' + response.id,
            );
            setReview(false);
            attempt.current = null;
        });
    }
    const locked = review || !!result;
    const status = (
        <div aria-live="polite">
            {busy && <p>{busy}</p>}
            {error && (
                <p role="alert" className={s.error}>
                    {error}
                </p>
            )}
            {message && <p>{message}</p>}
            {result && <p className={s.success}>{result}</p>}
        </div>
    );
    return (
        <section aria-label="Social studio" className={s.desk}>
            <fieldset disabled={!!busy}>
                <div className={s.tabs}>
                    {(['Post', 'Replies', 'Queue'] as const).map((item, i) => {
                        const Icon = [Send, MessageCircle, CalendarClock][i];
                        return (
                            <button
                                type="button"
                                key={item}
                                aria-pressed={item === page}
                                onClick={() => {
                                    if (item !== page) {
                                        reset();
                                        setPage(item);
                                    }
                                }}
                            >
                                <Icon />
                                {item}
                            </button>
                        );
                    })}
                </div>
                {page !== 'Queue' && (
                    <div className={s.channels} aria-label="Platforms">
                        {names.map(([key, label]) => (
                            <button
                                type="button"
                                key={key}
                                aria-pressed={platform === key}
                                onClick={() => {
                                    if (network(key) && key !== platform) changeNetwork(key);
                                }}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                )}
                <div className={s.grid}>
                    <div className={s.main}>
                        {page === 'Post' && (
                            <>
                                <fieldset disabled={locked} className={s.form}>
                                    {!movie && (
                                        <label className={s.picker}>
                                            <ArrowUpFromLine />
                                            {file ? file.name : 'Choose your MP4'}
                                            <input
                                                aria-label="Social video"
                                                type="file"
                                                accept="video/mp4"
                                                onChange={(e) => {
                                                    const selected = e.target.files?.[0];
                                                    e.target.value = '';
                                                    if (selected) {
                                                        choose(selected);
                                                        if (!headline)
                                                            setHeadline(
                                                                selected.name
                                                                    .replace(/\.mp4$/i, '')
                                                                    .slice(0, 100),
                                                            );
                                                    }
                                                }}
                                            />
                                        </label>
                                    )}
                                    <label>
                                        Video title
                                        <input
                                            maxLength={100}
                                            placeholder="Give your video a name"
                                            value={headline}
                                            onChange={(e) => setHeadline(e.target.value)}
                                        />
                                    </label>
                                    <label>
                                        {networks[platform]}{' '}
                                        {platform === 'youtube' ? 'description' : 'caption'}
                                        <textarea
                                            rows={4}
                                            maxLength={5000}
                                            value={caption}
                                            placeholder="What should viewers know?"
                                            onChange={(e) =>
                                                setCaptions({ ...captions, [platform]: e.target.value })
                                            }
                                        />
                                    </label>
                                    <div className={s.row}>
                                        <small>{Array.from(caption).length} characters</small>
                                        <button
                                            type="button"
                                            disabled={!caption.trim()}
                                            onClick={() =>
                                                void run('Copying…', async () => {
                                                    await navigator.clipboard.writeText(caption);
                                                    setMessage('Caption copied.');
                                                })
                                            }
                                        >
                                            <Copy />
                                            Copy
                                        </button>
                                        <button
                                            type="button"
                                            disabled={!caption.trim()}
                                            onClick={() =>
                                                setCaptions(
                                                    Object.fromEntries(
                                                        names.map(([n]) => [
                                                            n,
                                                            captions[n as Network] ?? caption,
                                                        ]),
                                                    ),
                                                )
                                            }
                                        >
                                            Fill unused captions
                                        </button>
                                    </div>
                                    <label>
                                        Time zone
                                        <select
                                            value={cameroon ? 'cm' : 'local'}
                                            onChange={(e) => setCameroon(e.target.value === 'cm')}
                                        >
                                            <option value="local">This device · {timeZone}</option>
                                            <option value="cm">Cameroon · Douala (UTC+1)</option>
                                        </select>
                                    </label>
                                    <label>
                                        Publish time
                                        <input
                                            type="datetime-local"
                                            value={when}
                                            onChange={(e) => setWhen(e.target.value)}
                                        />
                                    </label>
                                    {platform === 'youtube' && (
                                        <div className={s.pair}>
                                            <label>
                                                Visibility
                                                <select
                                                    value={visibility}
                                                    onChange={(e) =>
                                                        setVisibility(
                                                            e.target.value as Draft['visibility'],
                                                        )
                                                    }
                                                >
                                                    <option value="private">Private</option>
                                                    <option value="unlisted">Unlisted</option>
                                                    <option value="public">Public</option>
                                                </select>
                                            </label>
                                            <label>
                                                Audience
                                                <select
                                                    value={audience}
                                                    onChange={(e) =>
                                                        setAudience(e.target.value as Draft['audience'])
                                                    }
                                                >
                                                    <option value="">Choose audience</option>
                                                    <option value="general">General audience</option>
                                                    <option value="kids">Made for kids</option>
                                                </select>
                                            </label>
                                        </div>
                                    )}
                                    {platform === 'tiktok' && (
                                        <p>
                                            TikTok receives an inbox draft. Choose visibility and finish
                                            publishing in TikTok.
                                        </p>
                                    )}
                                    <label className={s.check}>
                                        <input
                                            type="checkbox"
                                            checked={synthetic}
                                            onChange={(e) => setSynthetic(e.target.checked)}
                                        />
                                        Includes AI media. Send a disclosure where supported.
                                    </label>
                                </fieldset>
                                <div className={s.row}>
                                    <a
                                        className={s.download}
                                        download="Social captions.txt"
                                        href={
                                            'data:text/plain;charset=utf-8,' +
                                            encodeURIComponent(
                                                names
                                                    .map(
                                                        ([k, label]) =>
                                                            label +
                                                            '\n' +
                                                            (captions[k as Network] ??
                                                                makeCaption(
                                                                    k as Network,
                                                                    headline,
                                                                    lines,
                                                                )),
                                                    )
                                                    .join('\n\n'),
                                            )
                                        }
                                    >
                                        Save captions
                                    </a>
                                    {draft.date && (
                                        <a
                                            className={s.download}
                                            download="Post reminder.ics"
                                            href={
                                                'data:text/calendar;charset=utf-8,' +
                                                encodeURIComponent(
                                                    reminder(
                                                        networks[platform] + ' · ' + headline,
                                                        caption,
                                                        new Date(draft.date),
                                                        platform + '-' + Date.parse(draft.date),
                                                    ),
                                                )
                                            }
                                        >
                                            Calendar reminder
                                        </a>
                                    )}
                                </div>
                            </>
                        )}
                        {page === 'Replies' && (
                            <fieldset className={s.form} disabled={locked}>
                                <h2>Reply by keyword</h2>
                                {!supportsReplies(platform) ? (
                                    <p>
                                        Choose Instagram or Facebook for direct messages, or YouTube,
                                        LinkedIn, TikTok or Threads for public replies.
                                    </p>
                                ) : (
                                    <>
                                        {platform === 'instagram' && (
                                            <label>
                                                Trigger
                                                <select
                                                    value={rule.story ? 'story' : 'comment'}
                                                    onChange={(e) =>
                                                        setRule({
                                                            ...rule,
                                                            story: e.target.value === 'story',
                                                            incoming: false,
                                                            postId: '',
                                                        })
                                                    }
                                                >
                                                    <option value="comment">A comment on a post</option>
                                                    <option value="story">A reply to a story</option>
                                                </select>
                                            </label>
                                        )}
                                        <label>
                                            Keyword
                                            <input
                                                value={rule.keyword}
                                                maxLength={40}
                                                onChange={(e) =>
                                                    setRule({ ...rule, keyword: e.target.value })
                                                }
                                                placeholder="GUIDE"
                                            />
                                        </label>
                                        {isDm && (
                                            <label>
                                                Private message
                                                <textarea
                                                    value={rule.message}
                                                    rows={3}
                                                    maxLength={750}
                                                    placeholder="Here’s the guide you asked for…"
                                                    onChange={(e) =>
                                                        setRule({ ...rule, message: e.target.value })
                                                    }
                                                />
                                            </label>
                                        )}
                                        {!rule.story && (
                                            <>
                                                <label>
                                                    Public reply {isDm && '(optional)'}
                                                    <textarea
                                                        value={rule.reply}
                                                        maxLength={280}
                                                        rows={2}
                                                        onChange={(e) =>
                                                            setRule({ ...rule, reply: e.target.value })
                                                        }
                                                    />
                                                </label>
                                                <label>
                                                    Limit to a Zernio post ID (optional)
                                                    <input
                                                        value={rule.postId}
                                                        maxLength={24}
                                                        placeholder="All posts on this channel"
                                                        onChange={(e) =>
                                                            setRule({
                                                                ...rule,
                                                                postId: e.target.value.trim(),
                                                                incoming: false,
                                                            })
                                                        }
                                                    />
                                                </label>
                                                {isDm && !rule.postId && (
                                                    <label className={s.check}>
                                                        <input
                                                            type="checkbox"
                                                            checked={rule.incoming}
                                                            onChange={(e) =>
                                                                setRule({
                                                                    ...rule,
                                                                    incoming: e.target.checked,
                                                                })
                                                            }
                                                        />
                                                        Also respond to incoming DMs with this keyword
                                                    </label>
                                                )}
                                            </>
                                        )}
                                    </>
                                )}
                            </fieldset>
                        )}
                        {page === 'Queue' && (
                            <>
                                <h2>Scheduled posts</h2>
                                <p>
                                    Check recent Final Frame posts and manage delivery in{' '}
                                    <a
                                        target="_blank"
                                        rel="noreferrer"
                                        href="https://zernio.com/dashboard"
                                    >
                                        Zernio ↗
                                    </a>
                                    .
                                </p>
                                <button
                                    type="button"
                                    disabled={!connected}
                                    onClick={() =>
                                        void run('Loading posts…', async () =>
                                            setQueue((await api({ action: 'queue' })).queue),
                                        )
                                    }
                                >
                                    Refresh posts
                                </button>
                                {queue?.length === 0 && (
                                    <p>No Final Frame posts in the latest 100 posts.</p>
                                )}
                                {queue?.map((item) => (
                                    <article key={item.id}>
                                        <b>
                                            {item.channel} · {item.status}
                                        </b>
                                        <p>{item.summary}</p>
                                        <small>
                                            {item.date && dateText(item.date)} · {item.id}
                                        </small>
                                    </article>
                                ))}
                            </>
                        )}
                        {page !== 'Post' && connected && (
                            <div className={s.rules}>
                                <button
                                    type="button"
                                    onClick={() =>
                                        void run('Checking rules…', async () =>
                                            setRules((await api({ action: 'rules' })).rules),
                                        )
                                    }
                                >
                                    Refresh reply rules
                                </button>
                                {rules?.length === 0 && (
                                    <p>No Final Frame rules in the latest 100 comment rules.</p>
                                )}
                                {rules?.map((item) => {
                                    const channel = accounts.find((a) => a.id === item.accountId);
                                    const verb = item.status === 'active' ? 'Pause' : 'Activate';
                                    return (
                                        <article key={item.id}>
                                            <strong>
                                                {item.keyword} · {item.status}
                                            </strong>
                                            <p>
                                                {channel
                                                    ? networks[channel.platform] + ' · ' + channel.name
                                                    : item.accountId}{' '}
                                                · {item.scope}
                                            </p>
                                            {item.message && <p>DM · {item.message}</p>}
                                            {item.reply && <p>Public · {item.reply}</p>}
                                            <button
                                                type="button"
                                                disabled={!channel && verb === 'Activate'}
                                                onClick={() => {
                                                    if (
                                                        !window.confirm(
                                                            verb +
                                                                ' this rule for ' +
                                                                (channel?.name ?? item.accountId) +
                                                                '? ' +
                                                                item.scope +
                                                                '. ' +
                                                                (verb === 'Activate'
                                                                    ? 'Matching messages will trigger automatic replies. Zernio fees may apply.'
                                                                    : 'Future replies will stop.'),
                                                        )
                                                    )
                                                        return;
                                                    void run('Updating rule…', async () => {
                                                        const response = await api({
                                                            action:
                                                                verb === 'Activate'
                                                                    ? 'activate'
                                                                    : 'pause',
                                                            id: item.id,
                                                            confirmed: true,
                                                        });
                                                        setRules(
                                                            rules.map((r) =>
                                                                r.id === item.id
                                                                    ? {
                                                                          ...r,
                                                                          status:
                                                                              response.status ||
                                                                              r.status,
                                                                      }
                                                                    : r,
                                                            ),
                                                        );
                                                    });
                                                }}
                                            >
                                                {verb} rule
                                            </button>
                                        </article>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                    <aside>
                        {page === 'Post' && (
                            <div className={s.preview} data-net={platform}>
                                <strong>
                                    {networks[platform]} · {account?.name || 'Preview'}
                                </strong>
                                <div className={portrait ? s.phone : s.feed}>
                                    {file ? (
                                        <LocalVideo file={file} />
                                    ) : (
                                        <div className={s.empty}>
                                            <Clapperboard />
                                            <span>Your video will appear here</span>
                                        </div>
                                    )}
                                    {portrait && (
                                        <div className={s.rail} aria-hidden="true">
                                            <Heart />
                                            <MessageCircle />
                                            <Share2 />
                                        </div>
                                    )}
                                </div>
                                {platform === 'youtube' && <b>{headline}</b>}
                                <p>{caption || 'Your caption will appear here.'}</p>
                            </div>
                        )}
                        {page === 'Replies' && supportsReplies(platform) && (
                            <div className={s.preview}>
                                <strong>
                                    {rule.story ? 'Story reply' : rule.postId ? 'One post' : 'All posts'}
                                    {rule.incoming ? ' and DMs' : ''}
                                </strong>
                                <p>When someone writes “{rule.keyword || 'GUIDE'}”</p>
                                {isDm && <p>DM · {rule.message || 'Your message'}</p>}
                                {!rule.story && rule.reply && <p>Public · {rule.reply}</p>}
                                <small>
                                    Rules start paused. Activate one only after reviewing its audience.
                                </small>
                            </div>
                        )}
                        {!connected ? (
                            <details className={s.connect} open={page === 'Queue' || undefined}>
                                <summary>
                                    <Link2 />
                                    Connect channels
                                </summary>
                                <p>
                                    <a href="/login" target="_blank" rel="noreferrer">
                                        Sign in to Final Frame
                                    </a>{' '}
                                    and connect channels in{' '}
                                    <a
                                        href="https://zernio.com/dashboard"
                                        target="_blank"
                                        rel="noreferrer"
                                    >
                                        Zernio ↗
                                    </a>
                                    . Your key passes through Final Frame to Zernio for this tab only. It
                                    isn’t saved.
                                </p>
                                <label>
                                    Zernio API key
                                    <input
                                        ref={field}
                                        type="password"
                                        autoComplete="off"
                                        spellCheck={false}
                                        maxLength={512}
                                    />
                                </label>
                                <button type="button" onClick={connect}>
                                    Load channels
                                </button>
                            </details>
                        ) : (
                            <>
                                {page !== 'Queue' && (
                                    <label>
                                        Post as
                                        <select
                                            disabled={locked}
                                            value={accountId}
                                            onChange={(e) => {
                                                reset();
                                                setAccount(e.target.value);
                                            }}
                                        >
                                            <option value="">
                                                {choices.length
                                                    ? 'Choose channel'
                                                    : 'No connected channel here'}
                                            </option>
                                            {choices.map((a) => (
                                                <option value={a.id} key={a.id}>
                                                    {a.name}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                )}
                                {page !== 'Queue' &&
                                    account &&
                                    (!review && !result ? (
                                        <button type="button" className={s.primary} onClick={prepare}>
                                            Review {page === 'Post' ? 'schedule' : 'rule'}
                                        </button>
                                    ) : review ? (
                                        <div className={s.confirm}>
                                            <strong>
                                                {networks[platform]} · {account.name}
                                            </strong>
                                            <p>
                                                {page === 'Post'
                                                    ? file?.name +
                                                      ' · ' +
                                                      when.replace('T', ' ') +
                                                      ' · ' +
                                                      (cameroon ? 'Douala (UTC+1)' : timeZone) +
                                                      ' · ' +
                                                      (platform === 'youtube'
                                                          ? visibility
                                                          : platform === 'tiktok'
                                                            ? 'Inbox draft'
                                                            : 'Channel audience')
                                                    : 'Save this rule paused. No replies until you activate it.'}
                                            </p>
                                            {page === 'Post' && (
                                                <p>
                                                    This uploads the MP4 to Zernio at a public media URL
                                                    and sends the caption to the selected channel on
                                                    schedule.
                                                </p>
                                            )}
                                            <p>Zernio charges may apply.</p>
                                            <button type="button" className={s.primary} onClick={finish}>
                                                <Check />
                                                {page === 'Post' ? task : 'Save paused rule'}
                                            </button>
                                            <button type="button" onClick={reset}>
                                                Back to editing
                                            </button>
                                        </div>
                                    ) : (
                                        <button type="button" onClick={reset}>
                                            Edit another
                                        </button>
                                    ))}
                                <button type="button" onClick={disconnect}>
                                    Disconnect this tab
                                </button>
                            </>
                        )}
                        {status}
                        <small>
                            Local drafts use 0 credits.{' '}
                            <a href="https://zernio.com/pricing" target="_blank" rel="noreferrer">
                                Zernio pricing ↗
                            </a>
                        </small>
                    </aside>
                </div>
            </fieldset>
        </section>
    );
}
