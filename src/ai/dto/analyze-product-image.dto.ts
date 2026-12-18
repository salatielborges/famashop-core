import { IsUrl } from 'class-validator';
import { GenderTarget } from '@prisma/client';

export class AnalyzeProductImageDto {
  @IsUrl()
  imageUrl!: string;
}

export interface ProductAnalysis {
  name: string;
  category: string;
  description: string;
  genderTarget: GenderTarget;
}
