import { DatabaseClient, getDatabaseClient } from '../db/client';
import { toQtyString, parseExactMoney } from '../inventory/inventoryPolicies';

export interface PosSessionRecord {
  id: string;
  organization_id: string;
  location_id: string;
  terminal_id: string;
  cashier_name: string;
  status: 'OPEN' | 'CLOSED';
  opening_cash: string;
  expected_cash: string;
  counted_cash?: string | null;
  variance?: string | null;
  closing_actor?: string | null;
  opened_at: string;
  closed_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface PosSessionReconciliationRecord {
  primaryCount: number;
  secondCount: number;
  isDoubleChecked: boolean;
  verifierName?: string;
  variance: number;
  varianceReason?: string;
  notes?: string;
  denominations?: {
    hundreds: number;
    fifties: number;
    twenties: number;
    tens: number;
    fives: number;
    twos?: number;
    ones: number;
    coins: number;
  };
  supervisorApproved: boolean;
  supervisorName?: string;
  ledgerEntryId?: string;
  reconciledAt: string;
}

export interface PosCashMovementRecord {
  id: string;
  session_id: string;
  type: 'Cash In' | 'Cash Out';
  amount: string;
  reason: string;
  performed_by: string;
  created_at?: string;
}

export interface PosReturnRecord {
  id: string;
  organization_id: string;
  order_id: string;
  refund_amount: string;
  refund_method: string;
  performed_by: string;
  reason?: string | null;
  created_at?: string;
  idempotency_key?: string | null;
}


export interface PosSessionSummary {
  transactions_count: number;
  total_sales: string;
  total_cash_sales: string;
  total_card_sales: string;
  total_mobile_sales: string;
  total_wallet_sales: string;
  total_refunds: string;
  cash_in_total: string;
  cash_out_total: string;
}

export interface PosReturnItemRecord {
  id: string;
  return_id: string;
  variant_id: string;
  quantity: string;
  refund_amount: string;
  created_at?: string;
}

function mapSessionRow(row: any): PosSessionRecord {
  return {
    ...row,
    opening_cash: parseExactMoney(row.opening_cash),
    expected_cash: parseExactMoney(row.expected_cash),
    counted_cash: row.counted_cash !== null && row.counted_cash !== undefined ? parseExactMoney(row.counted_cash) : null,
    variance: row.variance !== null && row.variance !== undefined ? parseExactMoney(row.variance, 'variance', { allowNegative: true }) : null,
  };
}

function mapCashMovementRow(row: any): PosCashMovementRecord {
  return {
    ...row,
    amount: parseExactMoney(row.amount),
  };
}

function mapReturnRow(row: any): PosReturnRecord {
  return {
    ...row,
    refund_amount: parseExactMoney(row.refund_amount),
  };
}

function mapReturnItemRow(row: any): PosReturnItemRecord {
  return {
    ...row,
    quantity: toQtyString(row.quantity),
    refund_amount: parseExactMoney(row.refund_amount),
  };
}

export class PosRepository {
  private defaultClient: DatabaseClient;

  constructor(client?: DatabaseClient) {
    this.defaultClient = client || getDatabaseClient();
  }

  private getClient(client?: DatabaseClient): DatabaseClient {
    return client || this.defaultClient;
  }

  async createSession(session: PosSessionRecord, client?: DatabaseClient): Promise<PosSessionRecord> {
    const db = this.getClient(client);
    const res = await db.query<any>(
      `INSERT INTO pos_sessions (
        id, organization_id, location_id, terminal_id, cashier_name,
        status, opening_cash, expected_cash, opened_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
      RETURNING id, organization_id, location_id, terminal_id, cashier_name,
                status, opening_cash, expected_cash, opened_at, created_at, updated_at`,
      [
        session.id,
        session.organization_id,
        session.location_id,
        session.terminal_id,
        session.cashier_name,
        session.status || 'OPEN',
        session.opening_cash,
        session.expected_cash,
      ]
    );
    return mapSessionRow(res.rows[0]);
  }

  async findSessionById(id: string, orgId?: string, client?: DatabaseClient): Promise<PosSessionRecord | null> {
    const db = this.getClient(client);
    const query = orgId
      ? `SELECT * FROM pos_sessions WHERE id = $1 AND organization_id = $2`
      : `SELECT * FROM pos_sessions WHERE id = $1`;
    const params = orgId ? [id, orgId] : [id];
    const res = await db.query<any>(query, params);
    if (res.rows.length === 0) return null;
    return mapSessionRow(res.rows[0]);
  }

