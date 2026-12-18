import { Injectable, Logger } from '@nestjs/common';
import { ProductStatus } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { TenantContextService } from '../tenant/tenant-context.service';
import { BotState, BotStep } from './bot-state.types';
import { CartService } from './cart.service';
import { CustomerService } from './customer.service';
import { WaWebhookPayload } from './dto/webhook-payload.dto';
import { HandoffService } from './handoff.service';
import { SessionService } from './session.service';
import { WhatsappApiService } from './whatsapp-api.service';

@Injectable()
export class BotService {
  private readonly logger = new Logger(BotService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContextService,
    private readonly whatsappApi: WhatsappApiService,
    private readonly customerService: CustomerService,
    private readonly sessionService: SessionService,
    private readonly cartService: CartService,
    private readonly handoffService: HandoffService,
  ) {}

  async handleIncoming(payload: WaWebhookPayload): Promise<void> {
    try {
      const change = payload.entry?.[0]?.changes?.[0]?.value;
      if (!change?.messages?.length) return;

      const message = change.messages[0];
      const displayPhone = change.metadata.display_phone_number;
      const contactName = change.contacts?.[0]?.profile?.name;

      const tenant = await this.prisma.tenant.findFirst({
        where: { whatsappNumber: displayPhone },
      });
      if (!tenant) {
        this.logger.warn(`No tenant found for whatsapp number: ${displayPhone}`);
        return;
      }

      await this.tenantContext.run(tenant.id, async () => {
        const customer = await this.customerService.upsert(tenant.id, message.from, contactName);
        const session = await this.sessionService.getOrCreate(tenant.id, customer.id);
        const state = session.state as unknown as BotState;

        await this.dispatch(customer.phone, session.id, state, this.getInputText(payload));
      });
    } catch (err) {
      this.logger.error('Error handling incoming WhatsApp message', err);
    }
  }

  private getInputText(payload: WaWebhookPayload): string {
    const msg = payload.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
    if (!msg) return '';
    if (msg.type === 'text') return msg.text?.body?.trim() ?? '';
    if (msg.type === 'interactive') {
      return msg.interactive?.list_reply?.id ?? msg.interactive?.button_reply?.id ?? '';
    }
    return '';
  }

  private async dispatch(phone: string, sessionId: string, state: BotState, input: string): Promise<void> {
    switch (state.step) {
      case BotStep.INICIO:
        return this.handleInicio(phone, sessionId);
      case BotStep.MENU:
        return this.handleMenu(phone, sessionId, input);
      case BotStep.CATALOGO:
        return this.handleCatalogo(phone, sessionId, state.page, input);
      case BotStep.CARRINHO:
        return this.handleCarrinho(phone, sessionId);
      case BotStep.CHECKOUT:
        return this.handleCheckout(phone, sessionId);
      case BotStep.HANDOFF:
        return this.handleHandoffState(phone, state.handoffId);
      default:
        return this.handleInicio(phone, sessionId);
    }
  }

  private async handleInicio(phone: string, sessionId: string): Promise<void> {
    await this.sessionService.update(sessionId, { step: BotStep.MENU });
    await this.whatsappApi.sendText(phone, this.buildMenu());
  }

  private async handleMenu(phone: string, sessionId: string, input: string): Promise<void> {
    const normalized = input.toLowerCase().trim();
    if (normalized === '1' || normalized === 'catalogo' || normalized === 'catálogo') {
      await this.sessionService.update(sessionId, { step: BotStep.CATALOGO, page: 0 });
      await this.showCatalogPage(phone, 0);
    } else if (normalized === '2' || normalized === 'carrinho') {
      await this.sessionService.update(sessionId, { step: BotStep.CARRINHO });
      await this.handleCarrinho(phone, sessionId);
    } else if (normalized === '3' || normalized.includes('atendente') || normalized.includes('humano')) {
      await this.initiateHandoff(phone, sessionId);
    } else {
      await this.whatsappApi.sendText(phone, this.buildMenu());
    }
  }

  private async handleCatalogo(phone: string, sessionId: string, page: number, input: string): Promise<void> {
    const normalized = input.toLowerCase().trim();
    if (normalized === 'próxima' || normalized === 'proxima' || normalized === '>') {
      const newPage = Math.max(0, page + 1);
      await this.sessionService.update(sessionId, { step: BotStep.CATALOGO, page: newPage });
      await this.showCatalogPage(phone, newPage);
    } else if (normalized === 'menu' || normalized === '0') {
      await this.sessionService.update(sessionId, { step: BotStep.MENU });
      await this.whatsappApi.sendText(phone, this.buildMenu());
    } else {
      await this.showCatalogPage(phone, page);
    }
  }

  private async showCatalogPage(phone: string, page: number): Promise<void> {
    const safePage = Math.max(0, page);
    const products = await this.prisma.product.findMany({
      where: { status: ProductStatus.ATIVO },
      take: 5,
      skip: safePage * 5,
      orderBy: { name: 'asc' },
    });

    if (!products.length) {
      await this.whatsappApi.sendText(phone, 'Não há mais produtos disponíveis.\n\n0 - Voltar ao menu');
      return;
    }

    const list = products
      .map((p, i) => `${i + 1}. ${p.name} — ${p.category} (${p.genderTarget})`)
      .join('\n');

    await this.whatsappApi.sendText(
      phone,
      `📦 *Catálogo* (pág. ${safePage + 1})\n\n${list}\n\n> - Próxima página\n0 - Menu principal`,
    );
  }

  private async handleCarrinho(phone: string, sessionId: string): Promise<void> {
    // CartService needs customer — look up from session context
    await this.whatsappApi.sendText(
      phone,
      'Seu carrinho está vazio. Escolha produtos no catálogo!\n\n1 - Ver catálogo\n0 - Menu',
    );
    await this.sessionService.update(sessionId, { step: BotStep.MENU });
  }

  private async handleCheckout(phone: string, sessionId: string): Promise<void> {
    await this.whatsappApi.sendText(phone, 'Pedido confirmado! Um vendedor entrará em contato. 🎉');
    await this.sessionService.update(sessionId, { step: BotStep.MENU });
  }

  private async initiateHandoff(phone: string, sessionId: string): Promise<void> {
    // tenantId and customerId available via context — look up customer
    const session = await this.prisma.whatsappSession.findFirst({ where: { id: sessionId } });
    if (!session) return;

    const handoff = await this.handoffService.create(session.tenantId, session.customerId);
    await this.sessionService.update(sessionId, { step: BotStep.HANDOFF, handoffId: handoff.id });
    await this.whatsappApi.sendText(
      phone,
      'Aguarde! Um de nossos atendentes entrará em contato em breve. 🙋',
    );
  }

  private async handleHandoffState(phone: string, handoffId: string): Promise<void> {
    const handoff = await this.prisma.handoff.findFirst({ where: { id: handoffId } });
    if (!handoff || handoff.status === 'RESOLVIDO') {
      await this.whatsappApi.sendText(phone, this.buildMenu());
    } else {
      await this.whatsappApi.sendText(
        phone,
        'Você está aguardando atendimento. Um momento, por favor! 🙏',
      );
    }
  }

  private buildMenu(): string {
    return (
      'Olá! Bem-vindo ao FamaShop Atacado. 👗\n\n' +
      'Como posso ajudar?\n\n' +
      '1️⃣ Ver catálogo de produtos\n' +
      '2️⃣ Ver meu carrinho\n' +
      '3️⃣ Falar com um atendente'
    );
  }
}
