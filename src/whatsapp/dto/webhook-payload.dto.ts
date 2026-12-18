export interface WaMessage {
  id: string;
  from: string;
  type: 'text' | 'interactive' | 'button';
  text?: { body: string };
  interactive?: {
    type: 'list_reply' | 'button_reply';
    list_reply?: { id: string; title: string };
    button_reply?: { id: string; title: string };
  };
  timestamp: string;
}

export interface WaMetadata {
  phone_number_id: string;
  display_phone_number: string;
}

export interface WaWebhookPayload {
  object: string;
  entry: Array<{
    id: string;
    changes: Array<{
      value: {
        messaging_product: string;
        metadata: WaMetadata;
        contacts?: Array<{ profile: { name: string }; wa_id: string }>;
        messages?: WaMessage[];
        statuses?: unknown[];
      };
      field: string;
    }>;
  }>;
}

export interface ListSection {
  title: string;
  rows: Array<{ id: string; title: string; description?: string }>;
}
