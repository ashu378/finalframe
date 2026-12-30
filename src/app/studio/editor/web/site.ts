export const kinds = ['Hero', 'Story', 'List', 'Gallery', 'FAQ', 'Contact'] as const;
export const fonts = ['Modern', 'Editorial', 'Typewriter'] as const;
export type Kind = (typeof kinds)[number];
export type Block = {
    id: string;
    kind: Kind;
    label: string;
    title: string;
    body: string;
    button: string;
    link: string;
    image: string;
    alt: string;
    rows: string;
    layout: 'Cover' | 'Split' | 'Inset';
    color: 'Paper' | 'Ink' | 'Accent';
    align: 'Left' | 'Center';
    size: number;
    space: number;
    focus: number;
};
export type Asset = { id: string; name: string; src: string };
export type Page = {
    format: 'ffweb-1';
    name: string;
    prompt: string;
    paper: string;
    ink: string;
    accent: string;
    font: (typeof fonts)[number];
    radius: number;
    sections: Block[];
    assets: Asset[];
};
export const photos: Asset[] = Object.entries({
    tide: ['Surfer riding a wave', 'The lineup', 'Surf from above'],
    dance: ['In the studio', 'Dancer in motion', 'The rehearsal'],
    eclipse: ['Sun and moon', 'Earth from space', 'The eclipse'],
    launch: ['Calendar overview', 'Week view', 'App preview'],
    carry: ['Creator portrait', 'Orange pouch', 'Everyday bag'],
}).flatMap(([set, names]) =>
    names.map((name, i) => ({ id: set + i, name, src: `/studio/media/${set}-${i}.webp` })),
);
export const examples = [
    [
        'Surf school',
        'A bold website for “Breakline”, a surf school in Lagos. Include private lessons and a group option.',
    ],
    [
        'Portfolio',
        'An editorial portfolio for “Mira Vale”, a contemporary dancer. Include a gallery and contact.',
    ],
    [
        'Product',
        'A warm orange product page for “Pocket”, an everyday carry pouch. Include an FAQ.',
    ],
    [
        'Software',
        'A minimal landing page for “Fold”, a calendar app. Include features and questions.',
    ],
    [
        'Event',
        'A dark event website for “Umbra”, an eclipse watch party. Include a schedule and contact.',
    ],
] as const;

