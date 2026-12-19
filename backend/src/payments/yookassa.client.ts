// backend/src/payments/yookassa.client.ts
// ⭐ №464: тонкий клиент ЮKassa API v3 (создание платежа + сверка статуса для вебхука).
// Ключи — только из env: YOOKASSA_SHOP_ID, YOOKASSA_SECRET_KEY (в БД и логи не пишутся).
import {
  BadGatewayException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';

export interface YookassaCreateInput {
  amount: number;
  currency: string;
  description: string;
  idempotencyKey: string;
  returnUrl: string;
  metadata: Record<string, string>;
}

export interface YookassaCreated {
  id: string;
  status: string;
  confirmationUrl: string | null;
}

export interface YookassaPaymentState {
  id: string;
  status: string;
  paid: boolean;
}

@Injectable()
export class YookassaClient {
  private baseUrl(): string {
    return (process.env.YOOKASSA_API_URL || 'https://api.yookassa.ru/v3')
      .trim()
      .replace(/\/+$/, '');
  }

  configured(): boolean {
    return Boolean(
      process.env.YOOKASSA_SHOP_ID && process.env.YOOKASSA_SECRET_KEY,
    );
  }

  private authHeader(): string {
    const shopId = process.env.YOOKASSA_SHOP_ID ?? '';
    const secret = process.env.YOOKASSA_SECRET_KEY ?? '';
    return `Basic ${Buffer.from(`${shopId}:${secret}`).toString('base64')}`;
  }

  async createPayment(input: YookassaCreateInput): Promise<YookassaCreated> {
    if (!this.configured()) {
      throw new ServiceUnavailableException(
        'ЮKassa не настроена (YOOKASSA_SHOP_ID / YOOKASSA_SECRET_KEY)',
      );
    }
    const response = await fetch(`${this.baseUrl()}/payments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotence-Key': input.idempotencyKey,
        Authorization: this.authHeader(),
      },
      body: JSON.stringify({
        amount: { value: input.amount.toFixed(2), currency: input.currency },
        capture: true,
        confirmation: { type: 'redirect', return_url: input.returnUrl },
        description: input.description,
        metadata: input.metadata,
      }),
    });
    if (!response.ok) {
      throw new BadGatewayException(`ЮKassa вернула ошибку ${response.status}`);
    }
    const json = (await response.json()) as {
      id?: unknown;
      status?: unknown;
      confirmation?: { confirmation_url?: unknown };
    };
    const id = typeof json.id === 'string' ? json.id : '';
    if (!id) throw new BadGatewayException('ЮKassa не вернула id платежа');
    const confirmationUrl =
      typeof json.confirmation?.confirmation_url === 'string'
        ? json.confirmation.confirmation_url
        : null;
    return {
      id,
      status: typeof json.status === 'string' ? json.status : 'pending',
      confirmationUrl,
    };
  }

  /** Статус платежа — источник истины для вебхука (телу уведомления не доверяем). */
  async getPayment(id: string): Promise<YookassaPaymentState> {
    if (!this.configured()) {
      throw new ServiceUnavailableException(
        'ЮKassa не настроена (YOOKASSA_SHOP_ID / YOOKASSA_SECRET_KEY)',
      );
    }
    const response = await fetch(
      `${this.baseUrl()}/payments/${encodeURIComponent(id)}`,
      {
        method: 'GET',
        headers: { Authorization: this.authHeader() },
      },
    );
    if (!response.ok) {
      throw new BadGatewayException(`ЮKassa вернула ошибку ${response.status}`);
    }
    const json = (await response.json()) as {
      id?: unknown;
      status?: unknown;
      paid?: unknown;
    };
    return {
      id: typeof json.id === 'string' ? json.id : id,
      status: typeof json.status === 'string' ? json.status : 'pending',
      paid: json.paid === true,
    };
  }
}
