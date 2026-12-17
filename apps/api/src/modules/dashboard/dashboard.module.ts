import { Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller.js';
import { DashboardService } from './dashboard.service.js';
import { SnapshotJob } from './snapshot.job.js';

@Module({ controllers: [DashboardController], providers: [DashboardService, SnapshotJob] })
export class DashboardModule {}