export function section(kind: Kind, data: Partial<Block> = {}): Block {
    const labels: Record<Kind, string> = {
        Hero: 'Welcome',
        Story: 'About',
        List: 'Services',
        Gallery: 'Gallery',
        FAQ: 'FAQ',
        Contact: 'Contact',
    };
    const titles: Record<Kind, string> = {
        Hero: 'A new beginning.',
        Story: 'Our story',
        List: 'What we offer',
        Gallery: 'Selected work',
        FAQ: 'Common questions',
        Contact: 'Get in touch.',
    };
    return {
        id: crypto.randomUUID(),
        kind,
        label: labels[kind],
        title: titles[kind],
        body: '',
        button: kind === 'Hero' ? 'Explore' : kind === 'Contact' ? 'Email us' : '',
        link: kind === 'Contact' ? 'mailto:hello@example.com' : '#next',
        image: '',
        alt: '',
        rows:
            kind === 'List'
                ? 'Consultation | Share your goals.\nDesign | See the first concept.\nDelivery | Get the finished work.'
                : kind === 'FAQ'
                  ? 'How do I get started? | Send us a brief introduction.\nWhere can I ask a question? | Use the contact link below.'
                  : '',
        layout: kind === 'Hero' ? 'Cover' : 'Split',
        color: kind === 'Contact' ? 'Accent' : 'Paper',
        align: 'Left',
        size: kind === 'Hero' ? 102 : 58,
        space: kind === 'Hero' ? 88 : 70,
        focus: 50,
        ...data,
    };
}
type Kit = {
    match: RegExp;
    name: string;
    label: string;
    title: string;
    intro: string;
    action: string;
    about: string;
    story: string;
    list: string;
    rows: string;
    media: string;
    accent: string;
    paper: string;
    ink: string;
    serif?: boolean;
};
const kits: Kit[] = [
    {
        match: /surf|beach|coast|ocean|waves?\b/i,
        name: 'Breakline',
        label: 'Surf school',
        title: 'Find your\nfirst wave.',
        intro: 'Small groups, long boards and patient coaching. Meet us at the water’s edge.',
        action: 'Explore lessons',
        about: 'Learning starts on land.',
        story: 'Get a feel for the board on the sand. Then follow your coach into the shallows and catch a little white water.',
        list: 'Choose a session',
        rows: 'First wave | Learn to paddle, stand and fall safely.\nCrew session | Bring friends and share a coach.\nOne to one | Work on your timing with a private lesson.',
        media: 'tide',
        accent: '#effd73',
        paper: '#f6f5ea',
        ink: '#10272a',
    },
    {
        match: /danc|ballet|choreogra|rehearsal/i,
        name: 'Mira Vale',
        label: 'Dance portfolio',
        title: 'Studies in\nmotion.',
        intro: 'An independent practice in contemporary dance, choreography and film.',
        action: 'Selected work',
        about: 'Between stage and camera.',
        story: 'My work begins in the rehearsal room. A gesture grows into a phrase, then a piece for a live audience or the lens.',
        list: 'Practice',
        rows: 'Performance | Solo and ensemble work.\nChoreography | Movement for stage and screen.\nWorkshops | Classes for small groups.',
        media: 'dance',
        accent: '#fed2b9',
        paper: '#f6f1eb',
        ink: '#231e1a',
        serif: true,
    },
    {
        match: /pouch|bags?\b|accessor|everyday carry/i,
        name: 'Pocket',
        label: 'Everyday carry',
        title: 'Small things\nin one place.',
        intro: 'One easy-to-spot pouch for the things you reach for all day.',
        action: 'See the details',
        about: 'Easy to spot. Easy to grab.',
        story: 'An orange flash against a dark lining. Find your keys without turning your bag upside down.',
        list: 'Inside the pouch',
        rows: 'Your keys | Give them a home after you lock up.\nEarbuds | A little room for the case.\nThe extras | Keep a lip balm or a transit pass close.',
        media: 'carry',
        accent: '#ff773f',
        paper: '#fff8f0',
        ink: '#2f1f13',
    },
    {
        match: /software|calendar|saas|\bapp\b|scheduler/i,
        name: 'Fold',
        label: 'Calendar app',
        title: 'Make room\nfor focus.',
        intro: 'Move meetings, spot an opening and protect the time you need to think.',
        action: 'Explore features',
        about: 'The week at a glance.',
        story: 'See where the busy hours cluster. Move one meeting to open up a clear afternoon.',
        list: 'How it works',
        rows: 'See the week | Read your schedule in a single view.\nMove a meeting | Drag an event to another time.\nSave a gap | Give deep work its own place.',
        media: 'launch',
        accent: '#c0adff',
        paper: '#fbfaff',
        ink: '#1b172b',
    },
    {
        match: /eclipse|space|stars|planet|astronom/i,
        name: 'Umbra',
        label: 'Eclipse gathering',
        title: 'When day\nturns to night.',
        intro: 'Join us for a guided look at the moon’s shadow from a patch of open sky.',
        action: 'View schedule',
        about: 'A moment in the shade.',
        story: 'Listen to a live introduction to the eclipse, then follow the changing light together.',
        list: 'Schedule',
        rows: 'Arrival | Meet the guides at the welcome desk.\nTalk | Follow a model of the sun, moon and Earth.\nViewing | Watch the live projection together.',
        media: 'eclipse',
        accent: '#fda770',
        paper: '#11121a',
        ink: '#f5f2ee',
    },
];
function titleCase(s: string) {
    return s.replace(/\b\w/g, (l) => l.toUpperCase());
}
const clean = (s: string) => s.replace(/^[\s“”"]+|[\s“”".!?]+$/g, '').trim();
function subject(text: string) {
    const line = (text.split(/(?:\bfor\s+(?:a |an |the )?|\babout\s+)/i).at(-1) || text).replace(
        /^(?:make|build|create|design|give me|a|an)\s+/gi,
        '',
    );
    return clean(
        line
            .split(/[,.;!\n]|\s+(?:called|named|with|in|featuring|that|and include)\s+/i)[0]
            .replace(
                /\b(?:a|an|one-page|landing page|website|site|homepage|page|modern|bold|minimal|dark|light)\b/gi,
                '',
            )
            .replace(/\s+/g, ' '),
    ).slice(0, 65);
}
function generic(text: string, topic: string): Omit<Kit, 'match'> {
    const food = /cafe|café|bak|restaurant|coffee|pizza|kitchen/i.test(text);
    const portfolio = /portfolio|photograph|designer|architect|studio|creative|artist/i.test(text);
    const event = /event|party|conference|festival|concert|workshop/i.test(text);
    const shop = /shop|store|product|launch|fashion|clothing|jewelry/i.test(text);
    const name = titleCase(topic || 'New Studio');
    const label = food
        ? 'Menu'
        : event
          ? 'Program'
          : shop
            ? 'Collection'
            : portfolio
              ? 'Portfolio'
              : 'Services';
    const rows = food
        ? 'Morning | Fresh from the kitchen.\nLunch | A changing selection of seasonal plates.\nDrinks | Something to sip alongside your order.'
        : event
          ? 'Doors open | Find your way around the venue.\nMain session | Join us for the featured program.\nAfterwards | Stay to meet the people behind the event.'
          : shop
            ? 'New arrivals | Browse the latest pieces.\nEssentials | Explore the core collection.\nPersonal orders | Contact us with a special request.'
            : portfolio
              ? 'Selected projects | A closer look at recent work.\nProcess | Early sketches and studies.\nCommissions | A space for new collaborations.'
              : 'First conversation | Tell us what you have in mind.\nProposal | Review the options and timing.\nNext steps | Set a start date together.';
    return {
        name,
        label,
        title: name,
        intro: food
            ? 'Come by for a bite. Stay for the conversation.'
            : event
              ? 'Join us for a day together.'
              : shop
                ? 'Explore the latest collection.'
                : portfolio
                  ? 'Selected work and commissions.'
                  : 'Bring us your next project.',
        action: 'Explore ' + label.toLowerCase(),
        about: food
            ? 'Around our table.'
            : event
              ? 'Plan your visit.'
              : shop
                ? 'Find your piece.'
                : 'About us',
        story: food
            ? 'Ask about today’s specials, our ingredients or the best time to visit.'
            : event
              ? 'Get in touch for the venue details, access information and the latest schedule.'
              : shop
                ? 'Get in touch for details about materials, availability and ordering.'
                : 'We start with a conversation about what you need, what you like and where you want to go next.',
        list: label,
        rows,
        media: '',
        accent: food ? '#ffb278' : '#d7ec76',
        paper: '#f8f4ec',
        ink: '#22221d',
        serif: food || portfolio,
    };
}

