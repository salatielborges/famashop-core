import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class UpdateVariantDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  color?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(20)
  size?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  sku?: string;
}
