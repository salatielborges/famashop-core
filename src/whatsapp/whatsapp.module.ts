import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { BotService } from './bot.service';
import { CartService } from './cart.service';
import { CustomerService } from './customer.service';
import { HandoffController } from './handoff.controller';
import { HandoffService } from './handoff.service';
import { SessionService } from './session.service';
import { WhatsappApiService } from './whatsapp-api.service';
import { WhatsappController } from './whatsapp.controller';

@Module({
  imports: [ConfigModule, HttpModule],
  controllers: [WhatsappController, HandoffController],
  providers: [
    WhatsappApiService,
    BotService,
    CustomerService,
    SessionService,
    CartService,
    HandoffService,
  ],
})
export class WhatsappModule {}