export function fromPrompt(raw: string): Page {
    const prompt = raw.trim().slice(0, 1400);
    if (!prompt) throw Error('Describe the site you want to make.');
    const topic = subject(prompt);
    const brand =
        prompt.match(
            /(?:called|named|brand(?: name)?[: ])\s*["“']?([^"”'.,;!\n]{1,64}?)(?=\s+(?:in|with|featuring|that|and)\b|["”'.,;!\n]|$)/i,
        )?.[1] || prompt.match(/[“"]([^"”]{1,64})["”]/)?.[1];
    const kit = kits.find((k) => k.match.test(prompt)) || generic(prompt, topic);
    const named =
        brand ||
        (!kit.media ||
        (!/\b(surf|dance|school|portfolio|pouch|calendar|eclipse|app|bag)\b/i.test(topic) && topic)
            ? topic
            : kit.name);
    const name = clean(named || kit.name).slice(0, 80) || kit.name;
    const place = prompt.match(/\bin\s+([A-Z][\p{L}'-]+(?: [A-Z][\p{L}'-]+){0,3})/u)?.[1];
    const category = kit.media
        ? kit.label
        : topic && topic.toLowerCase() !== name.toLowerCase()
          ? topic
          : kit.label;
    const media = (i: number) => (kit.media ? kit.media + i : '');
    const pick = (i: number) => ({
        image: media(i),
        alt: photos.find((p) => p.id === media(i))?.name || '',
    });
    const hero = section('Hero', {
        label: [category, place].filter(Boolean).join('  /  ').slice(0, 100),
        title: kit.media ? kit.title : name,
        body: kit.intro,
        button:
            prompt.match(/(?:cta|button)\s*(?:says|called|:)?\s*["“]([^"”]{1,65})/i)?.[1] ||
            kit.action,
        link: '#list',
        ...pick(kit.media === 'carry' ? 1 : 0),
        layout: /split|pouch|calendar|app\b/i.test(prompt) ? 'Split' : 'Cover',
        color: 'Ink',
    });
    const story = section('Story', {
        title: kit.about,
        body: kit.story,
        ...pick(kit.media === 'carry' ? 0 : 1),
    });
    const list = section('List', {
        title: kit.list,
        rows: kit.rows,
        label: kit.label,
        color: 'Ink',
    });
    const email =
        prompt.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i)?.[0]?.slice(0, 100) || 'hello@example.com';
    const contact = section('Contact', {
        title: kit.media === 'tide' ? 'Meet us on the beach.' : 'Get in touch.',
        button: email,
        link: 'mailto:' + email,
    });
    const sections = [hero, story, list];
    if (/gallery|portfolio|photographs|photos/i.test(prompt))
        sections.splice(2, 0, section('Gallery', { ...pick(2), title: 'Selected work' }));
    if (/faq|questions/i.test(prompt)) sections.push(section('FAQ'));
    if (!/no contact|without contact/i.test(prompt)) sections.push(contact);
    const colors: Record<string, string> = {
        red: '#ff665a',
        blue: '#8ac6ff',
        green: '#a4e37b',
        orange: '#ff8547',
        purple: '#ccb3ff',
        pink: '#ffbfdc',
        yellow: '#ffe569',
        teal: '#64e1cf',
        gold: '#ebbb53',
    };
    const shade = Object.keys(colors).find((key) =>
        new RegExp('\\b' + key + '\\b', 'i').test(prompt),
    );
    const dark = /\bdark\b|night mode|black background/i.test(prompt);
    return {
        format: 'ffweb-1',
        name,
        prompt,
        ink: dark ? '#f7f4ee' : kit.ink,
        paper: dark ? '#121317' : kit.paper,
        accent: prompt.match(/#[a-f0-9]{6}\b/i)?.[0] || (shade ? colors[shade] : kit.accent),
        font: /mono|typewriter/i.test(prompt)
            ? 'Typewriter'
            : /sans[- ]?serif/i.test(prompt)
              ? 'Modern'
              : kit.serif || /serif|editorial|elegant/i.test(prompt)
                ? 'Editorial'
                : 'Modern',
        radius: /square|sharp/i.test(prompt) ? 0 : 32,
        sections,
        assets: [],
    };
}

