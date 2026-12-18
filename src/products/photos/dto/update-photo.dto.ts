import { IsBoolean, IsOptional, IsUrl, IsUUID } from 'class-validator';

export class UpdatePhotoDto {
  @IsOptional()
  @IsUrl()
  rawUrl?: string;

  @IsOptional()
  @IsUrl()
  cutoutUrl?: string;

  @IsOptional()
  @IsUrl()
  postUrl?: string;

  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;

  @IsOptional()
  @IsUUID()
  scenarioId?: string;
}
