import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { CreatePhotoDto } from './dto/create-photo.dto';
import { UpdatePhotoDto } from './dto/update-photo.dto';
import { PhotosService } from './photos.service';

@UseGuards(JwtAuthGuard)
@Controller('products/:productId/photos')
export class PhotosController {
  constructor(private readonly photosService: PhotosService) {}

  @Get()
  findAll(@Param('productId') productId: string) {
    return this.photosService.findAll(productId);
  }

  @Post()
  create(
    @Param('productId') productId: string,
    @Body() dto: CreatePhotoDto,
  ) {
    return this.photosService.create(productId, dto);
  }

  @Patch(':photoId')
  update(
    @Param('photoId') photoId: string,
    @Body() dto: UpdatePhotoDto,
  ) {
    return this.photosService.update(photoId, dto);
  }

  @Post(':photoId/set-primary')
  setPrimary(@Param('photoId') photoId: string) {
    return this.photosService.setPrimary(photoId);
  }

  @Delete(':photoId')
  remove(@Param('photoId') photoId: string) {
    return this.photosService.remove(photoId);
  }
}
