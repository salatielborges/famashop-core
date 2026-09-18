import { Logger } from '@nestjs/common';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';

@WebSocketGateway({
  cors: { origin: '*' },
  namespace: '/live',
})
export class RealtimeGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer() server!: Server;
  private readonly logger = new Logger(RealtimeGateway.name);

  afterInit() {
    this.logger.log('WebSocket gateway ready at /live');
  }

  handleConnection(client: Socket) {
    this.logger.debug(`Client connected: ${client.id}`);
  }

  handleDisconnect(client: Socket) {
    this.logger.debug(`Client disconnected: ${client.id}`);
  }

  @SubscribeMessage('join_live')
  handleJoinLive(client: Socket, liveId: string) {
    void client.join(`live:${liveId}`);
    this.logger.debug(`${client.id} joined live:${liveId}`);
  }

  @SubscribeMessage('leave_live')
  handleLeaveLive(client: Socket, liveId: string) {
    void client.leave(`live:${liveId}`);
  }

  emitToLive(liveId: string, event: string, data: unknown) {
    this.server.to(`live:${liveId}`).emit(event, data);
  }

  emitProductDetected(liveId: string, product: unknown) {
    this.emitToLive(liveId, 'product:detected', product);
  }

  emitProductHighlighted(liveId: string, product: unknown) {
    this.emitToLive(liveId, 'product:highlighted', product);
  }

  emitLeadCreated(liveId: string, lead: unknown) {
    this.emitToLive(liveId, 'lead:created', lead);
  }

  emitStockUpdated(liveId: string, productId: string, stock: number) {
    this.emitToLive(liveId, 'stock:updated', { productId, stock });
  }
}
