export enum BotStep {
  INICIO = 'INICIO',
  MENU = 'MENU',
  CATALOGO = 'CATALOGO',
  PRODUTO = 'PRODUTO',
  CARRINHO = 'CARRINHO',
  CHECKOUT = 'CHECKOUT',
  HANDOFF = 'HANDOFF',
}

export type BotState =
  | { step: BotStep.INICIO }
  | { step: BotStep.MENU }
  | { step: BotStep.CATALOGO; page: number }
  | { step: BotStep.PRODUTO; productId: string }
  | { step: BotStep.CARRINHO }
  | { step: BotStep.CHECKOUT }
  | { step: BotStep.HANDOFF; handoffId: string };
