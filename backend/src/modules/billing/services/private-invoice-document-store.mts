import { randomUUID, createHash } from "node:crypto";
import { link, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { BillingInvoiceDocumentStore } from "./billing-invoice-issuance.service.mts";

export class PrivateInvoiceDocumentStore implements BillingInvoiceDocumentStore {
  private readonly root: string;
  constructor(rootDirectory: string) {
    if (!rootDirectory.trim()) throw new TypeError("A private invoice storage directory is required");
    this.root = path.resolve(rootDirectory);
  }

  async putIfAbsent(storageKey: string, contents: Buffer): Promise<{ sha256: string }> {
    const target = this.resolve(storageKey);
    await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    const digest = createHash("sha256").update(contents).digest("hex");
    const temporary = `${target}.${randomUUID()}.tmp`;
    await writeFile(temporary, contents, { flag: "wx", mode: 0o600 });
    try {
      try { await link(temporary, target); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        const existing = await readFile(target);
        const existingDigest = createHash("sha256").update(existing).digest("hex");
        if (existingDigest !== digest) throw new Error("Invoice document key already contains different bytes");
      }
    } finally { await unlink(temporary).catch(() => undefined); }
    return { sha256: digest };
  }

  async read(storageKey: string): Promise<Buffer> {
    return readFile(this.resolve(storageKey));
  }

  private resolve(storageKey: string): string {
    if (!/^billing-invoices\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.pdf$/.test(storageKey)) throw new TypeError("Invalid invoice storage key");
    const target = path.resolve(this.root, storageKey);
    const relative = path.relative(this.root, target);
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) throw new TypeError("Invoice storage key escapes its private root");
    return target;
  }
}
