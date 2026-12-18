import { IsEnum, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { InventoryMovementType } from '@prisma/client';

export class AdjustStockDto {
  @IsEnum(InventoryMovementType)
  type!: InventoryMovementType;

  @IsInt()
  @Min(1)
  quantity!: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  minAlertQuantity?: number;
}
