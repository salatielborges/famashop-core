import { IsOptional, IsUUID } from 'class-validator';

export class UpdateHandoffDto {
  @IsOptional()
  @IsUUID()
  sellerId?: string;
}
