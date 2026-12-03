import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { DurationPipe } from '@shared/pipes/duration.pipe';

interface Bar {
  month: number;
  label: string;
  value: number;
  heightPct: number;
  title: string;
}

/**
 * Twelve monthly bars for a year. Values are durations (ms) unless `unit` is
 * 'count'. Clicking a bar emits its month (1-12); clicking the selected one emits null.
 */
@Component({
  selector: 'app-monthly-bars',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex h-40 items-end gap-1.5 sm:gap-2">
      @for (b of bars(); track b.month) {
        <button
          type="button"
          class="group flex h-full flex-1 flex-col items-center justify-end gap-1"
          [title]="b.title"
          (click)="monthClick.emit(selected() === b.month ? null : b.month)"
        >
          <div
            class="w-full rounded-t-md transition-colors"
            [class.bg-primary-500]="selected() === null || selected() === b.month"
            [class.bg-primary-500/30]="selected() !== null && selected() !== b.month"
            [class.group-hover:bg-primary-400]="true"
            [style.height.%]="b.heightPct"
            [style.minHeight.px]="b.value > 0 ? 3 : 0"
          ></div>
          <span
            class="text-[10px] uppercase"
            [class.text-primary-300]="selected() === b.month"
            [class.text-surface-500]="selected() !== b.month"
          >{{ b.label }}</span>
        </button>
      }
    </div>
  `,
})
export class MonthlyBarsComponent {
  private readonly translate = inject(TranslateService);
  private readonly duration = new DurationPipe();

  /** 12 values, January first. */
  readonly values = input<number[]>([]);
  readonly unit = input<'duration' | 'count'>('duration');
  readonly selected = input<number | null>(null);
  readonly monthClick = output<number | null>();

  readonly bars = computed<Bar[]>(() => {
    const vals = this.values();
    const max = Math.max(0, ...vals);
    const lang = this.translate.currentLang || this.translate.defaultLang || undefined;
    const short = new Intl.DateTimeFormat(lang, { month: 'short', timeZone: 'UTC' });
    const long = new Intl.DateTimeFormat(lang, { month: 'long', timeZone: 'UTC' });
    return Array.from({ length: 12 }, (_, i) => {
      const value = vals[i] ?? 0;
      const date = Date.UTC(2000, i, 1);
      const shown = this.unit() === 'count' ? String(value) : (value > 0 ? this.duration.transform(value) : '0') ?? '0';
      return {
        month: i + 1,
        label: short.format(date).replace('.', ''),
        value,
        heightPct: max > 0 ? (value / max) * 100 : 0,
        title: `${long.format(date)} · ${shown}`,
      };
    });
  });
}
