import { Global, Module } from '@nestjs/common';
import { ENV, loadEnv } from '../config/env.js';
import { DbService } from './db.service.js';

@Global()
@Module({
  providers: [{ provide: ENV, useFactory: () => loadEnv() }, DbService],
  exports: [ENV, DbService],
})
export class DatabaseModule {}