export function move(p: Page, id: string, at: number): Page {
    const start = p.sections.findIndex((b) => b.id === id);
    if (start < 0 || at < 0 || at >= p.sections.length || start === at) return p;
    const sections = [...p.sections];
    sections.splice(at, 0, ...sections.splice(start, 1));
    return { ...p, sections };
}
export function linkAllowed(value: string) {
    if (!value) return true;
    if (/[\s\u0000-\u001f<>\\]/.test(value)) return false;
    if (
        /^#[\w-]+$/.test(value) ||
        /^tel:\+?[\d()-]+$/.test(value) ||
        /^mailto:[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(value)
    )
        return true;
    try {
        const url = new URL(value);
        return /^https?:\/\//i.test(value) && !!url.hostname && !url.username && !url.password;
    } catch {
        return false;
    }
}
export function checkPage(input: unknown): Page {
    const p = input as Page;
    function check(ok: unknown): asserts ok {
        if (!ok) throw Error('This file is damaged or is not a supported Final Frame website.');
    }
    const string = (v: unknown, n = 2000) => typeof v === 'string' && v.length <= n;
    check(p && p.format === 'ffweb-1' && string(p.name, 80) && string(p.prompt, 1400));
    check(
        [p.paper, p.ink, p.accent].every((c) => typeof c === 'string' && /^#[\da-f]{6}$/i.test(c)),
    );
    check(fonts.includes(p.font) && Number.isFinite(p.radius) && p.radius >= 0 && p.radius <= 50);
    check(
        Array.isArray(p.assets) &&
            p.assets.length <= 32 &&
            Array.isArray(p.sections) &&
            p.sections.length > 0 &&
            p.sections.length <= 24,
    );
    const keys = new Set(photos.map((a) => a.id));
    for (const a of p.assets) {
        check(
            a &&
                string(a.name, 200) &&
                string(a.id, 80) &&
                /^asset-[a-z0-9-]+$/.test(a.id) &&
                !keys.has(a.id),
        );
        check(
            string(a.src, 6000000) &&
                /^data:image\/(?:jpeg|png|webp);base64,[a-zA-Z0-9+/]+={0,2}$/.test(a.src),
        );
        keys.add(a.id);
    }
    const ids = new Set<string>();
    for (const b of p.sections) {
        check(b && string(b.id, 80) && /^[a-z0-9-]+$/.test(b.id) && !ids.has(b.id));
        ids.add(b.id);
        check(
            kinds.includes(b.kind) &&
                string(b.label, 100) &&
                string(b.title, 240) &&
                string(b.body, 1500) &&
                string(b.button, 100) &&
                string(b.link, 400) &&
                string(b.rows, 2400) &&
                string(b.alt, 180),
        );
        check(
            string(b.image, 80) &&
                (!b.image || keys.has(b.image)) &&
                ['Cover', 'Split', 'Inset'].includes(b.layout) &&
                ['Paper', 'Ink', 'Accent'].includes(b.color) &&
                ['Left', 'Center'].includes(b.align),
        );
        check(
            [b.size, b.space, b.focus].every((v) => Number.isFinite(v) && v >= 0 && v <= 150) &&
                b.focus <= 100 &&
                b.size >= 24,
        );
    }
    return p;
}
export function sceneScript(p: Page) {
    return p.sections
        .map(
            (b) =>
                [b.title, b.body, b.rows.replace(/\s*\|\s*/g, '. ')]
                    .filter(Boolean)
                    .join('. ')
                    .replace(/\s+/g, ' ')
                    .replace(/([.?!])\./g, '$1')
                    .trim()
                    .slice(0, 950) ||
                b.label.replace(/\s+/g, ' ').trim() ||
                b.kind,
        )
        .join('\n');
}
