import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, combineLatest, forkJoin, map, of, switchMap } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { NgTemplateOutlet } from '@angular/common';
import { TableModule } from 'primeng/table';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { TranslatePipe } from '@ngx-translate/core';
import { ApiService } from '@core/api/api.service';
import { AuthService } from '@core/auth/auth.service';
import { AggregateMonthlyResponse, GuildRosterResponse, MemberMonthlyResponse, RosterMember } from '@core/api/models';
import { DurationPipe } from '@shared/pipes/duration.pipe';
import { ALL_TIME, PeriodPickerComponent, periodRange, StatPeriod } from '@shared/period-picker/period-picker.component';
import { MonthlyBarsComponent } from '@shared/monthly-bars/monthly-bars.component';

interface PeriodSummary {
  total: number;
  active: number;
  /** Change vs the previous period, in % (null when the previous one is empty). */
  totalDelta: number | null;
  activeDelta: number | null;
}

@Component({
  selector: 'app-member-admin',
  standalone: true,
  imports: [NgTemplateOutlet, FormsModule, TableModule, ToggleSwitchModule, TranslatePipe, DurationPipe, PeriodPickerComponent, MonthlyBarsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card p-5">
      <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 class="text-base font-semibold text-surface-0">{{ 'members.title' | translate }}</h2>
          @if (roster(); as r) {
            <p class="mt-0.5 text-xs text-surface-500">
              {{ 'members.total' | translate }}: <span class="text-surface-300">{{ r.total }}</span>
              · {{ 'members.private' | translate }}: <span class="text-surface-300">{{ r.privateCount }}</span>
              · {{ 'members.admins' | translate }}: <span class="text-surface-300">{{ r.adminCount }}</span>
            </p>
          }
        </div>
        <app-period-picker [years]="years()" [value]="period()" (valueChange)="period.set($event)" />
      </div>

      @if (summary(); as sm) {
        <div class="mb-4 grid grid-cols-2 gap-3">
          <div class="rounded-xl bg-surface-800/50 p-3">
            <div class="text-[11px] uppercase text-surface-500">{{ 'period.periodTime' | translate }}</div>
            <div class="mt-1 text-lg font-semibold text-surface-0">{{ sm.total | duration }}</div>
            <ng-container [ngTemplateOutlet]="delta" [ngTemplateOutletContext]="{ $implicit: sm.totalDelta }" />
          </div>
          <div class="rounded-xl bg-surface-800/50 p-3">
            <div class="text-[11px] uppercase text-surface-500">{{ 'period.activeMembers' | translate }}</div>
            <div class="mt-1 text-lg font-semibold text-surface-0">{{ sm.active }}</div>
            <ng-container [ngTemplateOutlet]="delta" [ngTemplateOutletContext]="{ $implicit: sm.activeDelta }" />
          </div>
        </div>
      }
      <ng-template #delta let-d>
        @if (d !== null) {
          <div class="text-xs" [class.text-emerald-400]="d >= 0" [class.text-rose-400]="d < 0">
            {{ d >= 0 ? '+' : '' }}{{ d }}% <span class="text-surface-500">{{ 'members.vsPrevious' | translate }}</span>
          </div>
        }
      </ng-template>

      @if (roster(); as r) {
        <p-table
          #dt
          [value]="r.members"
          [paginator]="true"
          [rows]="10"
          [rowsPerPageOptions]="[50, 100, 250]"
          sortField="lastActivity"
          [sortOrder]="-1"
          [globalFilterFields]="['name', 'userId']"
          styleClass="text-sm"
        >
          <ng-template pTemplate="caption">
            <input
              type="text"
              (input)="dt.filterGlobal($any($event.target).value, 'contains')"
              [placeholder]="'members.search' | translate"
              class="w-full rounded-lg border border-surface-700 bg-surface-900 px-3 py-2 text-sm text-surface-100 outline-none focus:border-primary-500 sm:w-72"
            />
          </ng-template>

          <ng-template pTemplate="header">
            <tr>
              <th class="text-left">{{ 'members.member' | translate }}</th>
              @if (hasPeriod()) {
                <th pSortableColumn="periodTime" class="text-left">
                  {{ 'period.periodTime' | translate }} <p-sortIcon field="periodTime" />
                </th>
              }
              <th pSortableColumn="lastActivity" class="text-left">
                {{ 'members.lastActivity' | translate }} <p-sortIcon field="lastActivity" />
              </th>
              @if (isOwner()) {
                <th class="text-center">{{ 'members.admin' | translate }}</th>
              }
            </tr>
          </ng-template>

          <ng-template pTemplate="body" let-m>
            <tr class="cursor-pointer hover:bg-surface-800/40" (click)="selectMember(m)">
              <td>
                <div class="flex items-center gap-2.5 py-1">
                  @if (m.avatar) {
                    <img [src]="m.avatar" alt="" class="h-8 w-8 shrink-0 rounded-full object-cover" />
                  } @else {
                    <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-700 text-xs font-medium text-surface-200">{{ initials(m) }}</span>
                  }
                  <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <span class="truncate font-medium text-surface-100">{{ displayName(m) }}</span>
                      @if (m.isOwner) {
                        <span class="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300">{{ 'members.owner' | translate }}</span>
                      }
                      @if (m.localAdmin && !m.isOwner) {
                        <span class="rounded bg-primary-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-primary-300">{{ 'members.adminTag' | translate }}</span>
                      }
                      @if (m.isPrivate) {
                        <span class="rounded bg-surface-700 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-surface-300"><i class="pi pi-eye-slash text-[9px]"></i> {{ 'members.privateTag' | translate }}</span>
                      }
                    </div>
                    <div class="truncate font-mono text-[11px] text-surface-500">{{ m.userId }}</div>
                  </div>
                </div>
              </td>
              @if (hasPeriod()) {
                <td class="whitespace-nowrap text-surface-200">{{ m.periodTime ? (m.periodTime | duration) : '—' }}</td>
              }
              <td class="whitespace-nowrap text-surface-300">
                {{ lastActivityLabel(m.lastActivity) ?? ('members.never' | translate) }}
              </td>
              @if (isOwner()) {
                <td class="text-center" (click)="$event.stopPropagation()">
                  @if (m.isOwner) {
                    <i class="pi pi-crown text-amber-400" [title]="'members.owner' | translate"></i>
                  } @else {
                    <span class="inline-flex origin-center scale-90">
                      <p-toggleswitch [ngModel]="m.localAdmin" (ngModelChange)="toggleAdmin(m, $event)" [disabled]="saving()" />
                    </span>
                  }
                </td>
              }
            </tr>
          </ng-template>

          <ng-template pTemplate="emptymessage">
            <tr>
              <td [attr.colspan]="(isOwner() ? 3 : 2) + (hasPeriod() ? 1 : 0)" class="py-6 text-center text-surface-500">{{ 'members.empty' | translate }}</td>
            </tr>
          </ng-template>
        </p-table>
      } @else {
        <p class="text-sm text-surface-400">{{ 'dashboard.loading' | translate }}</p>
      }

      @if (selected(); as sel) {
        <div class="mt-4 rounded-xl border border-surface-800 p-4">
          <div class="mb-3 flex items-center justify-between text-sm">
            <span class="font-medium text-surface-100">{{ displayName(sel) }} · {{ 'period.byMonth' | translate }} · {{ memberYear() }}</span>
            <button type="button" class="text-surface-500 hover:text-surface-200" (click)="selected.set(null)"><i class="pi pi-times"></i></button>
          </div>
          @if (memberMonthly(); as mm) {
            @if (mm.private) {
              <p class="text-sm text-surface-400"><i class="pi pi-eye-slash"></i> {{ 'members.privateDetail' | translate }}</p>
            } @else {
              <app-monthly-bars [values]="memberValues()" [selected]="period().month" />
            }
          } @else {
            <p class="text-sm text-surface-400">{{ 'dashboard.loading' | translate }}</p>
          }
        </div>
      }
    </section>
  `,
})
export class MemberAdminComponent {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  readonly guildId = input.required<string>();

  readonly roster = signal<GuildRosterResponse | null>(null);
  readonly saving = signal(false);
  readonly period = signal<StatPeriod>(ALL_TIME);
  readonly hasPeriod = computed(() => this.period().year != null);
  readonly selected = signal<RosterMember | null>(null);
  /** Year shown in the member breakdown: the picked one, else the current year. */
  readonly memberYear = computed(() => this.period().year ?? new Date().getUTCFullYear());

  private readonly guildId$ = toObservable(this.guildId);
  private readonly period$ = toObservable(this.period);

  readonly years = toSignal(
    this.guildId$.pipe(switchMap((gid) => this.api.guildYears(gid).pipe(map((r) => r.years), catchError(() => of<number[]>([]))))),
    { initialValue: [] as number[] },
  );

  /** Server totals + active members for the period, with the change vs the previous period. */
  readonly summary = toSignal(
    combineLatest([this.guildId$, this.period$]).pipe(
      switchMap(([gid, p]) => {
        if (p.year == null) return of(null);
        const y = p.year;
        return forkJoin([this.api.guildMonthly(gid, y), this.api.guildMonthly(gid, y - 1)]).pipe(
          map(([cur, prev]) => summarize(p, cur, prev)),
          catchError(() => of(null)),
        );
      }),
    ),
    { initialValue: null },
  );

  readonly memberMonthly = toSignal(
    combineLatest([this.guildId$, toObservable(this.selected), toObservable(this.memberYear)]).pipe(
      switchMap(([gid, m, year]) =>
        m ? this.api.adminMemberMonthly(gid, m.userId, year).pipe(catchError(() => of(null))) : of<MemberMonthlyResponse | null>(null),
      ),
    ),
    { initialValue: null },
  );

  readonly memberValues = computed(() => (this.memberMonthly()?.months ?? []).map((x) => x.totals.time_connected));

  /** Only the guild owner may grant/revoke the local admin role. */
  readonly isOwner = computed(() => {
    const r = this.roster();
    return !!r && this.auth.me()?.user.id === r.ownerId;
  });

  constructor() {
    combineLatest([this.guildId$, this.period$])
      .pipe(
        switchMap(([gid]) => this.api.guildRoster(gid, this.rosterRange())),
      )
      .subscribe((r) => this.roster.set(r));
    this.guildId$.subscribe(() => {
      this.period.set(ALL_TIME);
      this.selected.set(null);
    });
  }

  private rosterRange(): { from: number; to: number } | undefined {
    const { from, to } = periodRange(this.period());
    return from !== undefined && to !== undefined ? { from, to } : undefined;
  }

  selectMember(m: RosterMember): void {
    this.selected.set(this.selected()?.userId === m.userId ? null : m);
  }

  toggleAdmin(m: RosterMember, value: boolean): void {
    this.saving.set(true);
    this.api
      .setMemberAdmin(this.guildId(), m.userId, value)
      .pipe(switchMap(() => this.api.guildRoster(this.guildId(), this.rosterRange()))).subscribe({
      next: (r) => {
        this.roster.set(r);
        this.saving.set(false);
      },
      error: () => this.saving.set(false),
    });
  }

  displayName(m: RosterMember): string {
    return m.name || `@${m.userId.slice(-4)}`;
  }

  initials(m: RosterMember): string {
    return m.name?.trim().charAt(0).toUpperCase() || m.userId.slice(-2);
  }

  lastActivityLabel(ms: number): string | null {
    if (!ms || ms <= 0) return null;
    return new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }
}

function pctDelta(cur: number, prev: number): number | null {
  if (prev <= 0) return null;
  return Math.round(((cur - prev) / prev) * 100);
}

/** Period totals from monthly aggregates of the period's year and the year before. */
function summarize(p: StatPeriod, cur: AggregateMonthlyResponse, prev: AggregateMonthlyResponse): PeriodSummary {
  const sum = (r: AggregateMonthlyResponse): number => r.months.reduce((a, m) => a + m.value, 0);
  if (p.month == null) {
    const total = sum(cur);
    return {
      total,
      active: cur.yearActiveUsers,
      totalDelta: pctDelta(total, sum(prev)),
      activeDelta: pctDelta(cur.yearActiveUsers, prev.yearActiveUsers),
    };
  }
  const m = cur.months[p.month - 1];
  const before = p.month === 1 ? prev.months[11] : cur.months[p.month - 2];
  return {
    total: m.value,
    active: m.activeUsers,
    totalDelta: pctDelta(m.value, before.value),
    activeDelta: pctDelta(m.activeUsers, before.activeUsers),
  };
}
