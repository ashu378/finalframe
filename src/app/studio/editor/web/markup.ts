import { checkPage, linkAllowed, photos, type Page, type Block } from './site';

const css = `
*{box-sizing:border-box;min-width:0}
html{scroll-behavior:smooth}
body{margin:0;display:flow-root;color:var(--ink);background:var(--paper);font:normal 18px/1.55 Arial,sans-serif;overflow-wrap:anywhere}
a{color:inherit;text-decoration:none}
a:hover{text-decoration:underline;text-underline-offset:4px}
a:focus-visible,summary:focus-visible{outline:3px solid currentColor;outline-offset:5px}
nav,footer,.wide{display:flex;align-items:center;justify-content:space-between;gap:24px}
nav,footer{padding:24px 6%;font-size:15px;position:relative;z-index:2}
nav.over{position:absolute;inset:0 0 auto;color:white}
nav .links{display:flex;align-items:center;gap:clamp(16px,3vw,44px)}
nav .links a:last-child{border:1px solid;padding:.6em 1.3em;border-radius:var(--curve)}
.brand{display:inline-flex;align-items:center;gap:9px;font:700 clamp(23px,2.25vw,34px)/1 var(--display);letter-spacing:-.055em}
.brand svg{width:1.27em;flex:none}
section{position:relative;isolation:isolate;background:var(--bg);color:var(--fg);padding:var(--pad) 6%}
section.center{text-align:center}
.center .copy,.center .lead{margin-inline:auto}
h1,h2,h3,p,figure{margin:0}
h1,h2{font:var(--weight) clamp(calc(var(--size)*.48px),calc(var(--size)*.08vw),calc(var(--size)*1.12px))/1.01 var(--display);letter-spacing:var(--tracking);text-wrap:balance;white-space:pre-line}
h2{line-height:1.04}
.label{font:600 12px/1.3 Arial,sans-serif;letter-spacing:.16em;text-transform:uppercase;margin-bottom:1.75em;display:inline-flex;gap:13px;align-items:center}
.label:before{content:'';height:2px;width:32px;background:currentColor}
.lead{max-width:46ch;font-size:clamp(17px,1.55vw,23px);white-space:pre-line;margin-top:1.35em}
.action{display:inline-flex;align-items:center;gap:2em;justify-content:space-between;margin-top:2.2em;padding:1em 1.5em;font:600 16px/1.2 Arial,sans-serif;background:var(--button);color:var(--text);border-radius:var(--curve);max-width:100%;text-align:left;transition:transform .2s}
.action:hover{text-decoration:none;transform:translateY(-3px)}
.action:after{content:'↗';font-size:1.3em;font-weight:400}
figure{position:relative;overflow:hidden}
figure img{width:100%;height:100%;display:block;object-fit:cover;position:absolute;inset:0;object-position:50% var(--focus)}
.hero{min-height:clamp(590px,56vw,860px);display:flex;flex-direction:column;justify-content:center}
.hero .lead{max-width:36ch}
.hero:first-of-type.cover{padding-top:calc(var(--pad) + 100px)}
.cover figure{position:absolute;inset:0;z-index:-1}
.cover figure:after{content:'';position:absolute;inset:0;background:linear-gradient(90deg,rgba(0,10,20,.67),rgba(0,0,0,.05) 89%),linear-gradient(180deg,rgba(0,0,0,.29),transparent 36%)}
.cover.center figure:after{background:rgba(0,0,0,.42)}
.cover .copy{max-width:73%}
.cover{color:white}
.split{display:grid;grid-template-columns:1fr 1fr;align-items:center;gap:6%}
.split figure{height:clamp(350px,34vw,720px);border-radius:calc(var(--curve)*.42)}
.split.hero figure{order:1;height:clamp(440px,42vw,800px)}
.inset figure,.gallery figure{height:clamp(300px,44vw,720px);border-radius:calc(var(--curve)*.42);margin-top:42px}
.inset,.gallery{display:flex;flex-direction:column-reverse;justify-content:center}
.inset .copy,.gallery .copy{width:100%}
.poster{position:absolute;inset:0;overflow:hidden;background:var(--accent);color:var(--accent-ink);display:grid;place-items:center;font:700 clamp(160px,26vw,500px)/1 var(--display)}
.poster:before,.poster:after{content:'';position:absolute;width:65%;aspect-ratio:1;border:1px solid;border-radius:50%;transform:scaleX(.54) rotate(33deg);box-shadow:0 0 0 18px var(--accent),0 0 0 19px,0 0 0 37px var(--accent),0 0 0 38px,0 0 0 56px var(--accent),0 0 0 57px,0 0 0 75px var(--accent),0 0 0 76px}
.poster:after{transform:scaleY(.54) rotate(-33deg)}
.poster span{z-index:1}
.cover .poster{justify-items:end;padding-right:10%}
.cover .poster:before,.cover .poster:after{right:-10%}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:42px;margin-top:54px}
.item{border-top:1px solid currentColor;padding-top:20px}
.item small{display:block;font-size:13px;letter-spacing:.12em;font-weight:bold;opacity:.78;margin-bottom:42px}
h3,summary{font:var(--weight) clamp(22px,2.4vw,42px)/1.1 var(--display);letter-spacing:-.035em}
.item p,details p{margin-top:1em;max-width:43ch;opacity:.86}
.faq{display:grid;grid-template-columns:1fr 1.4fr;gap:5%}
details{border-top:1px solid;padding-block:24px}
summary{font-size:clamp(20px,1.7vw,26px);cursor:pointer}
footer{font-size:14px;border-top:1px solid color-mix(in srgb,currentColor 22%,transparent)}
footer a{font-weight:600}
@media(max-width:740px){
 nav,footer{padding-block:20px}
 nav .links a:not(:last-child){display:none}
 nav .links a:last-child{font-size:13px;padding:.55em .8em}
 .brand{font-size:22px}
 .hero{min-height:560px}
 .hero:first-of-type.cover{padding-top:120px}
 .cover .copy{max-width:none}
 h1,h2{font-size:clamp(24px,calc(var(--size)*.142vw),calc(var(--size)*.73px))}
 .hero .lead{max-width:31ch}
 .grid,.split,.faq{grid-template-columns:1fr;gap:30px}
 .grid{margin-top:30px}
 .item small{margin-bottom:20px}
 .split figure,.split.hero figure{height:78vw}
 .split:not(.hero) figure{order:1}
 .label{font-size:11px}
 .wide{display:block}
 .action{margin-top:1.7em}
 section{padding-block:calc(var(--pad)*.72)}
 .cover figure:after{background:linear-gradient(180deg,rgba(0,0,0,.44),rgba(0,0,0,.52))}
}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}.action{transition:none}}
`;

