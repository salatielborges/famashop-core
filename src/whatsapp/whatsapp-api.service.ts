import { HttpService } from '@nestjs/axios';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';
import { ListSection } from './dto/webhook-payload.dto';

@Injectable()
export class WhatsappApiService {
  private readonly logger = new Logger(WhatsappApiService.name);

  constructor(
    private readonly http: HttpService,
    private readonly config: ConfigService,
  ) {}

  private get url(): string {
    const phoneNumberId = this.config.getOrThrow<string>('WHATSAPP_PHONE_NUMBER_ID');
    return `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`;
  }

  private get headers() {
    return {
      Authorization: `Bearer ${this.config.getOrThrow<string>('WHATSAPP_API_TOKEN')}`,
      'Content-Type': 'application/json',
    };
  }

  async sendText(to: string, body: string): Promise<void> {
    try {
      await firstValueFrom(
        this.http.post(
          this.url,
          { messaging_product: 'whatsapp', to, type: 'text', text: { body } },
          { headers: this.headers },
        ),
      );
    } catch (err) {
      this.logger.error(`Failed to send text to ${to}`, err);
    }
  }

  async sendList(
    to: string,
    header: string,
    body: string,
    button: string,
    sections: ListSection[],
  ): Promise<void> {
    try {
      await firstValueFrom(
        this.http.post(
          this.url,
          {
            messaging_product: 'whatsapp',
            to,
            type: 'interactive',
            interactive: {
              type: 'list',
              header: { type: 'text', text: header },
              body: { text: body },
              action: { button, sections },
            },
          },
          { headers: this.headers },
        ),
      );
    } catch (err) {
      this.logger.error(`Failed to send list to ${to}`, err);
    }
  }
}
