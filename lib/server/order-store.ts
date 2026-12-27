import "server-only";

import type { Order } from "@/lib/server/order-types";

// ---------------------------------------------------------------------------
// TEMPORARY in-memory order store.
//
// Orders and idempotency records live in this server process only: they are
// LOST ON RESTART and are not shared between server instances (so this does
// not work on serverless or multi-instance hosting). That is acceptable for
// test orders and is one of the reasons live orders are refused.
//
// Replace this module with a real database in the "persistent orders"
// milestone. Every function is async and the idempotency operations are
// atomic on purpose, so a database-backed version (unique key constraint +
// conditional update) can be dropped in without changing any caller. A
// database version should also enforce unique order numbers itself, and
// should ideally claim the key and insert the order in one transaction.
// ---------------------------------------------------------------------------

export type IdempotencyState = "in_progress" | "completed" | "failed";

export type IdempotencyRecord = {
  key: string;
  /** Hash of the request this key was first used with. */
  fingerprint: string;
  orderId: string;
  /** Kept so a safe retry can hand the customer the same access token. */
  accessToken: string;
  state: IdempotencyState;
  createdAt: number;
};

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_STORED_ORDERS = 5000;

type Store = {
  orders: Map<string, Order>;
  idempotency: Map<string, IdempotencyRecord>;
};

// Kept on globalThis so every server bundle (route handlers, pages) and every
// hot reload in development shares one store.
const globalForStore = globalThis as typeof globalThis & {
  __stillFormOrderStore?: Store;
};

function store(): Store {
  globalForStore.__stillFormOrderStore ??= {
    orders: new Map(),
    idempotency: new Map(),
  };
  return globalForStore.__stillFormOrderStore;
}

function pruneExpiredIdempotencyRecords(now: number): void {
  const { idempotency } = store();
  for (const [key, record] of idempotency) {
    if (now - record.createdAt > IDEMPOTENCY_TTL_MS) idempotency.delete(key);
  }
}

function evictOldestOrders(): void {
  const { orders, idempotency } = store();
  while (orders.size > MAX_STORED_ORDERS) {
    const oldestId = orders.keys().next().value;
    if (oldestId === undefined) return;
    orders.delete(oldestId);
    for (const [key, record] of idempotency) {
      if (record.orderId === oldestId) idempotency.delete(key);
    }
  }
}

/** Insert or replace an order. */
export async function saveOrder(order: Order): Promise<void> {
  store().orders.set(order.id, order);
  evictOldestOrders();
}

export async function getOrder(id: string): Promise<Order | undefined> {
  return store().orders.get(id);
}

/**
 * Atomically claim an idempotency key. If the key is free it is recorded and
 * `claimed` is true; otherwise the existing record is returned untouched.
 */
export async function claimIdempotencyKey(
  record: IdempotencyRecord,
): Promise<{ claimed: true } | { claimed: false; existing: IdempotencyRecord }> {
  pruneExpiredIdempotencyRecords(record.createdAt);
  const { idempotency } = store();
  const existing = idempotency.get(record.key);
  if (existing) return { claimed: false, existing };
  idempotency.set(record.key, record);
  return { claimed: true };
}

/**
 * Atomically move an idempotency record from one state to another. Returns
 * false (and changes nothing) if the record is not currently in `from`.
 */
export async function transitionIdempotencyState(
  key: string,
  from: IdempotencyState,
  to: IdempotencyState,
): Promise<boolean> {
  const { idempotency } = store();
  const record = idempotency.get(key);
  if (!record || record.state !== from) return false;
  idempotency.set(key, { ...record, state: to });
  return true;
}

/** Test helper: forget everything. */
export function resetOrderStore(): void {
  const current = store();
  current.orders.clear();
  current.idempotency.clear();
}
