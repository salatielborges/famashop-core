import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { TenantContextService } from '../../tenant/tenant-context.service';
import { CreateVariantDto } from './dto/create-variant.dto';
import { UpdateVariantDto } from './dto/update-variant.dto';

@Injectable()
export class VariantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContextService,
  ) {}

  async findAll(productId: string) {
    return this.prisma.productVariant.findMany({ where: { productId } });
  }

  async create(productId: string, dto: CreateVariantDto) {
    const tenantId = this.tenantContext.getTenantId() as string;
    try {
      return await this.prisma.productVariant.create({
        data: { productId, color: dto.color, size: dto.size, sku: dto.sku, tenantId },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('Variante já existe para esta combinação de cor e tamanho');
      }
      throw err;
    }
  }

  async update(id: string, dto: UpdateVariantDto) {
    await this.ensureExists(id);
    return this.prisma.productVariant.update({ where: { id }, data: dto });
  }

  async remove(id: string): Promise<void> {
    await this.ensureExists(id);
    await this.prisma.productVariant.delete({ where: { id } });
  }

  private async ensureExists(id: string) {
    const variant = await this.prisma.productVariant.findFirst({ where: { id } });
    if (!variant) throw new NotFoundException('Variante não encontrada');
    return variant;
  }
}
