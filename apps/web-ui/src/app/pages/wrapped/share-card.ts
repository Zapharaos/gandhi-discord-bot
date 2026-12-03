/**
 * Draws the shareable Wrapped recap card on a canvas (no dependency, no
 * cross-origin images) and shares it via the Web Share API, or downloads it.
 */
export interface RecapKpi {
  label: string;
  value: string;
}

export interface RecapCard {
  kicker: string; // e.g. "Gandhi Wrapped 2026"
  title: string; // user or server name
  heroValue: string; // "3 887"
  heroLabel: string; // "hours in voice"
  badge?: string; // persona, e.g. "🏃 The Marathoner"
  kpis: RecapKpi[]; // up to 6
  footer: string; // site url
}

const W = 1080;
const H = 1350;

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, size: number, weight: number): void {
  let s = size;
  do {
    ctx.font = `${weight} ${s}px system-ui, "Segoe UI", Roboto, sans-serif`;
    s -= 2;
  } while (ctx.measureText(text).width > maxWidth && s > 12);
}

export function drawRecapCard(card: RecapCard): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // Background
  ctx.fillStyle = '#14101f';
  ctx.fillRect(0, 0, W, H);
  const glow = (x: number, y: number, r: number, color: string) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'transparent');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  };
  glow(160, 140, 650, '#ff4fa3cc');
  glow(980, 1260, 750, '#5865f2cc');

  const pad = 80;
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'top';

  ctx.globalAlpha = 0.75;
  ctx.font = '600 30px system-ui, "Segoe UI", Roboto, sans-serif';
  ctx.fillText(card.kicker.toUpperCase(), pad, pad);
  ctx.globalAlpha = 1;
  fitText(ctx, card.title, W - 2 * pad, 56, 800);
  ctx.fillText(card.title, pad, pad + 48);

  // Hero
  fitText(ctx, card.heroValue, W - 2 * pad, 200, 900);
  ctx.fillText(card.heroValue, pad, 250);
  ctx.font = '600 44px system-ui, "Segoe UI", Roboto, sans-serif';
  ctx.globalAlpha = 0.85;
  ctx.fillText(card.heroLabel, pad, 460);
  ctx.globalAlpha = 1;

  let y = 550;
  if (card.badge) {
    const grad = ctx.createLinearGradient(pad, 0, W - pad, 0);
    grad.addColorStop(0, '#ff4fa3');
    grad.addColorStop(1, '#5865f2');
    ctx.fillStyle = grad;
    roundRect(ctx, pad, y, W - 2 * pad, 120, 32);
    ctx.fillStyle = '#ffffff';
    fitText(ctx, card.badge, W - 2 * pad - 64, 52, 800);
    ctx.fillText(card.badge, pad + 32, y + 32);
    y += 160;
  }

  // KPI grid (2 columns)
  const gap = 24;
  const cw = (W - 2 * pad - gap) / 2;
  const ch = 150;
  card.kpis.slice(0, 6).forEach((k, i) => {
    const x = pad + (i % 2) * (cw + gap);
    const yy = y + Math.floor(i / 2) * (ch + gap);
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    roundRect(ctx, x, yy, cw, ch, 28);
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.7;
    ctx.font = '600 24px system-ui, "Segoe UI", Roboto, sans-serif';
    ctx.fillText(k.label.toUpperCase(), x + 28, yy + 28);
    ctx.globalAlpha = 1;
    fitText(ctx, k.value, cw - 56, 46, 800);
    ctx.fillText(k.value, x + 28, yy + 70);
  });

  ctx.globalAlpha = 0.6;
  ctx.font = '500 26px system-ui, "Segoe UI", Roboto, sans-serif';
  ctx.fillText(card.footer, pad, H - pad - 26);
  ctx.globalAlpha = 1;
  return canvas;
}

function toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'),
  );
}

/** Native share sheet when files can be shared (mobile), otherwise a PNG download. Returns 'shared' | 'downloaded'. */
export async function shareRecapCard(card: RecapCard, fileName: string, text: string): Promise<'shared' | 'downloaded'> {
  const blob = await toBlob(drawRecapCard(card));
  const file = new File([blob], fileName, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text });
      return 'shared';
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return 'shared';
    }
  }
  downloadRecapCard(blob, fileName);
  return 'downloaded';
}

export function downloadRecapCard(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadCard(card: RecapCard, fileName: string): Promise<void> {
  downloadRecapCard(await toBlob(drawRecapCard(card)), fileName);
}
