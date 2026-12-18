import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { TenantContextService } from '../../tenant/tenant-context.service';
import { CreatePhotoDto } from './dto/create-photo.dto';
import { UpdatePhotoDto } from './dto/update-photo.dto';

@Injectable()
export class PhotosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContextService,
  ) {}

  async findAll(productId: string) {
    return this.prisma.productPhoto.findMany({ where: { productId }, orderBy: { createdAt: 'desc' } });
  }

  async create(productId: string, dto: CreatePhotoDto) {
    const tenantId = this.tenantContext.getTenantId() as string;

    if (dto.isPrimary) {
      return this.prisma.$transaction(async (tx) => {
        await tx.productPhoto.updateMany({
          where: { productId, isPrimary: true },
          data: { isPrimary: false },
        });
        return tx.productPhoto.create({
          data: { productId, tenantId, ...dto },
        });
      });
    }

    return this.prisma.productPhoto.create({
      data: { productId, tenantId, ...dto },
    });
  }

  async update(photoId: string, dto: UpdatePhotoDto) {
    await this.ensureExists(photoId);

    if (dto.isPrimary) {
      const photo = await this.prisma.productPhoto.findFirst({ where: { id: photoId } });
      if (!photo) throw new NotFoundException('Foto não encontrada');
      return this.prisma.$transaction(async (tx) => {
        await tx.productPhoto.updateMany({
          where: { productId: photo.productId, isPrimary: true },
          data: { isPrimary: false },
        });
        return tx.productPhoto.update({ where: { id: photoId }, data: dto });
      });
    }

    return this.prisma.productPhoto.update({ where: { id: photoId }, data: dto });
  }

  async setPrimary(photoId: string) {
    const photo = await this.prisma.productPhoto.findFirst({ where: { id: photoId } });
    if (!photo) throw new NotFoundException('Foto não encontrada');

    return this.prisma.$transaction(async (tx) => {
      await tx.productPhoto.updateMany({
        where: { productId: photo.productId, isPrimary: true },
        data: { isPrimary: false },
      });
      return tx.productPhoto.update({
        where: { id: photoId },
        data: { isPrimary: true },
      });
    });
  }

  async remove(photoId: string): Promise<void> {
    await this.ensureExists(photoId);
    await this.prisma.productPhoto.delete({ where: { id: photoId } });
  }

  private async ensureExists(id: string) {
    const photo = await this.prisma.productPhoto.findFirst({ where: { id } });
    if (!photo) throw new NotFoundException('Foto não encontrada');
    return photo;
  }
}
