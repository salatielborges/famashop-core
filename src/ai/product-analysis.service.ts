import { BadRequestException, Injectable } from '@nestjs/common';
import { GenderTarget } from '@prisma/client';
import { ClaudeService } from './claude.service';
import { ProductAnalysis } from './dto/analyze-product-image.dto';

const SYSTEM_PROMPT = `Você é um assistente de catalogação de produtos de moda no atacado.
Analise a imagem e retorne APENAS um JSON válido (sem markdown, sem texto extra) com os campos:
{
  "name": "nome curto do produto (máx 80 chars)",
  "category": "categoria ex: Blusa, Calça, Vestido, Conjunto (máx 60 chars)",
  "description": "descrição comercial para WhatsApp (máx 300 chars)",
  "genderTarget": "FEMININO | MASCULINO | INFANTIL | UNISSEX"
}`;

const VALID_GENDER_TARGETS = new Set<string>(Object.values(GenderTarget));

@Injectable()
export class ProductAnalysisService {
  constructor(private readonly claude: ClaudeService) {}

  async analyze(imageUrl: string): Promise<ProductAnalysis> {
    const response = await this.claude.chat(
      [{ role: 'user', content: `Analise a imagem em ${imageUrl} e retorne apenas um JSON válido.` }],
      { model: 'claude-sonnet-5-5', system: SYSTEM_PROMPT },
    );

    let parsed: Partial<ProductAnalysis>;
    try {
      parsed = JSON.parse(response) as Partial<ProductAnalysis>;
    } catch {
      throw new BadRequestException('Claude retornou uma resposta inválida (não é JSON)');
    }

    if (!parsed.genderTarget || !VALID_GENDER_TARGETS.has(parsed.genderTarget)) {
      throw new BadRequestException('Claude retornou genderTarget inválido');
    }

    return {
      name: parsed.name ?? '',
      category: parsed.category ?? '',
      description: parsed.description ?? '',
      genderTarget: parsed.genderTarget as GenderTarget,
    };
  }
}
