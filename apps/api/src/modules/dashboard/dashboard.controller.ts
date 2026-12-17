import { Controller, Get, Query } from '@nestjs/common';
import { StockTrendQuerySchema } from '@ik/contracts';
import { Can } from '../../common/decorators/can.decorator.js';
import { ZodPipe } from '../../common/pipes/zod.pipe.js';
import { DashboardService } from './dashboard.service.js';

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Can('dashboard.view')
  @Get('kpis')
  kpis() {
    return this.dashboard.kpis();
  }

  @Can('dashboard.view')
  @Get('stock-trend')
  stockTrend(@Query(new ZodPipe(StockTrendQuerySchema)) q: { days: number }) {
    return this.dashboard.stockTrend(q.days);
  }

  @Can('dashboard.view')
  @Get('status-distribution')
  statusDistribution() {
    return this.dashboard.statusDistribution();
  }
}