function escape(value: string) {
    return value
        .replaceAll('&', '&amp;')
        .replaceAll('"', '&quot;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll("'", '&#39;');
}
function contrast(hex: string) {
    const [r, g, b] = [1, 3, 5].map((i) => {
        const v = parseInt(hex.slice(i, i + 2), 16) / 255;
        return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return r * 0.2126 + g * 0.7152 + b * 0.0722 > 0.179 ? '#111111' : '#ffffff';
}

function homeLink(p: Page, link: string, i: number) {
    if (!linkAllowed(link)) return '';
    if (link === '#next') return p.sections[i + 1] ? '#s-' + p.sections[i + 1].id : '#top';
    if (link === '#list' || link === '#contact') {
        const kind = link === '#list' ? 'List' : 'Contact';
        const target = p.sections.find((b) => b.kind === kind) ?? p.sections[i + 1];
        return target ? '#s-' + target.id : '#top';
    }
    return link;
}
function layout(b: Block) {
    return b.kind === 'Hero' || b.kind === 'Story'
        ? b.image || b.kind === 'Hero'
            ? b.layout.toLowerCase()
            : ''
        : b.kind.toLowerCase();
}

/** The preview and downloaded document share one restricted vocabulary. Only
 * editor mode adds hit targets. There is no page script or HTML input. */
export function markup(
    input: Page,
    mode: 'edit' | 'preview' | 'export' = 'edit',
    embeds: Map<string, string> = new Map(),
) {
    const p = checkPage(input);
    const media = new Map([...photos, ...p.assets].map((a) => [a.id, a.src]));
    const accentInk = contrast(p.accent);
    const family =
        p.font === 'Modern'
            ? 'Arial,sans-serif'
            : p.font === 'Editorial'
              ? 'Georgia,serif'
              : 'Courier New,monospace';
    const editable = (name: string) => (mode === 'edit' ? ` data-field="${name}"` : '');
    const sections = p.sections
        .map((b, i) => {
            const heading = i === 0 ? 'h1' : 'h2';
            const bg = b.color === 'Paper' ? p.paper : b.color === 'Ink' ? p.ink : p.accent;
            const fg = b.color === 'Paper' ? p.ink : b.color === 'Ink' ? p.paper : accentInk;
            const button = b.color === 'Accent' ? p.ink : p.accent;
            const vars = `--bg:${bg};--fg:${fg};--button:${button};--text:${contrast(button)};--pad:${b.space}px;--size:${b.size};--focus:${b.focus}%`;
            const href = homeLink(p, b.link, i);
            const cta =
                b.button && href
                    ? `<a class="action" href="${escape(href)}" rel="noopener noreferrer"${editable('button')}>${escape(b.button)}</a>`
                    : '';
            const title = b.title
                ? `<${heading}${editable('title')}>${escape(b.title)}</${heading}>`
                : '';
            const head = `<div class="copy">${b.label ? `<div class="label"${editable('label')}>${escape(b.label)}</div>` : ''}${title}${b.body ? `<p class="lead"${editable('body')}>${escape(b.body)}</p>` : ''}${cta}</div>`;
            let figure = '';
            if (['Hero', 'Story', 'Gallery'].includes(b.kind) && (b.image || b.kind !== 'Story')) {
                const img = embeds.get(b.image) || media.get(b.image);
                if (
                    mode === 'export' &&
                    img &&
                    !/^data:image\/(?:png|jpeg|webp);base64,[a-zA-Z0-9+/]+=*$/.test(img)
                )
                    throw Error('Could not embed the selected photo.');
                figure = `<figure>${img ? `<img src="${escape(img)}" alt="${escape(b.alt)}">` : `<div class="poster" aria-hidden="true"><span>${escape(p.name.slice(0, 1))}</span></div>`}</figure>`;
            }
            const rows = b.rows
                .split('\n')
                .filter((x) => x.trim())
                .map((line, n) => {
                    const [name, ...more] = line.split('|');
                    const body = more.length ? `<p>${escape(more.join('|').trim())}</p>` : '';
                    return b.kind === 'FAQ'
                        ? `<details><summary>${escape(name.trim())}</summary>${body}</details>`
                        : `<article class="item"><small>${String(n + 1).padStart(2, '0')}</small><h3>${escape(name.trim())}</h3>${body}</article>`;
                })
                .join('');
            const items =
                b.kind === 'FAQ' || b.kind === 'List'
                    ? `<div class="${b.kind === 'List' ? 'grid' : 'questions'}">${rows}</div>`
                    : '';
            return `<section id="s-${b.id}" class="${b.kind.toLowerCase()} ${layout(b)} ${b.align === 'Center' ? 'center' : ''}" style="${vars}"${mode === 'edit' ? ` data-section="${b.id}"` : ''}>${figure}${head}${items}</section>`;
        })
        .join('\n');
    const nav = p.sections
        .slice(1)
        .filter((b) => b.label)
        .filter((_, i, a) => i < 2 || i === a.length - 1)
        .map((b) => `<a href="#s-${b.id}">${escape(b.label)}</a>`)
        .join('');
    const editing =
        mode === 'edit'
            ? `section{cursor:pointer}section:hover,section[data-selected]{outline:3px solid #a8d729;outline-offset:-3px}section[data-selected]{outline-width:4px} [data-field]{cursor:text} [data-field]:hover,[contenteditable]:focus{outline:2px solid #99d5ff;outline-offset:4px} [contenteditable]{white-space:pre-wrap}`
            : '';
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${mode === 'export' ? '' : "'self' "}data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${escape(p.name)}</title>
<style>:root{--paper:${p.paper};--ink:${p.ink};--accent:${p.accent};--accent-ink:${accentInk};--display:${family};--weight:${p.font === 'Modern' ? 700 : 400};--curve:${p.radius}px;--tracking:${p.font === 'Typewriter' ? -0.065 : -0.055}em}${css}${editing}</style></head>
<body id="top"><nav class="${layout(p.sections[0]) === 'cover' ? 'over' : ''}"><a class="brand" href="#top"><svg viewBox="0 0 42 32" fill="none" stroke="currentColor" stroke-width="3.8" aria-hidden="true"><path d="M2 14Q12 3 21 12T40 10M2 21Q12 10 21 19T40 17M2 28Q12 17 21 26T40 24"/></svg>${escape(p.name)}</a><div class="links">${nav}</div></nav>
<main>${sections}</main><footer><span>© ${escape(p.name)}</span><a href="#top">Back to top ↑</a></footer></body></html>`;
}
