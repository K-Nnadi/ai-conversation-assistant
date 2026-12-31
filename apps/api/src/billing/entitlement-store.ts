import type { DataSource } from "typeorm";
import { persistUser, resolveUserId } from "../db/persist";
import { stripeMetadata } from "../db/entity-metadata";
import type { BillingEventRecord, EntitlementRecord } from "./types";
import type { EntitlementStatus, PlanId } from "./plans";

export interface EntitlementStore {
  ensureUser(userId: string, displayName?: string): Promise<void>;
  getEntitlement(userId: string): Promise<EntitlementRecord | null>;
  saveEntitlement(record: EntitlementRecord): Promise<void>;
  findByCustomerId(customerId: string): Promise<EntitlementRecord | null>;
  findBySubscriptionId(subscriptionId: string): Promise<EntitlementRecord | null>;
  findByPaymentIntentId(paymentIntentId: string): Promise<EntitlementRecord | null>;
  findByCheckoutSessionId(sessionId: string): Promise<EntitlementRecord | null>;
  getBillingEvent(id: string): Promise<BillingEventRecord | null>;
  insertBillingEvent(event: BillingEventRecord): Promise<"inserted" | "exists">;
  updateBillingEvent(
    id: string,
    status: BillingEventRecord["status"],
  ): Promise<void>;
}

export class MemoryEntitlementStore implements EntitlementStore {
  readonly users = new Map<string, string>();
  readonly entitlements = new Map<string, EntitlementRecord>();
  readonly events = new Map<string, BillingEventRecord>();

  async ensureUser(userId: string, displayName = userId): Promise<void> {
    if (!this.users.has(userId)) {
      this.users.set(userId, displayName);
    }
  }

  async getEntitlement(userId: string): Promise<EntitlementRecord | null> {
    return this.entitlements.get(userId) ?? null;
  }

  async saveEntitlement(record: EntitlementRecord): Promise<void> {
    this.entitlements.set(record.userId, { ...record });
  }

  async findByCustomerId(customerId: string): Promise<EntitlementRecord | null> {
    return (
      [...this.entitlements.values()].find(
        (record) => record.stripeCustomerId === customerId,
      ) ?? null
    );
  }

  async findBySubscriptionId(
    subscriptionId: string,
  ): Promise<EntitlementRecord | null> {
    return (
      [...this.entitlements.values()].find(
        (record) => record.stripeSubscriptionId === subscriptionId,
      ) ?? null
    );
  }

  async findByPaymentIntentId(
    paymentIntentId: string,
  ): Promise<EntitlementRecord | null> {
    return (
      [...this.entitlements.values()].find(
        (record) => record.stripePaymentIntentId === paymentIntentId,
      ) ?? null
    );
  }

  async findByCheckoutSessionId(
    sessionId: string,
  ): Promise<EntitlementRecord | null> {
    return (
      [...this.entitlements.values()].find(
        (record) => record.stripeCheckoutSessionId === sessionId,
      ) ?? null
    );
  }

  async getBillingEvent(id: string): Promise<BillingEventRecord | null> {
    return this.events.get(id) ?? null;
  }

  async insertBillingEvent(
    event: BillingEventRecord,
  ): Promise<"inserted" | "exists"> {
    if (this.events.has(event.id)) {
      return "exists";
    }
    this.events.set(event.id, { ...event });
    return "inserted";
  }

  async updateBillingEvent(
    id: string,
    status: BillingEventRecord["status"],
  ): Promise<void> {
    const current = this.events.get(id);
    if (!current) {
      return;
    }
    this.events.set(id, { ...current, status });
  }
}

export class PostgresEntitlementStore implements EntitlementStore {
  constructor(private readonly dataSource: DataSource) {}

  async ensureUser(userId: string, displayName = userId): Promise<void> {
    await persistUser(this.dataSource, userId, displayName);
  }

  async getEntitlement(userId: string): Promise<EntitlementRecord | null> {
    const userPk = await resolveUserId(this.dataSource, userId);
    if (!userPk) {
      return null;
    }
    const rows = (await this.dataSource.query(
      `SELECT e.*, u.auth_subject
         FROM entitlements e
         JOIN users u ON u.id = e.user_id
        WHERE e.user_id = $1 AND e.deleted_at IS NULL`,
      [userPk],
    )) as Record<string, unknown>[];
    return rows[0] ? mapEntitlement(rows[0]) : null;
  }

  async saveEntitlement(record: EntitlementRecord): Promise<void> {
    const userPk = await persistUser(this.dataSource, record.userId, record.userId);
    await this.dataSource.query(
      `INSERT INTO entitlements (
          user_id, plan, status, allowance_ms, consumed_ms, audio_ms,
          period_start, period_end, stripe_customer_id, stripe_subscription_id,
          stripe_checkout_session_id, stripe_payment_intent_id,
          cancel_at_period_end, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,NOW())
        ON CONFLICT (user_id) WHERE deleted_at IS NULL DO UPDATE SET
          plan = EXCLUDED.plan,
          status = EXCLUDED.status,
          allowance_ms = EXCLUDED.allowance_ms,
          consumed_ms = EXCLUDED.consumed_ms,
          audio_ms = EXCLUDED.audio_ms,
          period_start = EXCLUDED.period_start,
          period_end = EXCLUDED.period_end,
          stripe_customer_id = EXCLUDED.stripe_customer_id,
          stripe_subscription_id = EXCLUDED.stripe_subscription_id,
          stripe_checkout_session_id = EXCLUDED.stripe_checkout_session_id,
          stripe_payment_intent_id = EXCLUDED.stripe_payment_intent_id,
          cancel_at_period_end = EXCLUDED.cancel_at_period_end,
          updated_at = NOW()`,
      [
        userPk,
        record.plan,
        record.status,
        record.allowanceMs,
        record.consumedMs,
        record.audioMs,
        record.periodStart,
        record.periodEnd,
        record.stripeCustomerId,
        record.stripeSubscriptionId,
        record.stripeCheckoutSessionId,
        record.stripePaymentIntentId,
        record.cancelAtPeriodEnd,
      ],
    );
  }

