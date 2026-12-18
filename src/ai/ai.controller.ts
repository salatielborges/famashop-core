import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AnalyzeProductImageDto } from './dto/analyze-product-image.dto';
import { ProductAnalysisService } from './product-analysis.service';

@UseGuards(JwtAuthGuard)
@Controller('ai')
export class AiController {
  constructor(private readonly productAnalysisService: ProductAnalysisService) {}

  @Post('analyze-product')
  analyze(@Body() dto: AnalyzeProductImageDto) {
    return this.productAnalysisService.analyze(dto.imageUrl);
  }
}
