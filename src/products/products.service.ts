import { Injectable, NotFoundException } from '@nestjs/common';
import { ProductStatus } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { TenantContextService } from '../tenant/tenant-context.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';

export interface PaginationQuery {
  page?: number;
  limit?: number;
}

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContextService,
  ) {}

  async create(dto: CreateProductDto) {
    const tenantId = this.tenantContext.getTenantId() as string;
    return this.prisma.product.create({
      data: {
        name: dto.name,
        category: dto.category,
        genderTarget: dto.genderTarget,
        description: dto.description,
        status: dto.status ?? ProductStatus.RASCUNHO,
        tenantId,
      },
    });
  }

  async findAll({ page = 1, limit = 20 }: PaginationQuery = {}) {
    const clampedLimit = Math.min(limit, 100);
    const skip = (page - 1) * clampedLimit;

    const [data, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({ skip, take: clampedLimit, orderBy: { createdAt: 'desc' } }),
      this.prisma.product.count(),
    ]);

    return { data, total };
  }

  async findOne(id: string) {
    return this.prisma.product.findFirst({ where: { id } });
  }

  async update(id: string, dto: UpdateProductDto) {
    await this.ensureExists(id);
    return this.prisma.product.update({ where: { id }, data: dto });
  }

  async remove(id: string): Promise<void> {
    await this.ensureExists(id);
    await this.prisma.product.delete({ where: { id } });
  }

  private async ensureExists(id: string) {
    const product = await this.prisma.product.findFirst({ where: { id } });
    if (!product) throw new NotFoundException(`Produto não encontrado`);
    return product;
  }
}
