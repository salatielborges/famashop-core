import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { Response } from 'express';
import { SkipTenant } from '../common/decorators/skip-tenant.decorator';
import { BotService } from './bot.service';
import { WaWebhookPayload } from './dto/webhook-payload.dto';

@SkipTenant()
@Controller('webhooks/whatsapp')
export class WhatsappController {
  constructor(private readonly botService: BotService) {}

  @Get()
  verify(
    @Query('hub.mode') mode: string,
    @Query('hub.verify_token') token: string,
    @Query('hub.challenge') challenge: string,
    @Res() res: Response,
  ): void {
    const expected = process.env.META_WEBHOOK_VERIFY_TOKEN;
    if (!expected || mode !== 'subscribe' || token !== expected) {
      res.status(403).send('Forbidden');
      return;
    }
    res.type('text/plain').status(200).send(challenge);
  }

  @Post()
  @HttpCode(200)
  receive(@Body() payload: WaWebhookPayload): { status: string } {
    void this.botService.handleIncoming(payload);
    return { status: 'ok' };
  }
}
