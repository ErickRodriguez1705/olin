import { Module } from '@nestjs/common';
import { CatalogsController } from './catalogs.controller.js';
import { ProductsController } from './products.controller.js';
import { ProductsService } from './products.service.js';

@Module({
  controllers: [ProductsController, CatalogsController],
  providers: [ProductsService],
})
export class ProductsModule {}
