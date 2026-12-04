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
import { AuthService } from '@core/auth/auth.service';
import { GlobalWrapped, GuildWrapped, UserWrapped, WrappedStat } from '@core/api/models';
import { MonthlyBarsComponent } from '@shared/monthly-bars/monthly-bars.component';
import { environment } from '@environments/environment';
import { downloadCard, RecapCard, shareRecapCard } from './share-card';

type Scope = 'global' | 'me' | 'server';
type Slide =
  | 'intro'
  | 'total'
  | 'servers'
  | 'month'
  | 'record'
  | 'streak'
  | 'breakdown'
  | 'persona'
  | 'rank'
  | 'top'
  | 'champions'
  | 'recap';

const SLIDE_MS = 6000;
const HOUR = 3_600_000;
const STATS: WrappedStat[] = ['time_camera', 'time_screen_sharing', 'time_muted', 'time_deafened'];
const PERSONA_EMOJI: Record<string, string> = {
  star: '🎥',
  streamer: '🖥️',
  listener: '🤫',
  hermit: '🎧',
  weekend_warrior: '⚔️',
  night_owl_marathoner: '🏃',
  regular: '📅',
  chatterbox: '💬',
};

/**
 * Full-screen, story-style yearly recap: across every server (global), the
 * user on one server (me), or the server itself (server). Ends on a shareable
 * KPI recap card.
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
        radial-gradient(circle at 90% 90%, var(--accent-b) 0, transparent 50%), #14101f; }
      .slide { animation: pop 0.55s cubic-bezier(.2,.9,.3,1.2); }
      @keyframes pop { from { opacity: 0; transform: translateY(24px) scale(.97); } to { opacity: 1; transform: none; } }
      .fill { animation: fill linear forwards; }
      @keyframes fill { from { width: 0 } to { width: 100% } }
    `,
  ],
  template: `
    <div
      class="bg flex h-full w-full flex-col overflow-y-auto text-white select-none"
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
                [style.animationDuration.ms]="current() === 'recap' ? 1 : slideMs"
                [style.animationPlayState]="paused() ? 'paused' : 'running'"
              ></div>
            }
          </div>
        }
      </div>
      <div class="flex items-center justify-between px-4 pt-3 text-sm text-white/70">
        <span class="truncate">Gandhi Wrapped · {{ year() }}@if (subjectName()) { · {{ subjectName() }} }</span>
        <div class="flex shrink-0 gap-4">
          <button type="button" (click)="paused.set(!paused())" [attr.aria-label]="'wrapped.pause' | translate">
            <i [class]="'pi ' + (paused() ? 'pi-play' : 'pi-pause')"></i>
          </button>
          <a [routerLink]="closeLink()" [attr.aria-label]="'wrapped.close' | translate"><i class="pi pi-times"></i></a>
        </div>
      </div>

      <div class="relative flex flex-1 items-center justify-center px-6 py-6">
        @if (current() !== 'recap') {
          <button type="button" class="absolute inset-y-0 left-0 z-10 w-1/3" aria-label="previous" (click)="prev()"></button>
          <button type="button" class="absolute inset-y-0 right-0 z-10 w-2/3" aria-label="next" (click)="next()"></button>
        }

        @if (error()) {
          <p class="text-xl">{{ 'wrapped.error' | translate }}</p>
        } @else if (loading()) {
          <i class="pi pi-spin pi-spinner text-4xl"></i>
        } @else if (empty()) {
          <div class="slide max-w-xl text-center">
            <p class="text-3xl font-bold">{{ 'wrapped.empty' | translate: { year: year() } }}</p>
          </div>
        } @else {
          @let u = person();
          @let g = guild();
          <div class="slide w-full max-w-xl text-center" [attr.data-key]="index()">
            @switch (current()) {
              @case ('intro') {
                <p class="text-lg uppercase tracking-widest text-white/70">{{ sk('wrapped.introKicker') | translate }}</p>
                <h1 class="mt-4 text-5xl font-black sm:text-7xl">{{ 'wrapped.intro.' + scope() | translate: { year: year(), name: subjectName() } }}</h1>
              }
              @case ('total') {
                <p class="text-xl text-white/80">{{ (scope() === 'server' ? 'wrapped.totalServer' : 'wrapped.totalMe') | translate }}</p>
                <p class="mt-4 text-8xl font-black tabular-nums sm:text-9xl">{{ counter() }}</p>
                <p class="text-2xl font-semibold">{{ 'wrapped.hours' | translate }}</p>
                <p class="mt-6 text-lg text-white/80">{{ 'wrapped.equiv' | translate: { movies: movies(), days: fullDays() } }}</p>
                @if (yoy(); as y) {
                  <p class="mt-3 text-lg">{{ (y.up ? 'wrapped.yoyUp' : 'wrapped.yoyDown') | translate: { pct: y.pct } }}</p>
                }
              }
              @case ('servers') {
                <p class="mb-6 text-xl text-white/80">{{ 'wrapped.servers' | translate: { n: servers().length } }}</p>
                <ol class="space-y-3 text-left">
                  @for (s of servers().slice(0, 5); track s.guildId) {
                    <li class="flex items-center gap-4 rounded-2xl bg-white/10 px-4 py-3">
                      @if (s.icon) { <img [src]="s.icon" alt="" class="h-10 w-10 rounded-xl" /> }
                      @else { <span class="flex h-10 w-10 items-center justify-center rounded-xl bg-white/20 font-bold">{{ (s.name ?? '?')[0] }}</span> }
                      <span class="flex-1 truncate text-lg font-semibold">{{ s.name ?? '—' }}</span>
                      <span class="tabular-nums">{{ pct(s.value / (u?.totalConnected || 1)) }}</span>
                    </li>
                  }
                </ol>
              }
              @case ('month') {
                <p class="text-xl text-white/80">{{ sk('wrapped.topMonth') | translate }}</p>
                <p class="mt-3 text-6xl font-black capitalize">{{ monthName(topMonth()) }}</p>
                <div class="mt-8"><app-monthly-bars [values]="months()" [selected]="topMonth()" /></div>
                @if (topWeekday() !== null) {
                  <p class="mt-6 text-lg">{{ sk('wrapped.topWeekday') | translate: { day: weekdayName(topWeekday()!) } }}</p>
                }
              }
              @case ('record') {
                <p class="text-xl text-white/80">{{ (scope() === 'server' ? 'wrapped.busiestDay' : 'wrapped.recordDay') | translate }}</p>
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
                        <div class="h-full rounded-full bg-white" [style.width.%]="(u?.breakdown?.[s] ?? 0) * 100"></div>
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
              @case ('recap') {
                @let r = recap();
                <!-- KPI recap card (same content as the shared image) -->
                <div class="relative z-20 rounded-3xl bg-white/10 p-6 text-left shadow-2xl ring-1 ring-white/15 backdrop-blur">
                  <p class="text-xs uppercase tracking-widest text-white/70">{{ r.kicker }}</p>
                  <p class="truncate text-2xl font-bold">{{ r.title }}</p>
                  <p class="mt-3 text-6xl font-black tabular-nums">{{ r.heroValue }}</p>
                  <p class="text-lg text-white/85">{{ r.heroLabel }}</p>
                  @if (r.badge) {
                    <p class="mt-4 rounded-2xl bg-gradient-to-r from-pink-500 to-indigo-500 px-4 py-3 text-xl font-bold">{{ r.badge }}</p>
                  }
                  <div class="mt-4 grid grid-cols-2 gap-2">
                    @for (k of r.kpis; track k.label) {
                      <div class="rounded-2xl bg-white/10 px-3 py-2">
                        <p class="text-[11px] uppercase text-white/65">{{ k.label }}</p>
                        <p class="truncate text-lg font-bold">{{ k.value }}</p>
                      </div>
                    }
                  </div>
                </div>

                <div class="relative z-20 mt-5 flex flex-wrap justify-center gap-3">
                  <button type="button" class="rounded-full bg-white px-5 py-2.5 font-semibold text-black" (click)="share()">
                    <i class="pi pi-share-alt mr-2"></i>{{ 'wrapped.share' | translate }}
                  </button>
                  <button type="button" class="rounded-full border border-white/60 px-5 py-2.5 font-semibold" (click)="download()">
                    <i class="pi pi-download mr-2"></i>{{ 'wrapped.download' | translate }}
                  </button>
                  <button type="button" class="rounded-full border border-white/60 px-5 py-2.5 font-semibold" (click)="restart()">
                    <i class="pi pi-replay mr-2"></i>{{ 'wrapped.replay' | translate }}
                  </button>
                </div>
                @if (shareMsg(); as m) {
                  <p class="mt-3 text-sm text-white/80">{{ m | translate }}</p>
                }

                <!-- Jump to the other recaps -->
                <div class="relative z-20 mt-6 flex flex-col gap-2 text-sm">
                  @if (scope() !== 'global') {
                    <a class="rounded-full bg-white/10 px-4 py-2 hover:bg-white/20" [routerLink]="['/wrapped']" [queryParams]="{ year: year() }">
                      {{ 'wrapped.goGlobal' | translate }}
                    </a>
                  }
                  @if (scope() === 'server') {
                    <a class="rounded-full bg-white/10 px-4 py-2 hover:bg-white/20" [routerLink]="['/wrapped', guildId()]" [queryParams]="{ year: year() }">
                      {{ 'wrapped.goMeOnServer' | translate }}
                    </a>
                  }
                  @if (scope() === 'me') {
                    <a class="rounded-full bg-white/10 px-4 py-2 hover:bg-white/20" [routerLink]="['/wrapped', guildId(), 'server']" [queryParams]="{ year: year() }">
                      {{ 'wrapped.goServer' | translate: { name: subjectName() } }}
                    </a>
                  }
                  @if (singleServer(); as one) {
                    <a class="rounded-full bg-white/10 px-4 py-2 hover:bg-white/20" [routerLink]="['/wrapped', one.guildId, 'server']" [queryParams]="{ year: year() }">
                      {{ 'wrapped.goServer' | translate: { name: one.name ?? '—' } }}
                    </a>
                  } @else if (scope() === 'global') {
                    @for (s of servers().slice(0, 3); track s.guildId) {
                      <a class="rounded-full bg-white/10 px-4 py-2 hover:bg-white/20" [routerLink]="['/wrapped', s.guildId]" [queryParams]="{ year: year() }">
                        {{ 'wrapped.goMeOn' | translate: { name: s.name ?? '—' } }}
                      </a>
                    }
                  }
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
  private readonly auth = inject(AuthService);
  private readonly translate = inject(TranslateService);
  private readonly router = inject(Router);

  /** Route param (absent on the global /wrapped route). */
  readonly guildId = input<string>();
  /** Route data. */
  readonly scope = input<Scope>('global');
  /** Query param ?year= (bound as string). */
  readonly yearParam = input<string | undefined>(undefined, { alias: 'year' });

  readonly slideMs = SLIDE_MS;
  readonly stats = STATS;

  readonly year = computed(() => Number(this.yearParam()) || new Date().getUTCFullYear());

  /** Personal recap (global or on one server). */
  readonly person = signal<UserWrapped | GlobalWrapped | null>(null);
  readonly guild = signal<GuildWrapped | null>(null);
  readonly loading = signal(true);
  readonly error = signal(false);
  readonly index = signal(0);
  readonly paused = signal(false);
  readonly counter = signal(0);
  readonly shareMsg = signal<string | null>(null);

  private readonly data = computed(() => (this.scope() === 'server' ? this.guild() : this.person()));
  readonly empty = computed(() => !this.loading() && (this.data()?.totalConnected ?? 0) <= 0);

  readonly guildName = computed(() => {
    const id = this.guildId();
    return id ? (this.auth.me()?.guilds.find((g) => g.id === id)?.name ?? null) : null;
  });
  readonly userName = computed(() => {
    const u = this.auth.me()?.user;
    return u ? u.globalName || u.username : '';
  });
  /** Shown in the header / intro: the server name for server scopes. */
  readonly subjectName = computed(() => (this.scope() === 'global' ? '' : (this.guildName() ?? '')));

  readonly servers = computed(() => (this.person() as GlobalWrapped | null)?.servers ?? []);
  /** Global recap of a user active on exactly one server (it then doubles as that server's personal recap). */
  readonly singleServer = computed(() => (this.scope() === 'global' && this.servers().length === 1 ? this.servers()[0] : null));

  readonly slides = computed<Slide[]>(() => {
    const u = this.person();
    const g = this.guild();
    if (this.scope() === 'server') {
      const out: Slide[] = ['intro', 'total', 'month', 'record'];
      if (g?.top.length) out.push('top');
      if (g && Object.keys(g.champions).length) out.push('champions');
      return [...out, 'recap'];
    }
    const out: Slide[] = ['intro', 'total'];
    if (this.scope() === 'global' && this.servers().length > 1) out.push('servers');
    out.push('month', 'record');
    if (u && u.longestStreak > 1) out.push('streak');
    if (u && STATS.some((s) => u.breakdown[s] > 0)) out.push('breakdown');
    out.push('persona');
    if (u?.rank) out.push('rank');
    return [...out, 'recap'];
  });
  readonly current = computed(() => this.slides()[this.index()]);

  readonly months = computed(() => this.data()?.months ?? []);
  readonly topMonth = computed(() => this.data()?.topMonth ?? null);
  readonly topWeekday = computed(() => this.data()?.topWeekday ?? null);
  readonly recordDay = computed(
    () => (this.scope() === 'server' ? this.guild()?.busiestDay : this.person()?.recordDay) ?? null,
  );
  readonly totalHours = computed(() => Math.round((this.data()?.totalConnected ?? 0) / HOUR));
  readonly movies = computed(() => Math.round((this.data()?.totalConnected ?? 0) / (2 * HOUR)).toLocaleString(this.lang));
  readonly fullDays = computed(() =>
    Math.floor((this.data()?.totalConnected ?? 0) / (24 * HOUR)).toLocaleString(this.lang),
  );
  /** YoY change, hidden when last year was too thin to compare (< 10 h) or the jump is absurd. */
  readonly yoy = computed(() => {
    const d = this.data();
    const v = d?.vsPreviousYear;
    if (v == null || !d) return null;
    const previous = d.totalConnected / (1 + v);
    if (previous < 10 * HOUR || Math.abs(v) > 10) return null;
    return { up: v >= 0, pct: Math.round(Math.abs(v) * 100) };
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
  readonly closeLink = computed(() => (this.guildId() ? ['/server', this.guildId()] : ['/dashboard']));

  /** KPI summary, rendered on the last slide and drawn into the shared PNG. */
  readonly recap = computed<RecapCard>(() => {
    const t = (k: string, p?: object) => this.translate.instant(k, p) as string;
    const year = this.year();
    const scope = this.scope();
    const footer = (environment.siteUrl || location.origin).replace(/^https?:\/\//, '');
    const kicker = `Gandhi Wrapped ${year}`;
    const heroValue = this.totalHours().toLocaleString(this.lang);
    const rd = this.recordDay();
    const recordKpi = { label: t(scope === 'server' ? 'wrapped.busiestDay' : 'wrapped.recordDay'), value: rd ? `${this.dayName(rd.day)} · ${this.hoursOf(rd.time)} h` : '—' };
    const monthKpi = { label: t(this.sk('wrapped.topMonth')), value: this.capitalize(this.monthName(this.topMonth())) };

    if (scope === 'server') {
      const g = this.guild();
      return {
        kicker,
        title: this.guildName() ?? '',
        heroValue,
        heroLabel: t('wrapped.hoursTogether'),
        kpis: [
          { label: t('wrapped.kpi.members'), value: String(g?.activeMembers ?? 0) },
          monthKpi,
          recordKpi,
          { label: t('wrapped.kpi.activeDays'), value: String(g?.activeDays ?? 0) },
          ...(g?.top ?? []).slice(0, 2).map((m, i) => ({ label: `#${i + 1}`, value: `${m.name ?? '—'} · ${this.hoursOf(m.value)} h` })),
        ],
        footer,
      };
    }

    const u = this.person();
    const kpis = [
      monthKpi,
      recordKpi,
      { label: t('wrapped.streak'), value: t('wrapped.kpi.days', { n: u?.longestStreak ?? 0 }) },
      { label: t('wrapped.kpi.activeDays'), value: String(u?.activeDays ?? 0) },
    ];
    if (scope === 'global' && this.singleServer() && u?.rank) {
      kpis.push({ label: t('wrapped.rankKicker'), value: `#${u.rank} / ${u.memberCount}` });
      kpis.push({ label: t('wrapped.kpi.weekday'), value: this.capitalize(this.weekdayName(u.topWeekday ?? 0)) });
    } else if (scope === 'global') {
      kpis.push({ label: t('wrapped.kpi.servers'), value: String(this.servers().length) });
      const fav = this.servers()[0];
      if (fav) kpis.push({ label: t('wrapped.kpi.favServer'), value: fav.name ?? '—' });
    } else if (u?.rank) {
      kpis.push({ label: t('wrapped.rankKicker'), value: `#${u.rank} / ${u.memberCount}` });
      kpis.push({ label: t('wrapped.kpi.weekday'), value: this.capitalize(this.weekdayName(u.topWeekday ?? 0)) });
    }
    return {
      kicker:
        scope === 'me' && this.guildName() ? `${kicker} · ${this.guildName()}`
        : this.singleServer() ? `${kicker} · ${this.singleServer()!.name ?? ''}`
        : kicker,
      title: this.userName(),
      heroValue,
      heroLabel: t('wrapped.hours'),
      badge: u ? `${PERSONA_EMOJI[u.persona]} ${t('wrapped.persona.' + u.persona + '.title')}` : undefined,
      kpis,
      footer,
    };
  });

  /** Server-phrased variant of a key ("…Server") on the server recap. */
  sk(key: string): string {
    return this.scope() === 'server' ? `${key}Server` : key;
  }

  private timer: ReturnType<typeof setTimeout> | null = null;
  private counterRaf = 0;

  constructor() {
    effect(() => {
      const gid = this.guildId();
      const year = this.year();
      const scope = this.scope();
      this.loading.set(true);
      this.error.set(false);
      this.index.set(0);
      this.shareMsg.set(null);
      const req: Observable<UserWrapped | GlobalWrapped | GuildWrapped> =
        scope === 'server' ? this.api.guildWrapped(gid!, year)
        : scope === 'me' ? this.api.userWrapped(gid!, year)
        : this.api.globalWrapped(year);
      req.subscribe({
        next: (w) => {
          // A single active server: the per-server recap is the global one — show only that.
          if (scope === 'me' && ((w as UserWrapped).serverCount ?? 2) <= 1) {
            this.router.navigate(['/wrapped'], { queryParams: { year }, replaceUrl: true });
            return;
          }
          if (scope === 'server') this.guild.set(w as GuildWrapped);
          else this.person.set(w as UserWrapped | GlobalWrapped);
          this.loading.set(false);
        },
        error: () => {
          this.error.set(true);
          this.loading.set(false);
        },
      });
    });

    // Auto-advance (stops on the recap) + animated counter on the "total" slide.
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
    else if (e.key === 'Escape') this.router.navigate(this.closeLink());
  }

  next(): void {
    this.index.update((i) => Math.min(i + 1, this.slides().length - 1));
  }

  prev(): void {
    this.index.update((i) => Math.max(i - 1, 0));
  }

  restart(): void {
    this.paused.set(false);
    this.shareMsg.set(null);
    this.index.set(0);
  }

  private fileName(): string {
    return `gandhi-wrapped-${this.year()}-${this.scope()}.png`;
  }

  async share(): Promise<void> {
    const caption = this.translate.instant('wrapped.shareText', { year: this.year(), hours: this.recap().heroValue }) as string;
    // The link unfurls into the Wrapped preview card (og-wrapped.png) and lets
    // whoever receives it open their own recap.
    const text = `${caption}\n${environment.siteUrl || location.origin}/wrapped`;
    const result = await shareRecapCard(this.recap(), this.fileName(), text);
    this.shareMsg.set(result === 'downloaded' ? 'wrapped.downloaded' : null);
  }

  async download(): Promise<void> {
    await downloadCard(this.recap(), this.fileName());
    this.shareMsg.set('wrapped.downloaded');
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

  private capitalize(s: string): string {
    return s ? s[0].toUpperCase() + s.slice(1) : s;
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
    return PERSONA_EMOJI[this.person()?.persona ?? 'chatterbox'];
  }
}
