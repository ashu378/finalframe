import type { Film } from './catalog';

type Ctx = CanvasRenderingContext2D;
type Visual = HTMLImageElement | HTMLCanvasElement | OffscreenCanvas;
const tau = Math.PI * 2;

function cover(ctx: Ctx, image: Visual, zoom: number, pan: number) {
    const { width, height } = ctx.canvas;
    const factor = Math.max(width / image.width, height / image.height) * zoom;
    const w = image.width * factor, h = image.height * factor;
    ctx.drawImage(image, (width - w) * pan, (height - h) * .43, w, h);
}
function circle(ctx: Ctx, x: number, y: number, r: number, fill: string) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, tau);
    ctx.fill();
}
function chart(ctx: Ctx, key: string, time: number, beat: number, accent: string) {
    const { width: w, height: h } = ctx.canvas;
    const s = Math.min(w, h), cy = h * .42;
    ctx.lineWidth = s * .003;
    if (['rings', 'wave', 'orbit'].includes(key)) {
        ctx.translate(w / 2, cy);
        const pulse = Math.exp(-((time / beat) % 1) * 4);
        for (let i = 0; i < 49; i++) {
            const k = i / 48;
            ctx.beginPath();
            ctx.strokeStyle = `hsla(${144 + k * 104 + time * 4},75%,${49 + k * 23}%,.78)`;
            for (let j = 0; j <= 160; j++) {
                const a = j / 160 * tau;
                const radius = s * (.06 + k * .35 + .022 * Math.sin(3*a+time*1.5 + k*8) + .018*pulse);
                let x = Math.cos(a) * radius, y = Math.sin(a) * radius * .83;
                if (key === 'wave') { x = (j/160-.5)*s*.92; y = s*((k-.5)*.52 + .08*Math.sin(a*2+time+k*5)); }
                if (key === 'orbit') { x *= Math.cos(k*2.3 + time*.4); y *= .94; }
                if (j === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            }
            ctx.stroke();
        }
        return;
    }
    if (['dots', 'path', 'ease'].includes(key)) {
        const x0 = w*.16, x1=w*.84;
        for (let i=0;i<=12;i++) {
            const p=i/12, u=key==='ease' ? .5-.5*Math.cos(Math.PI*p) : p;
            circle(ctx, x0+(x1-x0)*u, cy, s*.009, '#56635e');
        }
        const p=(1-Math.cos(time*Math.PI*.75))/2;
        if (key !== 'dots') {
            ctx.strokeStyle=accent; ctx.beginPath(); ctx.moveTo(x0,cy); ctx.lineTo(x0+(x1-x0)*p,cy); ctx.stroke();
        }
        circle(ctx, key==='dots'?x0:x0+(x1-x0)*p, cy, s*(.049+.005*Math.sin(time*4)), accent);
        ctx.fillStyle='#c0c9c6'; ctx.font=`500 ${s*.026}px monospace`;ctx.fillText('A',x0-s*.01,cy+s*.11);
        if(key!=='dots') ctx.fillText('B',x1-s*.01,cy+s*.11);
        return;
    }
    const cardW=Math.min(w*.76,s*.83), left=(w-cardW)/2, top=cy-s*.24;
    ctx.fillStyle='#f6f4ef'; ctx.beginPath();ctx.roundRect(left,top,cardW,s*.46,s*.033);ctx.fill();
    ctx.fillStyle='#253346';ctx.font=`bold ${s*.037}px sans-serif`;ctx.fillText('Pocket Day',left+s*.046,top+s*.076);
    const rows=['Review the brief','Make the first cut','Send the preview'];
    rows.forEach((word,i)=>{
        const y=top+s*(.15+i*.095);
        const chosen=key!=='tasks' && i===1;
        ctx.fillStyle=chosen?'#c4daf8':'#e4e8e8';ctx.beginPath();ctx.roundRect(left+s*.035,y-s*.041,cardW-s*.07,s*.077,s*.014);ctx.fill();
        circle(ctx,left+s*.077,y,s*.015,chosen?'#3779b5':'#abb3b7');
        ctx.fillStyle='#263746';ctx.font=`500 ${s*.025}px sans-serif`;ctx.fillText(word,left+s*.11,y+s*.009);
        if(chosen&&key==='done'){ctx.strokeStyle='#3779b5';ctx.beginPath();ctx.moveTo(left+s*.11,y);ctx.lineTo(left+s*.11+Math.min(1,time%5)*s*.23,y);ctx.stroke();}
    });
}
function lines(ctx: Ctx, text: string, maxWidth: number) {
    const result: string[] = [];
    let current = '';
    for (const word of text.split(/\s+/u)) {
        const next = current ? current+' '+word : word;
        if (current && ctx.measureText(next).width > maxWidth) { result.push(current); current=word; }
        else current=next;
    }
    if (current) result.push(current);
    return result;
}

export function drawShot(ctx: Ctx, film: Film, title: string, shot: number, t: number, visual?: Visual, personal=false) {
    const {width:w,height:h}=ctx.canvas, s=Math.min(w,h);
    const [heading,,asset]=film.shots[shot];
    const duration=film.seconds/film.shots.length, p=t/duration;
    const light=film.id==='folio-form'&&!personal, graphic=!asset.startsWith('/')&&!personal;
    ctx.save();
    ctx.fillStyle=light?'#eae8de':film.id==='pocket-day'?'#162535':'#10191b';ctx.fillRect(0,0,w,h);
    if (visual && asset.endsWith('atlas.jpg')&&!personal) {
        const frame=(Math.floor((shot*duration+t)*8)%36);
        const tile=visual.width/6;
        const size=Math.min(h*.74,w*.96)*(1+.035*Math.sin(t*.7));
        ctx.drawImage(visual,frame%6*tile,Math.floor(frame/6)*tile,tile,tile,(w-size)/2,h*.4-size/2,size,size);
    } else if (visual) {
        cover(ctx,visual,1.015+.08*p,.4+.15*p);
        const fade=ctx.createLinearGradient(0,h*.25,0,h);
        fade.addColorStop(0,'transparent');fade.addColorStop(.68,'rgba(9,14,16,.58)');fade.addColorStop(1,'rgba(9,14,16,.94)');
        ctx.fillStyle=fade;ctx.fillRect(0,0,w,h);
    } else if (graphic) { ctx.save();chart(ctx,asset,t+shot*duration,60/film.tempo,film.accent);ctx.restore(); }

    const left=w*.085, maxWidth=w*.82;
    const main=shot===0 ? title : heading;
    const formal=['first-light','slow-pour','clay-days','folio-form','last-delivery'].includes(film.id);
    let fontSize=Math.min(s*.097,w*.108);
    const setFont=()=>{ ctx.font=`${formal?'500':'700'} ${fontSize}px ${formal?'Georgia,serif':'Bricolage,system-ui,sans-serif'}`; };
    setFont();
    while (fontSize>s*.025 && (lines(ctx,main,maxWidth).length>2 || main.split(/\s+/).some(word=>ctx.measureText(word).width>maxWidth))) {fontSize*=.92;setFont();}
    const words=lines(ctx,main,maxWidth), bottom=h*.82;
    const enter=.95+.05*Math.min(1,t/.3);
    ctx.translate(0,(1-enter)*s*.3);
    ctx.fillStyle=light?'#242b27':'#fffaf1';
    words.forEach((line,i)=>ctx.fillText(line,left,bottom-(words.length-1-i)*fontSize*1.04));
    ctx.fillStyle=light?'#4a6542':film.accent;ctx.font=`600 ${Math.round(s*.022)}px Bricolage,sans-serif`;
    ctx.fillText((shot===0 ? film.category : title).toUpperCase(),left,bottom-words.length*fontSize*1.04-s*.012,maxWidth);
    ctx.restore();
}
