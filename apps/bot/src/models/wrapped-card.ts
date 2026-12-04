import puppeteer from "puppeteer";
import type {GuildWrapped, UserWrapped, WrappedPersona, WrappedStat} from "@gandhi/core/services/wrapped";

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const HOUR = 60 * 60 * 1000;

export const PERSONAS: Record<WrappedPersona, { title: string; emoji: string; blurb: string }> = {
    star: {title: 'The Star', emoji: '🎥', blurb: 'Camera on, always ready for the close-up.'},
    streamer: {title: 'The Streamer', emoji: '🖥️', blurb: 'If it happened, you shared your screen.'},
    listener: {title: 'The Silent Listener', emoji: '🤫', blurb: 'Always there, rarely on the mic.'},
    hermit: {title: 'The Hermit', emoji: '🎧', blurb: 'Present in spirit, deafened in body.'},
    weekend_warrior: {title: 'The Weekend Warrior', emoji: '⚔️', blurb: 'Saturdays and Sundays belong to you.'},
    night_owl_marathoner: {title: 'The Marathoner', emoji: '🏃', blurb: 'Your record day lasted longer than most nights.'},
    regular: {title: 'The Regular', emoji: '📅', blurb: 'Showing up day after day.'},
    chatterbox: {title: 'The Chatterbox', emoji: '💬', blurb: 'Here for the good conversations.'},
};

const STAT_LABELS: Record<WrappedStat, string> = {
    time_muted: 'Muted',
    time_deafened: 'Deafened',
    time_screen_sharing: 'Screen sharing',
    time_camera: 'Camera',
};

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]!));
const hours = (ms: number) => Math.round(ms / HOUR).toLocaleString('en-US');
const pct = (v: number) => `${Math.round(v * 100)}%`;
const dayLabel = (ts: number) => new Date(ts).toLocaleDateString('en-US', {month: 'long', day: 'numeric', timeZone: 'UTC'});
const yoy = (v: number | null) => v === null ? '' : `<div class="yoy">${v >= 0 ? '▲' : '▼'} ${pct(Math.abs(v))} vs last year</div>`;

function bars(months: number[]): string {
    const max = Math.max(...months, 1);
    return `<div class="bars">${months.map((m, i) =>
        `<div class="bar"><div style="height:${Math.max(2, (m / max) * 100)}%"></div><span>${MONTHS[i][0]}</span></div>`).join('')}</div>`;
}

const STYLE = `
*{box-sizing:border-box;margin:0}
body{width:1080px;height:1350px;font-family:"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#fff;
background:radial-gradient(circle at 15% 10%,#ff4fa3 0,transparent 45%),radial-gradient(circle at 90% 90%,#5865f2 0,transparent 50%),#14101f;
padding:72px;display:flex;flex-direction:column;gap:36px}
.head{display:flex;align-items:center;gap:24px}
.head img{width:96px;height:96px;border-radius:50%;border:4px solid #fff3}
.kicker{font-size:30px;opacity:.75;letter-spacing:2px;text-transform:uppercase}
.name{font-size:44px;font-weight:700}
.big{font-size:150px;font-weight:900;line-height:1}
.big small{font-size:48px;font-weight:600;opacity:.8}
.yoy{font-size:30px;opacity:.85;margin-top:8px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:24px}
.card{background:#ffffff14;border-radius:28px;padding:28px}
.card .l{font-size:24px;opacity:.7;text-transform:uppercase;letter-spacing:1px}
.card .v{font-size:44px;font-weight:800;margin-top:6px}
.persona{background:linear-gradient(90deg,#ff4fa3,#5865f2);border-radius:28px;padding:32px}
.persona .v{font-size:56px;font-weight:900}
.persona .b{font-size:28px;opacity:.9;margin-top:6px}
.bars{display:flex;gap:12px;height:170px;align-items:flex-end}
.bar{flex:1;height:100%;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:8px}
.bar div{width:100%;background:#fff;border-radius:8px 8px 4px 4px;opacity:.85}
.bar span{font-size:20px;opacity:.6}
ol{font-size:34px;line-height:1.6;padding-left:44px}
.foot{margin-top:auto;font-size:26px;opacity:.6}`;

