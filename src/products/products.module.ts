import { Module } from '@nestjs/common';
import { PhotosController } from './photos/photos.controller';
import { PhotosService } from './photos/photos.service';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';
import { VariantsController } from './variants/variants.controller';
import { VariantsService } from './variants/variants.service';

@Module({
  controllers: [ProductsController, VariantsController, PhotosController],
  providers: [ProductsService, VariantsService, PhotosService],
  exports: [ProductsService],
})
export class ProductsModule {}
