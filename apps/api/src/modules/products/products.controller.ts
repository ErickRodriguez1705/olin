import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import {
  CreateProductSchema,
  ProductListQuerySchema,
  ProductLookupQuerySchema,
  SetProductActiveSchema,
  SkuAvailableQuerySchema,
  UpdateProductSchema,
  type CreateProduct,
  type ProductListQuery,
  type SetProductActive,
  type UpdateProduct,
} from '@ik/contracts';
import type { Request } from 'express';
import { Can } from '../../common/decorators/can.decorator.js';
import { UuidParam } from '../../common/pipes/uuid-param.pipe.js';
import { ZodPipe } from '../../common/pipes/zod.pipe.js';
import { ProductsService } from './products.service.js';

@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Can('product.view')
  @Get()
  list(@Query(new ZodPipe(ProductListQuerySchema)) q: ProductListQuery) {
    return this.products.list(q);
  }

  /** Búsqueda corta por SKU o nombre (formulario de movimientos). */
  @Can('movement.view')
  @Get('lookup')
  lookup(@Query(new ZodPipe(ProductLookupQuerySchema)) q: { q: string; limit: number }) {
    return this.products.lookup(q.q, q.limit);
  }

  /** Disponibilidad del SKU mientras el usuario escribe. */
  @Can('product.manage')
  @Get('sku-available')
  skuAvailable(@Query(new ZodPipe(SkuAvailableQuerySchema)) q: { sku: string; excludeId?: string }) {
    return this.products.skuAvailable(q.sku, q.excludeId);
  }

  @Can('product.view')
  @Get(':id')
  detail(@Param('id', UuidParam) id: string) {
    return this.products.detail(id);
  }

  @Can('product.manage')
  @Post()
  create(@Body(new ZodPipe(CreateProductSchema)) dto: CreateProduct, @Req() req: Request) {
    return this.products.create(dto, req);
  }

  @Can('product.manage')
  @Patch(':id')
  update(@Param('id', UuidParam) id: string, @Body(new ZodPipe(UpdateProductSchema)) dto: UpdateProduct, @Req() req: Request) {
    return this.products.update(id, dto, req);
  }

  @Can('product.manage')
  @Patch(':id/active')
  setActive(@Param('id', UuidParam) id: string, @Body(new ZodPipe(SetProductActiveSchema)) dto: SetProductActive, @Req() req: Request) {
    return this.products.setActive(id, dto.active, dto.version, req);
  }
}