function page(body: string): string {
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${STYLE}</style></head><body>${body}<div class="foot">Gandhi Wrapped</div></body></html>`;
}

export function userWrappedHtml(w: UserWrapped, name: string, avatar: string | null, guildName: string): string {
    const persona = PERSONAS[w.persona];
    const topState = (Object.entries(w.breakdown) as [WrappedStat, number][]).sort((a, b) => b[1] - a[1])[0];
    return page(`
<div class="head">${avatar ? `<img src="${esc(avatar)}">` : ''}<div><div class="kicker">${w.year} Wrapped · ${esc(guildName)}</div><div class="name">${esc(name)}</div></div></div>
<div><div class="big">${hours(w.totalConnected)}<small> hours in voice</small></div>${yoy(w.vsPreviousYear)}</div>
<div class="persona"><div class="v">${persona.emoji} ${persona.title}</div><div class="b">${persona.blurb}</div></div>
<div class="grid">
  <div class="card"><div class="l">Top month</div><div class="v">${w.topMonth ? MONTHS[w.topMonth - 1] : '—'}</div></div>
  <div class="card"><div class="l">Favourite day</div><div class="v">${w.topWeekday !== null ? WEEKDAYS[w.topWeekday] : '—'}</div></div>
  <div class="card"><div class="l">Record day</div><div class="v">${w.recordDay ? `${hours(w.recordDay.time)}h · ${dayLabel(w.recordDay.day)}` : '—'}</div></div>
  <div class="card"><div class="l">Longest streak</div><div class="v">${w.longestStreak} days</div></div>
  ${w.servers ? `<div class="card"><div class="l">Servers</div><div class="v">${w.servers.length}</div></div>`
    : `<div class="card"><div class="l">Server rank</div><div class="v">${w.rank ? `#${w.rank} / ${w.memberCount}` : '—'}</div></div>`}
  <div class="card"><div class="l">${topState && topState[1] > 0 ? STAT_LABELS[topState[0]] : 'Active days'}</div><div class="v">${topState && topState[1] > 0 ? pct(topState[1]) : w.activeDays}</div></div>
</div>
${bars(w.months)}`);
}

export function guildWrappedHtml(w: GuildWrapped, names: Map<string, string>, guildName: string, guildIcon: string | null): string {
    const name = (id: string) => esc(names.get(id) ?? 'Unknown');
    return page(`
<div class="head">${guildIcon ? `<img src="${esc(guildIcon)}">` : ''}<div><div class="kicker">${w.year} Server Wrapped</div><div class="name">${esc(guildName)}</div></div></div>
<div><div class="big">${hours(w.totalConnected)}<small> hours together</small></div>${yoy(w.vsPreviousYear)}</div>
<div class="grid">
  <div class="card"><div class="l">Active members</div><div class="v">${w.activeMembers}</div></div>
  <div class="card"><div class="l">Top month</div><div class="v">${w.topMonth ? MONTHS[w.topMonth - 1] : '—'}</div></div>
  <div class="card"><div class="l">Busiest day</div><div class="v">${w.busiestDay ? dayLabel(w.busiestDay.day) : '—'}</div></div>
  <div class="card"><div class="l">Camera champion</div><div class="v">${w.champions.time_camera ? name(w.champions.time_camera.userId) : '—'}</div></div>
</div>
<div class="card"><div class="l">Top voices</div><ol>${w.top.map(m => `<li>${name(m.userId)} — ${hours(m.value)}h</li>`).join('')}</ol></div>
${bars(w.months)}`);
}

/** Renders a 1080x1350 PNG card from inline HTML (no external resources besides avatars). */
export async function renderCard(html: string): Promise<Buffer> {
    const browser = await puppeteer.launch({args: ['--no-sandbox', '--disable-setuid-sandbox']});
    try {
        const page = await browser.newPage();
        await page.setViewport({width: 1080, height: 1350});
        await page.setContent(html, {waitUntil: 'load', timeout: 15000});
        return Buffer.from(await page.screenshot({type: 'png'}));
    } finally {
        await browser.close();
    }
}
