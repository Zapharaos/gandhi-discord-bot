import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { toObservable, toSignal, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { combineLatest, merge, startWith, Subject, switchMap, map, auditTime, of, catchError, distinctUntilChanged } from 'rxjs';
import { SelectModule } from 'primeng/select';
import { TagModule } from 'primeng/tag';
import { ButtonModule } from 'primeng/button';
import { TranslatePipe } from '@ngx-translate/core';
import { RouterLink } from '@angular/router';

import { ApiService } from '@core/api/api.service';
import { AuthService } from '@core/auth/auth.service';
import { WsService } from '@core/ws/ws.service';
import { VisibilityService } from '@core/visibility/visibility.service';
import { TimelinePoint, TimelineStat } from '@core/api/models';
import { StatCardComponent, StatMetric } from '@shared/stat-card/stat-card.component';
import { HeatmapComponent } from '@shared/heatmap/heatmap.component';
import { RankingComponent } from '@shared/ranking/ranking.component';
import { ActiveMembersComponent } from '@shared/active-members/active-members.component';
import { ServerSettingsComponent } from '@shared/server-settings/server-settings.component';
import { MemberAdminComponent } from '@shared/member-admin/member-admin.component';
import { PageHeaderComponent } from '@shared/page-header/page-header.component';
import { RevealOnScrollDirective } from '@shared/reveal/reveal-on-scroll.directive';
import { DurationPipe } from '@shared/pipes/duration.pipe';
import { ALL_TIME, PeriodPickerComponent, periodRange, StatPeriod } from '@shared/period-picker/period-picker.component';
import { MonthlyBarsComponent } from '@shared/monthly-bars/monthly-bars.component';

interface StatOption {
  label: string;
  value: TimelineStat;
}

type ServerTab = 'stats' | 'activity' | 'leaderboard' | 'settings';
interface TabDef {
  id: ServerTab;
  labelKey: string;
  icon: string;
}

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    RouterLink,
    NgTemplateOutlet,
    FormsModule,
    SelectModule,
    TagModule,
    ButtonModule,
    TranslatePipe,
    StatCardComponent,
    HeatmapComponent,
    RankingComponent,
    ActiveMembersComponent,
    ServerSettingsComponent,
    MemberAdminComponent,
    PageHeaderComponent,
    RevealOnScrollDirective,
    DurationPipe,
    PeriodPickerComponent,
    MonthlyBarsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      kicker="dashboard.kicker"
      [title]="title()"
      [subtitleKey]="subtitleKey()"
      [avatarUrl]="guild()?.icon || null"
      [avatarFallback]="guildInitial()"
      [icon]="headerIcon()"
    >
      @if (isSession() && stats()?.isLive) {
        <p-tag severity="success" [value]="'dashboard.live' | translate" icon="pi pi-circle-fill" />
      }
      @if (!isSession() && (!guildId() || tab() === 'stats')) {
        <p-button size="small" severity="secondary" [text]="true" icon="pi pi-download" label="JSON" (onClick)="export('json')" />
        <p-button size="small" severity="secondary" [text]="true" icon="pi pi-download" label="CSV" (onClick)="export('csv')" />
      }
    </app-page-header>

    @if (wrappedYear() && !isSession()) {
      <!-- Seasonal Wrapped banner (December / January). -->
      <div class="mb-5 flex flex-wrap items-center gap-3 rounded-2xl bg-gradient-to-r from-pink-500 to-indigo-500 px-5 py-4 text-white">
        <i class="pi pi-sparkles text-xl"></i>
        <span class="flex-1 font-semibold">{{ 'wrapped.banner' | translate: { year: wrappedYear() } }}</span>
        @if (guildId(); as gid) {
          <a class="rounded-full bg-white px-4 py-1.5 text-sm font-semibold text-black" [routerLink]="['/wrapped', gid]" [queryParams]="{ year: wrappedYear() }">
            {{ 'wrapped.bannerCta' | translate }}
          </a>
          <a class="rounded-full border border-white/70 px-4 py-1.5 text-sm font-semibold" [routerLink]="['/wrapped', gid, 'server']" [queryParams]="{ year: wrappedYear() }">
            {{ 'wrapped.bannerServer' | translate }}
          </a>
        } @else {
          <a class="rounded-full bg-white px-4 py-1.5 text-sm font-semibold text-black" [routerLink]="['/wrapped']" [queryParams]="{ year: wrappedYear() }">
            {{ 'wrapped.bannerGlobal' | translate }}
          </a>
        }
      </div>
    }

    @if (guildId(); as gid) {
      <!-- Server view: tabbed (pill-style). -->
      <nav class="flex gap-1.5 overflow-x-auto overflow-y-hidden pb-1">
        @for (t of serverTabs(); track t.id) {
          <button
            type="button"
            (click)="tab.set(t.id)"
            class="flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition-colors"
            [class.bg-primary-500/15]="tab() === t.id"
            [class.text-primary-300]="tab() === t.id"
            [class.text-surface-400]="tab() !== t.id"
            [class.hover:bg-surface-800/60]="tab() !== t.id"
            [class.hover:text-surface-100]="tab() !== t.id"
          >
            <i [class]="'pi text-xs ' + t.icon"></i>{{ t.labelKey | translate }}
          </button>
        }
      </nav>

      <div class="mt-6">
        @switch (tab()) {
          @case ('stats') {
            <ng-container [ngTemplateOutlet]="cardsPanel" />
            <div class="mt-8">
              <ng-container [ngTemplateOutlet]="heatmapSection" [ngTemplateOutletContext]="{ points: timeline(), titleKey: 'dashboard.activity' }" />
            </div>
          }
          @case ('activity') {
            <ng-container [ngTemplateOutlet]="heatmapSection" [ngTemplateOutletContext]="{ points: serverTimeline(), titleKey: 'dashboard.serverActivity' }" />
            <div class="mt-8">
              <app-active-members [guildId]="gid" [showEmpty]="true" />
            </div>
          }
          @case ('leaderboard') {
            <app-ranking [guildId]="gid" />
          }
          @case ('settings') {
            <app-server-settings [guildId]="gid" />
            <div class="mt-6">
              <app-member-admin [guildId]="gid" />
            </div>
          }
        }
      </div>
    } @else {
      <!-- Total / session view: no tabs — cards then personal heatmap. -->
      <div class="mt-6">
        <ng-container [ngTemplateOutlet]="cardsPanel" />
      </div>
      <div class="mt-8">
        <ng-container [ngTemplateOutlet]="heatmapSection" [ngTemplateOutletContext]="{ points: timeline(), titleKey: 'dashboard.activity' }" />
      </div>
    }

    <!-- KPI cards. -->
    <ng-template #cardsPanel>
      @if (isSession() && !stats()?.isLive) {
        <div class="rounded-3xl border border-dashed border-surface-800 p-10 text-center text-surface-400">
          <i class="pi pi-headphones mb-3 block text-3xl text-surface-600"></i>
          {{ 'session.none' | translate }}
        </div>
      } @else if (stats(); as s) {
        @if (!isSession()) {
          <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p class="text-xs text-surface-500">
              @if (hasPeriod()) { {{ 'period.allTimeNote' | translate }} }
            </p>
            <app-period-picker [years]="years()" [value]="period()" (valueChange)="period.set($event)" />
          </div>
        }
        <div appReveal class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <app-stat-card stat="time_connected" [label]="'stats.connected' | translate" [value]="s.time_connected | duration" [liveMs]="liveSession()?.stats?.time_connected ?? null" [metrics]="metricsFor(s.time_connected, s.time_connected, s.count_connected, s.max_connected, false)" />
          <app-stat-card stat="time_muted" [label]="'stats.muted' | translate" [value]="s.time_muted | duration" [liveMs]="liveSession()?.stats?.time_muted ?? null" [metrics]="metricsFor(s.time_muted, s.time_connected, s.count_muted, s.max_muted, true)" />
          <app-stat-card stat="time_deafened" [label]="'stats.deafened' | translate" [value]="s.time_deafened | duration" [liveMs]="liveSession()?.stats?.time_deafened ?? null" [metrics]="metricsFor(s.time_deafened, s.time_connected, s.count_deafened, s.max_deafened, true)" />
          <app-stat-card stat="time_screen_sharing" [label]="'stats.screen' | translate" [value]="s.time_screen_sharing | duration" [liveMs]="liveSession()?.stats?.time_screen_sharing ?? null" [metrics]="metricsFor(s.time_screen_sharing, s.time_connected, s.count_screen_sharing, s.max_screen_sharing, true)" />
          <app-stat-card stat="time_camera" [label]="'stats.camera' | translate" [value]="s.time_camera | duration" [liveMs]="liveSession()?.stats?.time_camera ?? null" [metrics]="metricsFor(s.time_camera, s.time_connected, s.count_camera, s.max_camera, true)" />
          @if (!isSession() && !hasPeriod()) {
            <app-stat-card stat="daily_streak" [label]="'stats.streakTitle' | translate" [value]="s.daily_streak + ' d'" [metrics]="[{ labelKey: 'stats.maxStreak', value: s.max_daily_streak + ' d' }]" />
            <app-stat-card stat="count_switch" [label]="'stats.switches' | translate" [value]="s.count_switch.toString()" />
          }
        </div>
      } @else {
        <p class="text-surface-400">{{ 'dashboard.loading' | translate }}</p>
      }
    </ng-template>

    <!-- Reusable activity-heatmap section: pass { points, titleKey } via context. -->
    <ng-template #heatmapSection let-points="points" let-titleKey="titleKey">
      @if (!isSession()) {
        <section appReveal>
          <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-lg font-semibold text-surface-0">{{ titleKey | translate }}</h2>
            <div class="flex flex-wrap items-center gap-2">
            @if (guildId() && tab() === 'activity') {
              <app-period-picker [years]="years()" [value]="period()" (valueChange)="period.set($event)" />
            }
            <p-select
              [options]="statOptions"
              optionLabel="label"
              optionValue="value"
              [ngModel]="selectedStat()"
              (ngModelChange)="selectedStat.set($event)"
              size="small"
            />
            </div>
          </div>
          <div class="card p-4">
            <app-heatmap [points]="points" [year]="period().year" [month]="period().month" />
          </div>
          @if (period().year != null) {
            <div class="card mt-4 p-4">
              <div class="mb-3 flex items-center justify-between text-sm">
                <span class="font-medium text-surface-200">{{ 'period.byMonth' | translate }} · {{ period().year }}</span>
                @if (tab() === 'activity' && guildId() && serverYearActive() !== null) {
                  <span class="text-xs text-surface-500">{{ 'period.activeMembers' | translate }} : {{ serverYearActive() }}</span>
                }
              </div>
              <app-monthly-bars
                [values]="tab() === 'activity' && guildId() ? serverMonthlyValues() : monthlyValues()"
                [selected]="period().month"
                (monthClick)="period.set({ year: period().year, month: $event })"
              />
            </div>
          }
        </section>
      }
    </ng-template>
  `,
})
export class DashboardComponent {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly ws = inject(WsService);
  private readonly visibility = inject(VisibilityService);

  /** Bound from the route param on /server/:guildId; undefined for global/session. */
  readonly guildId = input<string>();
  /** Bound from static route data: 'session' on the /session route. */
  readonly mode = input<string>();
  readonly selectedStat = signal<TimelineStat>('time_connected');
  /** Calendar period (UTC) for cards, heatmap and monthly bars. */
  readonly period = signal<StatPeriod>(ALL_TIME);
  readonly hasPeriod = computed(() => this.period().year != null);

  readonly isSession = computed(() => this.mode() === 'session');
  /** Year whose Wrapped is promoted: current year in December, previous one in January. */
  readonly wrappedYear = computed<number | null>(() => {
    const now = new Date();
    const m = now.getUTCMonth();
    return m === 11 ? now.getUTCFullYear() : m === 0 ? now.getUTCFullYear() - 1 : null;
  });

  /** The guild being viewed (with its icon), or null for the total/session views. */
  readonly guild = computed(() => {
    const gid = this.guildId();
    if (!gid) return null;
    return this.auth.me()?.guilds.find((g) => g.id === gid) ?? null;
  });

  /** Initial letter shown in the header when a guild has no icon. */
  readonly guildInitial = computed(() => {
    const g = this.guild();
    return g && !g.icon ? (g.name || '?').charAt(0) : null;
  });

  /** Header icon for the total/session views (guilds use their avatar instead). */
  readonly headerIcon = computed(() => {
    if (this.guild()) return null;
    return this.isSession() ? 'pi-circle-fill' : 'pi-home';
  });

  /** True when viewing a server the user manages (Discord admin/owner OR local manager). */
  readonly isGuildAdmin = computed(() => {
    const gid = this.guildId();
    if (!gid) return false;
    const g = this.auth.me()?.guilds.find((x) => x.id === gid);
    return (g?.isAdmin ?? false) || (g?.localAdmin ?? false);
  });

  // Server-view tabs (Settings only for admins).
  readonly tab = signal<ServerTab>('stats');
  readonly serverTabs = computed<TabDef[]>(() => {
    const tabs: TabDef[] = [
      { id: 'stats', labelKey: 'server.tabs.stats', icon: 'pi-chart-bar' },
      { id: 'activity', labelKey: 'server.tabs.activity', icon: 'pi-calendar' },
      { id: 'leaderboard', labelKey: 'server.tabs.leaderboard', icon: 'pi-trophy' },
    ];
    if (this.isGuildAdmin()) tabs.push({ id: 'settings', labelKey: 'server.tabs.settings', icon: 'pi-cog' });
    return tabs;
  });

  private readonly durationPipe = new DurationPipe();

  /** A part's share of connected time, as a rounded percentage string (or empty). */
  pct(part: number, whole: number): string {
    if (!whole || whole <= 0) return '';
    return Math.round((part / whole) * 100) + '%';
  }

  /** Labelled sub-metrics for a stat card: share of connected, session count, longest session. */
  metricsFor(part: number, whole: number, count: number, maxMs: number, withPercent: boolean): StatMetric[] {
    const metrics: StatMetric[] = [];
    if (withPercent) {
      const p = this.pct(part, whole);
      if (p) metrics.push({ labelKey: 'stats.share', value: p });
    }
    if (this.hasPeriod()) return metrics; // counts/records are all-time only
    if (count > 0) metrics.push({ labelKey: 'stats.sessions', value: `${count}` });
    if (maxMs > 0) metrics.push({ labelKey: 'stats.longest', value: this.durationPipe.transform(maxMs) ?? '' });
    return metrics;
  }

  readonly statOptions: StatOption[] = [
    { label: 'Connected', value: 'time_connected' },
    { label: 'Muted', value: 'time_muted' },
    { label: 'Deafened', value: 'time_deafened' },
    { label: 'Screen sharing', value: 'time_screen_sharing' },
    { label: 'Camera', value: 'time_camera' },
  ];

  private readonly refresh$ = new Subject<void>();
  private readonly guildId$ = toObservable(this.guildId);
  private readonly mode$ = toObservable(this.mode);
  private readonly selectedStat$ = toObservable(this.selectedStat);
  private readonly period$ = toObservable(this.period);
  private readonly tab$ = toObservable(this.tab);
  /** The heatmap shows a whole year when one is picked (month only highlights). */
  private readonly yearRange$ = this.period$.pipe(
    map((p) => (p.year != null ? periodRange({ year: p.year, month: null }) : {})),
    distinctUntilChanged((a, b) => a.from === b.from && a.to === b.to),
  );
  private readonly year$ = this.period$.pipe(map((p) => p.year), distinctUntilChanged());

  /** Years offered by the picker: server-wide on the Activity tab, personal otherwise. */
  readonly years = toSignal(
    combineLatest([this.mode$, this.guildId$, this.tab$]).pipe(
      switchMap(([mode, gid, tab]) => {
        if (mode === 'session') return of<number[]>([]);
        const req = gid && tab === 'activity' ? this.api.guildYears(gid) : this.api.statsYears(gid);
        return req.pipe(map((r) => r.years), catchError(() => of([new Date().getUTCFullYear()])));
      }),
    ),
    { initialValue: [] as number[] },
  );

  readonly stats = toSignal(
    combineLatest([this.mode$, this.guildId$, this.period$, this.refresh$.pipe(startWith(undefined))]).pipe(
      switchMap(([mode, gid, period]) => {
        if (mode === 'session') return this.api.sessionStats().pipe(map((r) => r.stats));
        if (gid) return this.api.guildStats(gid, period).pipe(map((r) => r.stats));
        return this.api.globalStats(period).pipe(map((r) => r.stats));
      }),
    ),
    { initialValue: null },
  );

  readonly timeline = toSignal(
    combineLatest([this.mode$, this.guildId$, this.selectedStat$, this.yearRange$, this.refresh$.pipe(startWith(undefined))]).pipe(
      switchMap(([mode, gid, stat, range]) =>
        mode === 'session' ? of([]) : this.api.timeline({ guildId: gid, stat, ...range }).pipe(map((r) => r.points)),
      ),
    ),
    { initialValue: [] },
  );

  private readonly monthly = toSignal(
    combineLatest([this.mode$, this.guildId$, this.year$, this.refresh$.pipe(startWith(undefined))]).pipe(
      switchMap(([mode, gid, year]) =>
        mode === 'session' || year == null
          ? of(null)
          : this.api.statsMonthly(year, gid).pipe(catchError(() => of(null))),
      ),
    ),
    { initialValue: null },
  );

  /** Personal monthly values of the selected stat (12 entries). */
  readonly monthlyValues = computed(() => {
    const stat = this.selectedStat();
    return (this.monthly()?.months ?? []).map((m) => m.totals[stat]);
  });

  private readonly serverMonthly = toSignal(
    combineLatest([this.guildId$, this.year$, this.selectedStat$, this.refresh$.pipe(startWith(undefined))]).pipe(
      switchMap(([gid, year, stat]) =>
        !gid || year == null ? of(null) : this.api.guildMonthly(gid, year, stat).pipe(catchError(() => of(null))),
      ),
    ),
    { initialValue: null },
  );

  readonly serverMonthlyValues = computed(() => (this.serverMonthly()?.months ?? []).map((m) => m.value));
  readonly serverYearActive = computed(() => this.serverMonthly()?.yearActiveUsers ?? null);

  // Server-wide activity heatmap (anonymous aggregate), for the "Server" scope of
  // the activity heatmap. Follows the selected stat.
  readonly serverTimeline = toSignal(
    combineLatest([this.guildId$, this.selectedStat$, this.yearRange$, this.refresh$.pipe(startWith(undefined))]).pipe(
      switchMap(([gid, stat, range]) =>
        gid ? this.api.guildTimeline(gid, stat, range).pipe(map((r) => r.points), catchError(() => of<TimelinePoint[]>([]))) : of<TimelinePoint[]>([]),
      ),
    ),
    { initialValue: [] as TimelinePoint[] },
  );


  // Poll the current voice session (and refresh on live WS events). Surfaces the
  // live banner on the total dashboard, or on the per-server dashboard when the
  // ongoing session is in that guild.
  private readonly session = toSignal(
    combineLatest([this.visibility.pollTimer(20000), this.refresh$.pipe(startWith(undefined))]).pipe(
      switchMap(() => this.api.sessionStats().pipe(catchError(() => of(null)))),
    ),
    { initialValue: null },
  );

  readonly liveSession = computed(() => {
    if (this.isSession()) return null;
    const s = this.session();
    if (!s?.active) return null;
    const gid = this.guildId();
    if (gid && !s.guildIds.includes(gid)) return null;
    return s;
  });

  readonly title = computed(() => {
    if (this.isSession()) return 'Session';
    const gid = this.guildId();
    if (!gid) return 'Total';
    const guild = this.auth.me()?.guilds.find((g) => g.id === gid);
    return guild?.name ?? gid;
  });

  readonly subtitleKey = computed(() => {
    if (this.isSession()) return 'session.subtitle';
    return this.guildId() ? 'dashboard.subtitleServer' : 'dashboard.subtitleTotal';
  });

  constructor() {
    // A new scope (server / total) starts back on all-time.
    this.guildId$.pipe(takeUntilDestroyed()).subscribe(() => this.period.set(ALL_TIME));
    // Live: re-fetch (throttled) on own voice events, guild-wide activity pings,
    // and on every (re)connect to catch up on anything missed during a gap.
    merge(this.ws.events, this.ws.guildActivity)
      .pipe(auditTime(500), takeUntilDestroyed())
      .subscribe(() => this.refresh$.next());
    this.ws.opened.pipe(takeUntilDestroyed()).subscribe(() => this.refresh$.next());
  }

  export(format: 'json' | 'csv'): void {
    // Full-page navigation so the browser handles the file download (the session
    // cookie is sent automatically).
    window.location.href = this.api.exportUrl(format, this.guildId());
  }
}
