import { ChangeDetectionStrategy, Component, computed, inject, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SelectModule } from 'primeng/select';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

/** A calendar period (UTC). year null = all-time; month only with a year. */
export interface StatPeriod {
  year: number | null;
  month: number | null;
}

export const ALL_TIME: StatPeriod = { year: null, month: null };

const DAY_MS = 86_400_000;

/** Inclusive day_timestamp bounds of a period, or {} for all-time. */
export function periodRange(p: StatPeriod): { from?: number; to?: number } {
  if (p.year == null) return {};
  if (p.month == null) return { from: Date.UTC(p.year, 0, 1), to: Date.UTC(p.year + 1, 0, 1) - DAY_MS };
  return { from: Date.UTC(p.year, p.month - 1, 1), to: Date.UTC(p.year, p.month, 1) - DAY_MS };
}

interface Opt {
  label: string;
  value: number | null;
}

/** Two compact selects: year (or all-time) and month (or whole year). */
@Component({
  selector: 'app-period-picker',
  standalone: true,
  imports: [FormsModule, SelectModule, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- Reversed: the year select stays put (right edge); the month select appears to its left. -->
    <div class="flex flex-row-reverse items-center gap-2">
      <p-select
        [options]="yearOptions()"
        optionLabel="label"
        optionValue="value"
        [ngModel]="value().year"
        (ngModelChange)="setYear($event)"
        size="small"
        [attr.aria-label]="'period.year' | translate"
      />
      @if (value().year != null && allowMonth()) {
        <p-select
          [options]="monthOptions()"
          optionLabel="label"
          optionValue="value"
          [ngModel]="value().month"
          (ngModelChange)="setMonth($event)"
          size="small"
          [attr.aria-label]="'period.month' | translate"
        />
      }
    </div>
  `,
})
export class PeriodPickerComponent {
  private readonly translate = inject(TranslateService);

  /** Years with data (newest first). */
  readonly years = input<number[]>([]);
  /** Offer the month select once a year is chosen. */
  readonly allowMonth = input(true);
  /** Offer the all-time entry. */
  readonly allowAll = input(true);
  readonly value = model<StatPeriod>(ALL_TIME);

  readonly yearOptions = computed<Opt[]>(() => {
    const opts: Opt[] = this.years().map((y) => ({ label: String(y), value: y }));
    if (this.allowAll()) opts.unshift({ label: this.translate.instant('period.all'), value: null });
    return opts;
  });

  readonly monthOptions = computed<Opt[]>(() => {
    const lang = this.translate.currentLang || this.translate.defaultLang || undefined;
    const fmt = new Intl.DateTimeFormat(lang, { month: 'long', timeZone: 'UTC' });
    const opts: Opt[] = [{ label: this.translate.instant('period.wholeYear'), value: null }];
    for (let m = 1; m <= 12; m++) opts.push({ label: fmt.format(Date.UTC(2000, m - 1, 1)), value: m });
    return opts;
  });

  setYear(year: number | null): void {
    this.value.set({ year, month: year == null ? null : this.value().month });
  }

  setMonth(month: number | null): void {
    this.value.set({ year: this.value().year, month });
  }
}
