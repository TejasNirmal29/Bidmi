import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";

export interface InvoiceReconciliationJob {
  id: string;
  organizationId: string;
  paymentId: string;
  attemptCount: number;
  leaseToken: string;
}

export class PostgresBillingInvoiceReconciliationRepository {
  constructor(private readonly pool: Pool) {}

  async enqueue(client: PoolClient, input: { organizationId: string; paymentId: string }): Promise<void> {
    await client.query(`INSERT INTO billing_invoice_reconciliation_jobs
      (id,"organizationId","paymentId",application,status,"createdAt","updatedAt")
      VALUES ($1,$2,$3,'BIDMI_CORE','PENDING',now(),now()) ON CONFLICT ("paymentId") DO NOTHING`,
    [randomUUID(), input.organizationId, input.paymentId]);
  }

  async claim(limit = 20, leaseSeconds = 120): Promise<InvoiceReconciliationJob[]> {
    const result = await this.pool.query<InvoiceReconciliationJob>(`
      WITH candidates AS (
        SELECT id FROM billing_invoice_reconciliation_jobs
        WHERE (status IN ('PENDING','RETRY') AND ("nextAttemptAt" IS NULL OR "nextAttemptAt"<=now()))
          OR (status='PROCESSING' AND "leaseExpiresAt"<=now())
        ORDER BY "createdAt" FOR UPDATE SKIP LOCKED LIMIT $1
      )
      UPDATE billing_invoice_reconciliation_jobs j SET status='PROCESSING',"attemptCount"=j."attemptCount"+1,
        "leaseToken"=gen_random_uuid()::text,"leaseExpiresAt"=now()+make_interval(secs=>$2),"updatedAt"=now()
      FROM candidates c WHERE j.id=c.id
      RETURNING j.id,j."organizationId",j."paymentId",j."attemptCount",j."leaseToken"
    `, [limit, leaseSeconds]);
    return result.rows;
  }

  async complete(job: InvoiceReconciliationJob): Promise<void> {
    await this.pool.query(`UPDATE billing_invoice_reconciliation_jobs SET status='ISSUED',"completedAt"=now(),
      "lastErrorCode"=NULL,"leaseToken"=NULL,"leaseExpiresAt"=NULL,"nextAttemptAt"=NULL,"updatedAt"=now()
      WHERE id=$1 AND status='PROCESSING' AND "leaseToken"=$2`, [job.id, job.leaseToken]);
  }

  async defer(job: InvoiceReconciliationJob, input: { code: string; policyBlocked: boolean }): Promise<void> {
    const delaySeconds = Math.min(3600, 15 * 2 ** Math.min(job.attemptCount - 1, 8));
    await this.pool.query(`UPDATE billing_invoice_reconciliation_jobs SET
      status=CASE WHEN $3 THEN 'POLICY_BLOCKED' ELSE 'RETRY' END,
      "lastErrorCode"=$4,"leaseToken"=NULL,"leaseExpiresAt"=NULL,
      "nextAttemptAt"=CASE WHEN $3 THEN NULL ELSE now()+make_interval(secs=>$5) END,"updatedAt"=now()
      WHERE id=$1 AND status='PROCESSING' AND "leaseToken"=$2`, [job.id, job.leaseToken, input.policyBlocked, input.code, delaySeconds]);
  }

  async requeuePolicyBlocked(id: string): Promise<boolean> {
    const result = await this.pool.query(`UPDATE billing_invoice_reconciliation_jobs SET status='RETRY',"nextAttemptAt"=now(),"lastErrorCode"=NULL,"updatedAt"=now()
      WHERE id=$1 AND status='POLICY_BLOCKED'`, [id]);
    return result.rowCount === 1;
  }

  async listRecent(limit = 100) {
    const result = await this.pool.query(`SELECT id,"organizationId","paymentId",application,status,"attemptCount","nextAttemptAt","lastErrorCode","completedAt","createdAt","updatedAt"
      FROM billing_invoice_reconciliation_jobs ORDER BY "updatedAt" DESC,id LIMIT $1`, [Math.max(1, Math.min(limit, 500))]);
    return result.rows;
  }
}
