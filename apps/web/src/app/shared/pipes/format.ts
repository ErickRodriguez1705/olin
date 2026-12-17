import { Pipe, PipeTransform } from '@angular/core';

const LOCALE = 'es-PE';
const qtyFormatters = new Map<number, Intl.NumberFormat>();

/** Cantidades: llegan como string desde NUMERIC; se muestran sin ceros de relleno. */
@Pipe({ name: 'qty' })
export class QtyPipe implements PipeTransform {
  transform(value: string | number | null | undefined, maxDecimals = 3): string {
    if (value === null || value === undefined || value === '') return '—';
    let f = qtyFormatters.get(maxDecimals);
    if (!f) {
      f = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: maxDecimals });
      qtyFormatters.set(maxDecimals, f);
    }
    return f.format(Number(value));
  }
}

const money = new Intl.NumberFormat(LOCALE, { style: 'currency', currency: 'PEN', maximumFractionDigits: 2 });

@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  transform(value: string | number | null | undefined): string {
    if (value === null || value === undefined || value === '') return '—';
    return money.format(Number(value));
  }
}

const rtf = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' });
const dateFmt = new Intl.DateTimeFormat(LOCALE, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Lima' });

/** "hace 5 minutos", "ayer" o la fecha corta si pasó más de una semana. */
@Pipe({ name: 'relativeDate' })
export class RelativeDatePipe implements PipeTransform {
  transform(value: string | Date | null | undefined, now = Date.now()): string {
    if (!value) return '—';
    const d = typeof value === 'string' ? new Date(value) : value;
    const diffSec = Math.round((d.getTime() - now) / 1000);
    const abs = Math.abs(diffSec);
    if (abs < 60) return 'hace un momento';
    if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute');
    if (abs < 86_400) return rtf.format(Math.round(diffSec / 3600), 'hour');
    if (abs < 7 * 86_400) return rtf.format(Math.round(diffSec / 86_400), 'day');
    return dateFmt.format(d);
  }
}

export function formatDateTime(value: string): string {
  return dateFmt.format(new Date(value));
}