  async getActiveSession(locationId: string, terminalId: string, orgId: string, client?: DatabaseClient): Promise<PosSessionRecord | null> {
    const db = this.getClient(client);
    const res = await db.query<any>(
      `SELECT * FROM pos_sessions 
       WHERE location_id = $1 AND terminal_id = $2 AND organization_id = $3 AND status = 'OPEN'
       ORDER BY opened_at DESC LIMIT 1`,
      [locationId, terminalId, orgId]
    );
    if (res.rows.length === 0) return null;
    return mapSessionRow(res.rows[0]);
  }

  async listSessions(
    options: { orgId: string; locationId?: string; limit?: number; offset?: number },
    client?: DatabaseClient
  ): Promise<PosSessionRecord[]> {
    const db = this.getClient(client);
    const conditions = ['organization_id = $1'];
    const params: any[] = [options.orgId];

    if (options.locationId) {
      params.push(options.locationId);
      conditions.push(`location_id = $${params.length}`);
    }

    const limit = options.limit || 50;
    const offset = options.offset || 0;
    params.push(limit, offset);

    const res = await db.query<any>(
      `SELECT * FROM pos_sessions 
       WHERE ${conditions.join(' AND ')} 
       ORDER BY opened_at DESC 
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );
    return res.rows.map(mapSessionRow);
  }

  async getSessionSummary(sessionId: string, orgId: string, client?: DatabaseClient): Promise<PosSessionSummary> {
    const db = this.getClient(client);
    const salesRes = await db.query<any>(
      `SELECT COUNT(DISTINCT o.id)::int AS transactions_count,
              COALESCE(SUM(o.total_amount), 0) AS total_sales
         FROM orders o
        WHERE o.pos_session_id = $1 AND o.organization_id = $2`,
      [sessionId, orgId]
    );

    const tenderRes = await db.query<any>(
      `SELECT
         COALESCE(SUM(CASE WHEN LOWER(TRIM(p.payment_method)) = 'cash' THEN p.amount ELSE 0 END), 0) AS total_cash_sales,
         COALESCE(SUM(CASE WHEN LOWER(TRIM(p.payment_method)) IN ('card', 'credit card', 'debit card') THEN p.amount ELSE 0 END), 0) AS total_card_sales,
         COALESCE(SUM(CASE WHEN LOWER(TRIM(p.payment_method)) IN ('mobile money', 'mobilemoney', 'mobile') THEN p.amount ELSE 0 END), 0) AS total_mobile_sales,
         COALESCE(SUM(CASE WHEN LOWER(TRIM(p.payment_method)) IN ('wallet', 'digital wallet') THEN p.amount ELSE 0 END), 0) AS total_wallet_sales
       FROM payments p
       JOIN orders o ON o.id = p.order_id
      WHERE o.pos_session_id = $1
        AND o.organization_id = $2
        AND p.organization_id = $2
        AND p.status = 'Completed'`,
      [sessionId, orgId]
    );

    const refundRes = await db.query<any>(
      `SELECT COALESCE(SUM(pr.refund_amount), 0) AS total
         FROM pos_returns pr
         JOIN orders o ON o.id = pr.order_id AND o.organization_id = $2
        WHERE o.pos_session_id = $1 AND pr.organization_id = $2`,
      [sessionId, orgId]
    );

    const movementRes = await db.query<any>(
      `SELECT
         COALESCE(SUM(CASE WHEN type = 'Cash In' THEN amount ELSE 0 END), 0) AS cash_in_total,
         COALESCE(SUM(CASE WHEN type = 'Cash Out' THEN amount ELSE 0 END), 0) AS cash_out_total
       FROM pos_cash_movements
      WHERE session_id = $1`,
      [sessionId]
    );

    const tender = tenderRes.rows[0] || {};
    return {
      transactions_count: Number(salesRes.rows[0]?.transactions_count || 0),
      total_sales: parseExactMoney(salesRes.rows[0]?.total_sales || '0'),
      total_cash_sales: parseExactMoney(tender.total_cash_sales || '0'),
      total_card_sales: parseExactMoney(tender.total_card_sales || '0'),
      total_mobile_sales: parseExactMoney(tender.total_mobile_sales || '0'),
      total_wallet_sales: parseExactMoney(tender.total_wallet_sales || '0'),
      total_refunds: parseExactMoney(refundRes.rows[0]?.total || '0'),
      cash_in_total: parseExactMoney(movementRes.rows[0]?.cash_in_total || '0'),
      cash_out_total: parseExactMoney(movementRes.rows[0]?.cash_out_total || '0'),
    };
  }

  async updateSessionExpectedCash(id: string, newExpected: string, client?: DatabaseClient): Promise<void> {
    const db = this.getClient(client);
    await db.query(
      `UPDATE pos_sessions SET expected_cash = $1, updated_at = NOW() WHERE id = $2`,
      [newExpected, id]
    );
  }

  async closeSession(
    id: string,
    params: {
      counted_cash: string;
      variance: string;
      closing_actor: string;
      expected_cash: string;
    },
    client?: DatabaseClient
  ): Promise<PosSessionRecord> {
    const db = this.getClient(client);
    const res = await db.query<any>(
      `UPDATE pos_sessions 
       SET status = 'CLOSED', counted_cash = $1, variance = $2, closing_actor = $3, expected_cash = $4, closed_at = NOW(), updated_at = NOW()
       WHERE id = $5
       RETURNING *`,
      [params.counted_cash, params.variance, params.closing_actor, params.expected_cash, id]
    );
    if (res.rows.length === 0) {
      throw new Error(`SESSION_NOT_FOUND: Failed to close POS Session '${id}'.`);
    }
    return mapSessionRow(res.rows[0]);
  }

  async createCashMovement(movement: PosCashMovementRecord, client?: DatabaseClient): Promise<PosCashMovementRecord> {
    const db = this.getClient(client);
    const res = await db.query<any>(
      `INSERT INTO pos_cash_movements (id, session_id, type, amount, reason, performed_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [movement.id, movement.session_id, movement.type, movement.amount, movement.reason, movement.performed_by]
    );
    return mapCashMovementRow(res.rows[0]);
  }

  async listCashMovements(sessionId: string, client?: DatabaseClient): Promise<PosCashMovementRecord[]> {
    const db = this.getClient(client);
    const res = await db.query<any>(
      `SELECT * FROM pos_cash_movements WHERE session_id = $1 ORDER BY created_at ASC, id ASC`,
      [sessionId]
    );
    return res.rows.map(mapCashMovementRow);
  }

  async listCashMovementsForSessions(
    sessionIds: string[],
    orgId: string,
    client?: DatabaseClient
  ): Promise<Map<string, PosCashMovementRecord[]>> {
    const map = new Map<string, PosCashMovementRecord[]>();
    if (!orgId || sessionIds.length === 0) return map;
    const db = this.getClient(client);
    const res = await db.query<any>(
      `SELECT m.*
         FROM pos_cash_movements m
         JOIN pos_sessions s ON s.id = m.session_id
        WHERE m.session_id = ANY($1::text[])
          AND s.organization_id = $2
        ORDER BY m.created_at ASC, m.id ASC`,
      [sessionIds, orgId]
    );
    for (const row of res.rows) {
      const mapped = mapCashMovementRow(row);
      const list = map.get(mapped.session_id) || [];
      list.push(mapped);
      map.set(mapped.session_id, list);
    }
    return map;
  }

  async getSessionReconciliationMap(
    sessionIds: string[],
    orgId: string,
    client?: DatabaseClient
  ): Promise<Map<string, PosSessionReconciliationRecord>> {
    const map = new Map<string, PosSessionReconciliationRecord>();
    if (!orgId || sessionIds.length === 0) return map;
    const db = this.getClient(client);
    const res = await db.query<any>(
      `SELECT entity_id, actor_name, metadata, timestamp
         FROM audit_events
        WHERE organization_id = $1
          AND entity_type = 'pos_sessions'
          AND action = 'pos.session_close'
          AND entity_id = ANY($2::text[])
        ORDER BY timestamp DESC`,
      [orgId, sessionIds]
    );
    for (const row of res.rows) {
      if (map.has(row.entity_id)) continue;
      let meta = row.metadata;
      if (typeof meta === 'string') {
        try {
          meta = JSON.parse(meta);
        } catch {
          meta = {};
        }
      }
      const recon = meta?.reconciliation;
      if (recon && typeof recon === 'object') {
        map.set(row.entity_id, {
          primaryCount: Number(recon.primaryCount ?? meta.counted_cash ?? 0),
          secondCount: Number(recon.secondCount ?? recon.primaryCount ?? meta.counted_cash ?? 0),
          isDoubleChecked: Boolean(recon.isDoubleChecked ?? true),
          verifierName: recon.verifierName || row.actor_name || undefined,
          variance: Number(recon.variance ?? meta.variance ?? 0),
          varianceReason: recon.varianceReason || 'Balanced',
          notes: recon.notes || undefined,
          denominations: recon.denominations || undefined,
          supervisorApproved: Boolean(recon.supervisorApproved ?? true),
          supervisorName: recon.supervisorName || row.actor_name || undefined,
          ledgerEntryId: recon.ledgerEntryId || `ledg-shf-${row.entity_id}`,
          reconciledAt: recon.reconciledAt || (row.timestamp ? new Date(row.timestamp).toISOString() : new Date().toISOString()),
        });
      }
    }
    return map;
  }

  async createReturn(
    returnRec: PosReturnRecord,
    items: PosReturnItemRecord[],
    client?: DatabaseClient
  ): Promise<{ returnRecord: PosReturnRecord; items: PosReturnItemRecord[] }> {
    const db = this.getClient(client);

    return db.withTransaction(async (tx) => {
      // 1. Check if return already exists (using unique transaction constraint)
      const retRes = await tx.query<any>(
        `INSERT INTO pos_returns (id, organization_id, order_id, refund_amount, refund_method, performed_by, reason, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [
          returnRec.id,
          returnRec.organization_id,
          returnRec.order_id,
          returnRec.refund_amount,
          returnRec.refund_method,
          returnRec.performed_by,
          returnRec.reason || null,
          returnRec.idempotency_key || null,
        ]
      );
      const savedReturn = mapReturnRow(retRes.rows[0]);

      const savedItems: PosReturnItemRecord[] = [];
      for (const item of items) {
        const itemRes = await tx.query<any>(
          `INSERT INTO pos_return_items (id, return_id, variant_id, quantity, refund_amount)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING *`,
          [item.id, returnRec.id, item.variant_id, item.quantity, item.refund_amount]
        );
        savedItems.push(mapReturnItemRow(itemRes.rows[0]));
      }

      return {
        returnRecord: savedReturn,
        items: savedItems,
      };
    });
  }

  async listReturnsByOrderId(orderId: string, client?: DatabaseClient): Promise<PosReturnRecord[]> {
    const db = this.getClient(client);
    const res = await db.query<any>(
      `SELECT * FROM pos_returns WHERE order_id = $1 ORDER BY created_at DESC`,
      [orderId]
    );
    return res.rows.map(mapReturnRow);
  }

  async listReturnsByOrg(
    orgId: string,
    options: { query?: string; limit?: number } = {},
    client?: DatabaseClient
  ): Promise<
    Array<
      PosReturnRecord & {
        order_number: string;
        order_total: string;
        payment_status: string;
        customer_name?: string | null;
        items_count: number;
      }
    >
  > {
    if (!orgId || typeof orgId !== 'string' || orgId.trim() === '') {
      throw new Error('TENANT_REQUIRED: orgId is required to list returns.');
    }
    const db = this.getClient(client);
    const limit = Math.min(Math.max(Number(options.limit) || 25, 1), 50);
    const params: any[] = [orgId];
    const conditions = ['pr.organization_id = $1', 'o.organization_id = $1'];

    if (options.query && options.query.trim()) {
      const search = `%${options.query.trim().replace(/^#+/, '')}%`;
      params.push(search);
      const idx = params.length;
      conditions.push(`(o.order_number ILIKE $${idx} OR pr.id ILIKE $${idx} OR pr.performed_by ILIKE $${idx})`);
    }

    params.push(limit);
    const limitIdx = params.length;

    const res = await db.query<any>(
      `SELECT pr.*,
              o.order_number,
              o.total_amount AS order_total,
              o.payment_status,
              c.name AS customer_name,
              COALESCE((SELECT COUNT(*)::int FROM pos_return_items pri WHERE pri.return_id = pr.id), 0) AS items_count
         FROM pos_returns pr
         JOIN orders o ON o.id = pr.order_id AND o.organization_id = pr.organization_id
         LEFT JOIN customers c ON c.id = o.customer_id AND c.organization_id = o.organization_id
        WHERE ${conditions.join(' AND ')}
        ORDER BY pr.created_at DESC
        LIMIT $${limitIdx}`,
      params
    );

    return res.rows.map((row: any) => ({
      ...mapReturnRow(row),
      reason: stripReturnFingerprintPrefix(row.reason),
      order_number: row.order_number,
      order_total: parseExactMoney(row.order_total || '0'),
      payment_status: row.payment_status,
      customer_name: row.customer_name || null,
      items_count: Number(row.items_count || 0),
    }));
  }

  async getReturnItems(returnId: string, client?: DatabaseClient): Promise<PosReturnItemRecord[]> {
    const db = this.getClient(client);
    const res = await db.query<any>(
      `SELECT * FROM pos_return_items WHERE return_id = $1`,
      [returnId]
    );
    return res.rows.map(mapReturnItemRow);
  }
}

export function stripReturnFingerprintPrefix(reason?: string | null): string {
  if (!reason) return '';
  return reason.replace(/^\[idempotency_fingerprint:[a-f0-9]{64}\]/, '').trim();
}

