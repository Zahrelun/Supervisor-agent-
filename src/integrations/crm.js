/**
 * CRM abstraction. The real system talks to whatever CRM Unbound Status
 * runs; this in-memory implementation is the default so the rest of the
 * codebase (and its tests) never depend on network access.
 */
export class InMemoryCrm {
  constructor() {
    /** @type {Map<string, object>} keyed by license id */
    this.licenses = new Map();
    /** @type {object[]} */
    this.transactions = [];
    /** @type {object[]} */
    this.failedPayments = [];
  }

  upsertLicense(license) {
    this.licenses.set(license.id, { ...license });
    return this.licenses.get(license.id);
  }

  getLicense(id) {
    return this.licenses.get(id) ?? null;
  }

  listLicenses() {
    return [...this.licenses.values()];
  }

  /** Licenses whose expiresAt falls within the next `days` days (and haven't lapsed). */
  listLicensesExpiringWithin(days, now = new Date()) {
    const horizon = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
    return this.listLicenses().filter((license) => {
      if (license.status !== 'active') return false;
      const expiresAt = new Date(license.expiresAt);
      return expiresAt >= now && expiresAt <= horizon;
    });
  }

  /** Active licenses that expired between 0 and `days` days ago. */
  listLicensesExpiredWithin(days, now = new Date()) {
    const floor = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    return this.listLicenses().filter((license) => {
      if (license.status !== 'active' && license.status !== 'lapsed') return false;
      const expiresAt = new Date(license.expiresAt);
      return expiresAt < now && expiresAt >= floor;
    });
  }

  recordTransaction(transaction) {
    this.transactions.push({ ...transaction, loggedAt: new Date().toISOString() });
    return transaction;
  }

  recordFailedPayment(failure) {
    this.failedPayments.push({ ...failure, loggedAt: new Date().toISOString() });
    return failure;
  }

  /** Whether this email/product pair has already failed payment once before. */
  hasTransaction(transactionId) {
    return this.transactions.some((t) => t.transactionId === transactionId);
  }

  hasPriorFailedAttempt(email, productId) {
    return this.failedPayments.some((f) => f.email === email && f.productId === productId);
  }
}
