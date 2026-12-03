import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  HostListener,
  inject,
  input,
  signal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ApiService } from '@core/api/api.service';
import { GuildWrapped, UserWrapped, WrappedStat } from '@core/api/models';
import { MonthlyBarsComponent } from '@shared/monthly-bars/monthly-bars.component';

type Slide =
  | 'intro'
  | 'total'
  | 'month'
  | 'record'
  | 'streak'
  | 'breakdown'
  | 'persona'
  | 'rank'
  | 'top'
  | 'champions'
  | 'outro';

const SLIDE_MS = 6000;
const HOUR = 3_600_000;
const STATS: WrappedStat[] = ['time_camera', 'time_screen_sharing', 'time_muted', 'time_deafened'];

/**
 * Full-screen, story-style yearly recap (personal or server). Tap right/left or
 * use the arrow keys to navigate; slides auto-advance unless paused.
 */
@Component({
  selector: 'app-wrapped',
  standalone: true,
  imports: [TranslatePipe, RouterLink, MonthlyBarsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host { position: fixed; inset: 0; z-index: 50; display: block; }
      .bg { background:
        radial-gradient(circle at 15% 10%, var(--accent-a) 0, transparent 45%),
        radial-gradient(circle at 90% 90%, var(--accent-b) 0, transparent 50%), #14101f; transition: background 0.6s; }
      .slide { animation: pop 0.55s cubic-bezier(.2,.9,.3,1.2); }
      @keyframes pop { from { opacity: 0; transform: translateY(24px) scale(.97); } to { opacity: 1; transform: none; } }
      .fill { animation: fill linear forwards; }
      @keyframes fill { from { width: 0 } to { width: 100% } }
    `,
  ],
  template: `
    <div
      class="bg flex h-full w-full flex-col text-white select-none"
      [style.--accent-a]="accent()[0]"
      [style.--accent-b]="accent()[1]"
    >
      <!-- Progress -->
      <div class="flex gap-1.5 px-4 pt-4">
        @for (s of slides(); track s; let i = $index) {
          <div class="h-1 flex-1 overflow-hidden rounded-full bg-white/25">
            @if (i < index()) {
              <div class="h-full w-full bg-white"></div>
            } @else if (i === index()) {
              <div
                class="fill h-full bg-white"
                [style.animationDuration.ms]="slideMs"
                [style.animationPlayState]="paused() ? 'paused' : 'running'"
                [attr.data-key]="index()"
              ></div>
            }
          </div>
        }
      </div>
      <div class="flex items-center justify-between px-4 pt-3 text-sm text-white/70">
        <span>Gandhi Wrapped · {{ year() }}</span>
        <div class="flex gap-3">
          <button type="button" (click)="paused.set(!paused())" [attr.aria-label]="'wrapped.pause' | translate">
            <i [class]="'pi ' + (paused() ? 'pi-play' : 'pi-pause')"></i>
          </button>
          <a [routerLink]="['/server', guildId()]" [attr.aria-label]="'wrapped.close' | translate"><i class="pi pi-times"></i></a>
        </div>
      </div>

      <div class="relative flex flex-1 items-center justify-center px-6">
        <!-- tap zones -->
        <button type="button" class="absolute inset-y-0 left-0 z-10 w-1/3" aria-label="previous" (click)="prev()"></button>
        <button type="button" class="absolute inset-y-0 right-0 z-10 w-2/3" aria-label="next" (click)="next()"></button>

        @if (error()) {
          <p class="text-xl">{{ 'wrapped.error' | translate }}</p>
        } @else if (loading()) {
          <i class="pi pi-spin pi-spinner text-4xl"></i>
        } @else if (empty()) {
          <div class="slide max-w-xl text-center">
            <p class="text-3xl font-bold">{{ 'wrapped.empty' | translate: { year: year() } }}</p>
          </div>
        } @else {
          @let u = user();
          @let g = guild();
          <div class="slide w-full max-w-xl text-center" [attr.data-key]="index()">
            @switch (current()) {
              @case ('intro') {
                <p class="text-lg uppercase tracking-widest text-white/70">{{ 'wrapped.introKicker' | translate }}</p>
                <h1 class="mt-4 text-5xl font-black sm:text-7xl">
                  {{ (isServer() ? 'wrapped.introServer' : 'wrapped.introMe') | translate: { year: year() } }}
                </h1>
              }
              @case ('total') {
                <p class="text-xl text-white/80">{{ (isServer() ? 'wrapped.totalServer' : 'wrapped.totalMe') | translate }}</p>
                <p class="mt-4 text-8xl font-black tabular-nums sm:text-9xl">{{ counter() }}</p>
                <p class="text-2xl font-semibold">{{ 'wrapped.hours' | translate }}</p>
                <p class="mt-6 text-lg text-white/80">{{ 'wrapped.equiv' | translate: { movies: movies(), days: fullDays() } }}</p>
                @if (yoy(); as y) {
                  <p class="mt-3 text-lg">{{ (y.up ? 'wrapped.yoyUp' : 'wrapped.yoyDown') | translate: { pct: y.pct } }}</p>
                }
              }
              @case ('month') {
                <p class="text-xl text-white/80">{{ 'wrapped.topMonth' | translate }}</p>
                <p class="mt-3 text-6xl font-black capitalize">{{ monthName(topMonth()) }}</p>
                <div class="mt-8"><app-monthly-bars [values]="months()" [selected]="topMonth()" /></div>
                @if (topWeekday() !== null) {
                  <p class="mt-6 text-lg">{{ 'wrapped.topWeekday' | translate: { day: weekdayName(topWeekday()!) } }}</p>
                }
              }
              @case ('record') {
                <p class="text-xl text-white/80">{{ (isServer() ? 'wrapped.busiestDay' : 'wrapped.recordDay') | translate }}</p>
                <p class="mt-3 text-5xl font-black capitalize">{{ dayName(recordDay()?.day) }}</p>
                <p class="mt-4 text-3xl">{{ hoursOf(recordDay()?.time ?? 0) }} h</p>
              }
              @case ('streak') {
                <p class="text-xl text-white/80">{{ 'wrapped.streak' | translate }}</p>
                <p class="mt-3 text-8xl font-black">{{ u?.longestStreak }}</p>
                <p class="text-2xl">{{ 'wrapped.days' | translate }}</p>
                <p class="mt-6 text-lg text-white/80">{{ 'wrapped.activeDays' | translate: { n: u?.activeDays } }}</p>
              }
              @case ('breakdown') {
                <p class="mb-6 text-xl text-white/80">{{ 'wrapped.breakdown' | translate }}</p>
                <div class="space-y-4 text-left">
                  @for (s of stats; track s) {
                    <div>
                      <div class="flex justify-between text-lg">
                        <span>{{ 'wrapped.stat.' + s | translate }}</span>
                        <span class="font-bold">{{ pct(u?.breakdown?.[s] ?? 0) }}</span>
                      </div>
                      <div class="mt-1 h-3 overflow-hidden rounded-full bg-white/20">
                        <div class="h-full rounded-full bg-white transition-all duration-1000" [style.width.%]="(u?.breakdown?.[s] ?? 0) * 100"></div>
                      </div>
                    </div>
                  }
                </div>
              }
              @case ('persona') {
                <p class="text-xl text-white/80">{{ 'wrapped.personaKicker' | translate }}</p>
                <p class="mt-6 text-8xl">{{ personaEmoji() }}</p>
                <p class="mt-4 text-5xl font-black">{{ 'wrapped.persona.' + u?.persona + '.title' | translate }}</p>
                <p class="mt-4 text-xl text-white/85">{{ 'wrapped.persona.' + u?.persona + '.blurb' | translate }}</p>
              }
              @case ('rank') {
                <p class="text-xl text-white/80">{{ 'wrapped.rankKicker' | translate }}</p>
                <p class="mt-3 text-8xl font-black">#{{ u?.rank }}</p>
                <p class="text-2xl">{{ 'wrapped.rankOf' | translate: { n: u?.memberCount } }}</p>
                @if (u?.topPercent != null && u!.topPercent! <= 0.25) {
                  <p class="mt-6 text-lg">{{ 'wrapped.topPercent' | translate: { pct: topPct(u!.topPercent!) } }}</p>
                }
              }
              @case ('top') {
                <p class="mb-6 text-xl text-white/80">{{ 'wrapped.topVoices' | translate }}</p>
                <ol class="space-y-3 text-left">
                  @for (m of g?.top ?? []; track m.userId; let i = $index) {
                    <li class="flex items-center gap-4 rounded-2xl bg-white/10 px-4 py-3">
                      <span class="w-8 text-2xl font-black">{{ i + 1 }}</span>
                      @if (m.avatar) { <img [src]="m.avatar" alt="" class="h-10 w-10 rounded-full" /> }
                      <span class="flex-1 truncate text-lg font-semibold">{{ m.name ?? '—' }}</span>
                      <span class="tabular-nums">{{ hoursOf(m.value) }} h</span>
                    </li>
                  }
                </ol>
                <p class="mt-6 text-lg text-white/80">{{ 'wrapped.activeMembers' | translate: { n: g?.activeMembers } }}</p>
              }
              @case ('champions') {
                <p class="mb-6 text-xl text-white/80">{{ 'wrapped.champions' | translate }}</p>
                <div class="grid grid-cols-2 gap-3">
                  @for (s of stats; track s) {
                    @if (g?.champions?.[s]; as c) {
                      <div class="rounded-2xl bg-white/10 p-4">
                        <p class="text-sm uppercase text-white/70">{{ 'wrapped.stat.' + s | translate }}</p>
                        <p class="mt-2 truncate text-xl font-bold">{{ c.name ?? '—' }}</p>
                        <p class="text-white/80">{{ hoursOf(c.value) }} h</p>
                      </div>
                    }
                  }
                </div>
              }
              @case ('outro') {
                <h2 class="text-5xl font-black">{{ 'wrapped.outro' | translate: { year: year() } }}</h2>
                <p class="mt-4 text-lg text-white/80">{{ 'wrapped.outroHint' | translate }}</p>
                <div class="relative z-20 mt-8 flex justify-center gap-3">
                  <button type="button" class="rounded-full bg-white px-6 py-3 font-semibold text-black" (click)="restart()">
                    {{ 'wrapped.replay' | translate }}
                  </button>
                  <a class="rounded-full border border-white/60 px-6 py-3 font-semibold" [routerLink]="['/server', guildId()]">
                    {{ 'wrapped.close' | translate }}
                  </a>
                </div>
              }
            }
          </div>
        }
      </div>
    </div>
  `,
})
export class WrappedComponent {
  private readonly api = inject(ApiService);
  private readonly translate = inject(TranslateService);
  private readonly router = inject(Router);

  /** Route param. */
  readonly guildId = input.required<string>();
  /** Route data: 'server' for the server recap. */
  readonly scope = input<'me' | 'server'>('me');
  /** Query param ?year= (bound as string). */
  readonly yearParam = input<string | undefined>(undefined, { alias: 'year' });

  readonly slideMs = SLIDE_MS;
  readonly stats = STATS;

  readonly year = computed(() => Number(this.yearParam()) || new Date().getUTCFullYear());
  readonly isServer = computed(() => this.scope() === 'server');

  readonly user = signal<UserWrapped | null>(null);
  readonly guild = signal<GuildWrapped | null>(null);
  readonly loading = signal(true);
  readonly error = signal(false);
  readonly index = signal(0);
  readonly paused = signal(false);
  readonly counter = signal(0);

  private readonly data = computed(() => (this.isServer() ? this.guild() : this.user()));
  readonly empty = computed(() => !this.loading() && (this.data()?.totalConnected ?? 0) <= 0);

  readonly slides = computed<Slide[]>(() => {
    const u = this.user();
    const g = this.guild();
    if (this.isServer()) {
      const out: Slide[] = ['intro', 'total', 'month', 'record'];
      if (g?.top.length) out.push('top');
      if (g && Object.keys(g.champions).length) out.push('champions');
      return [...out, 'outro'];
    }
    const out: Slide[] = ['intro', 'total', 'month', 'record'];
    if (u && u.longestStreak > 1) out.push('streak');
    if (u && STATS.some((s) => u.breakdown[s] > 0)) out.push('breakdown');
    out.push('persona');
    if (u?.rank) out.push('rank');
    return [...out, 'outro'];
  });
  readonly current = computed(() => this.slides()[this.index()]);

  readonly months = computed(() => this.data()?.months ?? []);
  readonly topMonth = computed(() => this.data()?.topMonth ?? null);
  readonly topWeekday = computed(() => this.data()?.topWeekday ?? null);
  readonly recordDay = computed(() => (this.isServer() ? this.guild()?.busiestDay : this.user()?.recordDay) ?? null);
  readonly totalHours = computed(() => Math.round((this.data()?.totalConnected ?? 0) / HOUR));
  readonly movies = computed(() => Math.round((this.data()?.totalConnected ?? 0) / (2 * HOUR)).toLocaleString());
  readonly fullDays = computed(() => Math.floor((this.data()?.totalConnected ?? 0) / (24 * HOUR)).toLocaleString());
  readonly yoy = computed(() => {
    const v = this.data()?.vsPreviousYear;
    return v == null ? null : { up: v >= 0, pct: Math.round(Math.abs(v) * 100) };
  });
  readonly accent = computed<[string, string]>(() => {
    const palettes: [string, string][] = [
      ['#ff4fa3', '#5865f2'],
      ['#ffb547', '#ff4f6d'],
      ['#2ee6a6', '#2f7bff'],
      ['#b06bff', '#ff4fa3'],
      ['#5865f2', '#2ee6a6'],
    ];
    return palettes[this.index() % palettes.length];
  });

  private timer: ReturnType<typeof setTimeout> | null = null;
  private counterRaf = 0;

  constructor() {
    effect(() => {
      const gid = this.guildId();
      const year = this.year();
      this.loading.set(true);
      this.error.set(false);
      this.index.set(0);
      const req: Observable<UserWrapped | GuildWrapped> = this.isServer()
        ? this.api.guildWrapped(gid, year)
        : this.api.userWrapped(gid, year);
      req.subscribe({
        next: (w) => {
          if (this.isServer()) this.guild.set(w as GuildWrapped);
          else this.user.set(w as UserWrapped);
          this.loading.set(false);
        },
        error: () => {
          this.error.set(true);
          this.loading.set(false);
        },
      });
    });

    // Auto-advance + animated counter on the "total" slide.
    effect(() => {
      const i = this.index();
      const paused = this.paused();
      const ready = !this.loading() && !this.empty() && !this.error();
      if (this.timer) clearTimeout(this.timer);
      if (ready && !paused && i < this.slides().length - 1) {
        this.timer = setTimeout(() => this.next(), SLIDE_MS);
      }
      if (ready && this.current() === 'total') this.animateCounter(this.totalHours());
    });

    inject(DestroyRef).onDestroy(() => {
      if (this.timer) clearTimeout(this.timer);
      cancelAnimationFrame(this.counterRaf);
    });
  }

  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent): void {
    if (e.key === 'ArrowRight' || e.key === ' ') this.next();
    else if (e.key === 'ArrowLeft') this.prev();
    else if (e.key === 'Escape') this.router.navigate(['/server', this.guildId()]);
  }

  next(): void {
    this.index.update((i) => Math.min(i + 1, this.slides().length - 1));
  }

  prev(): void {
    this.index.update((i) => Math.max(i - 1, 0));
  }

  restart(): void {
    this.paused.set(false);
    this.index.set(0);
  }

  private animateCounter(target: number): void {
    cancelAnimationFrame(this.counterRaf);
    const start = performance.now();
    const duration = 1500;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      this.counter.set(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) this.counterRaf = requestAnimationFrame(step);
    };
    this.counterRaf = requestAnimationFrame(step);
  }

  private get lang(): string | undefined {
    return this.translate.currentLang || this.translate.defaultLang || undefined;
  }

  monthName(m: number | null): string {
    if (!m) return '—';
    return new Intl.DateTimeFormat(this.lang, { month: 'long', timeZone: 'UTC' }).format(Date.UTC(2000, m - 1, 1));
  }

  weekdayName(d: number): string {
    // 2023-01-01 was a Sunday.
    return new Intl.DateTimeFormat(this.lang, { weekday: 'long', timeZone: 'UTC' }).format(Date.UTC(2023, 0, 1 + d));
  }

  dayName(ts: number | undefined): string {
    if (!ts) return '—';
    return new Intl.DateTimeFormat(this.lang, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(ts);
  }

  hoursOf(ms: number): string {
    return (Math.round((ms / HOUR) * 10) / 10).toLocaleString(this.lang);
  }

  pct(v: number): string {
    return `${Math.round(v * 100)}%`;
  }

  topPct(v: number): number {
    return Math.max(1, Math.ceil(v * 100));
  }

  personaEmoji(): string {
    const map: Record<string, string> = {
      star: '🎥',
      streamer: '🖥️',
      listener: '🤫',
      hermit: '🎧',
      weekend_warrior: '⚔️',
      night_owl_marathoner: '🏃',
      regular: '📅',
      chatterbox: '💬',
    };
    return map[this.user()?.persona ?? 'chatterbox'];
  }
}
