import { Injectable, OnModuleDestroy, OnModuleInit, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as amqplib from 'amqplib';

export interface PublishOptions {
  persistent?: boolean;
}

@Injectable()
export class MessagingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MessagingService.name);
  private connection: amqplib.ChannelModel | null = null;
  private channel: amqplib.Channel | null = null;

  constructor(private readonly configService: ConfigService) {}

  async onModuleInit() {
    await this.connect();
  }

  async onModuleDestroy() {
    await this.close();
  }

  private async connect(retries = 5): Promise<void> {
    const url = this.configService.get<string>('rabbitmq.url')!;
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        this.connection = await amqplib.connect(url);
        this.channel = await this.connection.createChannel();
        this.logger.log('RabbitMQ connected');
        this.connection.on('close', () => {
          this.logger.warn('RabbitMQ disconnected, reconnecting...');
          setTimeout(() => this.connect(), 5000);
        });
        return;
      } catch {
        this.logger.warn(`RabbitMQ attempt ${attempt}/${retries} failed`);
        if (attempt < retries) await new Promise((r) => setTimeout(r, 3000 * attempt));
        else this.logger.error('RabbitMQ unavailable after retries — messaging disabled');
      }
    }
  }

  async assertQueue(queue: string, durable = true): Promise<void> {
    await this.channel?.assertQueue(queue, { durable });
  }

  async sendToQueue(queue: string, payload: unknown, options: PublishOptions = {}): Promise<void> {
    if (!this.channel) {
      this.logger.warn('RabbitMQ channel unavailable, skipping sendToQueue');
      return;
    }
    const content = Buffer.from(JSON.stringify(payload));
    this.channel.sendToQueue(queue, content, {
      persistent: options.persistent ?? true,
      contentType: 'application/json',
    });
  }

  private async close() {
    try {
      await this.channel?.close();
      await this.connection?.close();
    } catch {
      // already closed
    }
  }
}