  async findByCustomerId(customerId: string): Promise<EntitlementRecord | null> {
    return this.findOne(
      `SELECT e.*, u.auth_subject
         FROM entitlements e
         JOIN users u ON u.id = e.user_id
        WHERE e.stripe_customer_id = $1 AND e.deleted_at IS NULL
        LIMIT 1`,
      [customerId],
    );
  }

  async findBySubscriptionId(
    subscriptionId: string,
  ): Promise<EntitlementRecord | null> {
    return this.findOne(
      `SELECT e.*, u.auth_subject
         FROM entitlements e
         JOIN users u ON u.id = e.user_id
        WHERE e.stripe_subscription_id = $1 AND e.deleted_at IS NULL
        LIMIT 1`,
      [subscriptionId],
    );
  }

  async findByPaymentIntentId(
    paymentIntentId: string,
  ): Promise<EntitlementRecord | null> {
    return this.findOne(
      `SELECT e.*, u.auth_subject
         FROM entitlements e
         JOIN users u ON u.id = e.user_id
        WHERE e.stripe_payment_intent_id = $1 AND e.deleted_at IS NULL
        LIMIT 1`,
      [paymentIntentId],
    );
  }

  async findByCheckoutSessionId(
    sessionId: string,
  ): Promise<EntitlementRecord | null> {
    return this.findOne(
      `SELECT e.*, u.auth_subject
         FROM entitlements e
         JOIN users u ON u.id = e.user_id
        WHERE e.stripe_checkout_session_id = $1 AND e.deleted_at IS NULL
        LIMIT 1`,
      [sessionId],
    );
  }

  async getBillingEvent(id: string): Promise<BillingEventRecord | null> {
    const rows = (await this.dataSource.query(
      `SELECT stripe_event_id, type, status, payload
         FROM billing_events
        WHERE stripe_event_id = $1 AND deleted_at IS NULL`,
      [id],
    )) as Array<{
      stripe_event_id: string;
      type: string;
      status: BillingEventRecord["status"];
      payload: Record<string, unknown>;
    }>;
    const row = rows[0];
    if (!row) {
      return null;
    }
    return {
      id: row.stripe_event_id,
      type: row.type,
      status: row.status,
      payload: row.payload ?? {},
    };
  }

  async insertBillingEvent(
    event: BillingEventRecord,
  ): Promise<"inserted" | "exists"> {
    const rows = (await this.dataSource.query(
      `INSERT INTO billing_events (stripe_event_id, type, status, payload, metadata)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       ON CONFLICT (stripe_event_id) DO NOTHING
       RETURNING id`,
      [
        event.id,
        event.type,
        event.status,
        JSON.stringify(event.payload),
        JSON.stringify(stripeMetadata(event.id)),
      ],
    )) as Array<{ id: number }>;
    return rows[0] ? "inserted" : "exists";
  }

  async updateBillingEvent(
    id: string,
    status: BillingEventRecord["status"],
  ): Promise<void> {
    await this.dataSource.query(
      `UPDATE billing_events
       SET status = $2,
           processed_at = CASE WHEN $2 = 'processed' THEN NOW() ELSE processed_at END,
           updated_at = NOW()
       WHERE stripe_event_id = $1 AND deleted_at IS NULL`,
      [id, status],
    );
  }

  private async findOne(
    sql: string,
    params: unknown[],
  ): Promise<EntitlementRecord | null> {
    const rows = (await this.dataSource.query(sql, params)) as Record<
      string,
      unknown
    >[];
    return rows[0] ? mapEntitlement(rows[0]) : null;
  }
}

function mapEntitlement(row: Record<string, unknown>): EntitlementRecord {
  return {
    userId: String(row.auth_subject ?? row.user_id),
    plan: row.plan as PlanId,
    status: row.status as EntitlementStatus,
    allowanceMs: Number(row.allowance_ms),
    consumedMs: Number(row.consumed_ms),
    audioMs: Number(row.audio_ms),
    periodStart: isoOrNull(row.period_start),
    periodEnd: isoOrNull(row.period_end),
    stripeCustomerId: stringOrNull(row.stripe_customer_id),
    stripeSubscriptionId: stringOrNull(row.stripe_subscription_id),
    stripeCheckoutSessionId: stringOrNull(row.stripe_checkout_session_id),
    stripePaymentIntentId: stringOrNull(row.stripe_payment_intent_id),
    cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
  };
}

function isoOrNull(value: unknown): string | null {
  if (!value) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  return String(value);
}

function stringOrNull(value: unknown): string | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  return String(value);
}
