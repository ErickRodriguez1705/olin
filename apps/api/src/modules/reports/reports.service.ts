import { Injectable } from '@nestjs/common';
import {
  MOVEMENT_TYPE_LABELS,
  REPORT_EXPORT_LIMIT,
  REPORT_PREVIEW_LIMIT,
  type ReportColumn,
  type ReportKind,
  type ReportQuery,
  type ReportResult,
} from '@ik/contracts';
import type { Request, Response } from 'express';
import { LIMA } from '../../common/util/sql.js';
import { DbService } from '../../database/db.service.js';
import { AuditService } from '../audit/audit.service.js';
import { csvHeader, csvRow } from './csv.js';
import { buildReport, type BuiltReport } from './report-definitions.js';
import { buildXlsx } from './xlsx.js';

const BATCH = 1000;

const dmy = (iso: string) => iso.split('-').reverse().join('/');

function project(columns: ReportColumn[], row: Record<string, unknown>) {
  const out: Record<string, string | number | null> = {};
  for (const c of columns) out[c.key] = (row[c.key] as string | number | null) ?? null;
  return out;
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  async preview(kind: ReportKind, q: ReportQuery, req: Request): Promise<ReportResult> {
    const r = buildReport(kind, q);
    const [rows, count, totals, subtitle] = await Promise.all([
      this.db.query(`${r.sql} LIMIT ${REPORT_PREVIEW_LIMIT}`, r.params),
      this.db.one<{ n: number }>(`SELECT count(*)::int AS n FROM (${r.sql}) t`, r.params),
      this.totals(r),
      this.subtitle(q, req),
    ]);
    return {
      kind,
      title: r.title,
      subtitle,
      columns: r.columns,
      rows: rows.map((row) => project(r.columns, row)),
      total: count?.n ?? 0,
      totals,
    };
  }

  /** Exporta en lotes con un cursor del servidor, sobre una foto consistente de los datos. */
  async export(kind: ReportKind, q: ReportQuery, format: 'csv' | 'xlsx', req: Request, res: Response): Promise<void> {
    const r = buildReport(kind, q);
    const [totals, subtitle] = await Promise.all([this.totals(r), this.subtitle(q, req)]);
    const stamp = new Intl.DateTimeFormat('sv-SE', { timeZone: LIMA, dateStyle: 'short' }).format(new Date());
    const filename = `olin-${kind}-${stamp}.${format}`;
    let count = 0;
    let truncated = false;

    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN READ ONLY ISOLATION LEVEL REPEATABLE READ');
      await client.query(`DECLARE rpt NO SCROLL CURSOR FOR ${r.sql}`, r.params);

      async function* batches() {
        while (true) {
          const res = await client.query<Record<string, unknown>>(`FETCH ${BATCH} FROM rpt`);
          if (!res.rows.length) return;
          for (const row of res.rows) {
            if (count >= REPORT_EXPORT_LIMIT) {
              truncated = true;
              return;
            }
            count++;
            yield row;
          }
        }
      }

      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      if (format === 'csv') {
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        // BOM para que Excel abra bien las tildes.
        res.write('\uFEFF' + csvHeader(r.columns));
        let chunk = '';
        for await (const row of batches()) {
          chunk += csvRow(r.columns, row);
          if (chunk.length > 64_000) {
            if (!res.write(chunk)) await new Promise((ok) => res.once('drain', ok));
            chunk = '';
          }
        }
        if (Object.keys(totals).length) {
          chunk += csvRow(r.columns, { ...totals, [r.columns[0]!.key]: 'Total' });
        }
        res.end(chunk);
      } else {
        const rows: Record<string, unknown>[] = [];
        for await (const row of batches()) rows.push(row);
        const file = buildXlsx({ title: r.title, subtitle, columns: r.columns, rows, totals });
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Length', String(file.length));
        res.end(file);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    await this.audit.log(req, {
      action: 'report.export',
      entityType: 'report',
      entityId: kind,
      after: { format, filters: q, rows: count, truncated },
    });
  }

  private async totals(r: BuiltReport): Promise<Record<string, string>> {
    if (!r.sumKeys.length) return {};
    const row = await this.db.one<Record<string, string | null>>(
      `SELECT ${r.sumKeys.map((k) => `sum("${k}")::text AS "${k}"`).join(', ')} FROM (${r.sql}) t`,
      r.params,
    );
    const out: Record<string, string> = {};
    for (const k of r.sumKeys) if (row?.[k] != null) out[k] = row[k]!;
    return out;
  }

  private async subtitle(q: ReportQuery, req: Request): Promise<string> {
    const parts: string[] = [];
    if (q.from || q.to) parts.push(`Periodo: ${q.from ? dmy(q.from) : 'inicio'} al ${q.to ? dmy(q.to) : 'hoy'}`);
    if (q.productId) {
      const p = await this.db.one<{ sku: string; name: string }>('SELECT sku, name FROM products WHERE id = $1', [q.productId]);
      if (p) parts.push(`Producto: ${p.sku} ${p.name}`);
    }
    if (q.categoryId) {
      const c = await this.db.one<{ name: string }>('SELECT name FROM categories WHERE id = $1', [q.categoryId]);
      if (c) parts.push(`Categoría: ${c.name}`);
    }
    if (q.type) parts.push(`Tipo: ${MOVEMENT_TYPE_LABELS[q.type]}`);
    const now = new Intl.DateTimeFormat('es-PE', {
      timeZone: LIMA, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(new Date());
    parts.push(`Generado el ${now} por ${req.user?.fullName ?? 'usuario'}`);
    return parts.join(' · ');
  }
}
