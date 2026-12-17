import { BadRequestException, Controller, Get, Param, Query, Req, Res } from '@nestjs/common';
import { ExportQuerySchema, REPORT_KINDS, REPORTS, ReportQuerySchema, type ExportQuery, type ReportKind, type ReportQuery } from '@ik/contracts';
import type { Request, Response } from 'express';
import { Can } from '../../common/decorators/can.decorator.js';
import { ZodPipe } from '../../common/pipes/zod.pipe.js';
import { ReportsService } from './reports.service.js';

function kindOf(value: string): ReportKind {
  if (!(REPORT_KINDS as readonly string[]).includes(value)) {
    throw new BadRequestException({ error: 'NOT_FOUND', message: 'Ese reporte no existe' });
  }
  return value as ReportKind;
}

@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Can('report.view')
  @Get()
  list() {
    return REPORTS;
  }

  @Can('report.export')
  @Get(':kind/export')
  async export(@Param('kind') kind: string, @Query(new ZodPipe(ExportQuerySchema)) q: ExportQuery, @Req() req: Request, @Res() res: Response) {
    const { format, ...filters } = q;
    await this.reports.export(kindOf(kind), filters, format, req, res);
  }

  @Can('report.view')
  @Get(':kind')
  preview(@Param('kind') kind: string, @Query(new ZodPipe(ReportQuerySchema)) q: ReportQuery, @Req() req: Request) {
    return this.reports.preview(kindOf(kind), q, req);
  }
}
