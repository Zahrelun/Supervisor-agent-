import { findProductById } from '../config/products.js';

const THIRTY_DAY_WINDOW = 30;
const FINAL_NOTICE_WINDOW = 7;
const ARCHIVE_AFTER_FINAL_NOTICE_DAYS = 3;

function daysBetween(a, b) {
  return Math.round((a.getTime() - b.getTime()) / (24 * 60 * 60 * 1000));
}

/**
 * Worker 4: runs on a schedule, not a trigger. Sends 30-day renewal
 * notices, a final notice 7 days past expiry, and archives access for
 * licenses that never renewed — then sends a reactivation note.
 */
export class RenewalWorker {
  /**
   * @param {{ crm: import('../integrations/crm.js').InMemoryCrm }} deps
   */
  constructor({ crm }) {
    this.crm = crm;
  }

  run(now = new Date()) {
    return {
      thirtyDayNotices: this.sendThirtyDayNotices(now),
      finalNotices: this.sendFinalNotices(now),
      archived: this.archiveLapsedLicenses(now),
    };
  }

  sendThirtyDayNotices(now) {
    const expiring = this.crm.listLicensesExpiringWithin(THIRTY_DAY_WINDOW, now);
    const notices = [];
    for (const license of expiring) {
      if (license.thirtyDayNoticeSentAt) continue;
      const product = findProductById(license.productId);
      this.crm.upsertLicense({ ...license, thirtyDayNoticeSentAt: now.toISOString() });
      notices.push(this.buildThirtyDayNotice(license, product));
    }
    return notices;
  }

  sendFinalNotices(now) {
    const expired = this.crm.listLicensesExpiredWithin(FINAL_NOTICE_WINDOW, now);
    const notices = [];
    for (const license of expired) {
      if (license.finalNoticeSentAt) continue;
      const product = findProductById(license.productId);
      this.crm.upsertLicense({ ...license, status: 'lapsed', finalNoticeSentAt: now.toISOString() });
      notices.push(this.buildFinalNotice(license, product));
    }
    return notices;
  }

  archiveLapsedLicenses(now) {
    const archived = [];
    for (const license of this.crm.listLicenses()) {
      if (license.status !== 'lapsed' || !license.finalNoticeSentAt) continue;
      const daysSinceFinalNotice = daysBetween(now, new Date(license.finalNoticeSentAt));
      if (daysSinceFinalNotice < ARCHIVE_AFTER_FINAL_NOTICE_DAYS) continue;

      const product = findProductById(license.productId);
      this.crm.upsertLicense({ ...license, status: 'archived', archivedAt: now.toISOString() });
      archived.push({
        to: license.email,
        subject: `Your access to ${product?.name ?? license.productId} has ended`,
        body: [
          `Your license for ${product?.name ?? 'this product'} wasn't renewed, so access has been archived.`,
          '',
          "If you still need it, you can reactivate anytime — nothing is deleted, it's just switched off.",
          '',
          `Reactivate here: https://unboundstatus.com/products/${license.productId}/reactivate`,
        ].join('\n'),
      });
    }
    return archived;
  }

  /** Explicit renewal action (e.g. after the customer pays through the renewal link). */
  recordRenewal(licenseId, now = new Date()) {
    const license = this.crm.getLicense(licenseId);
    if (!license) throw new Error(`Unknown license: ${licenseId}`);

    const renewed = this.crm.upsertLicense({
      ...license,
      status: 'active',
      purchasedAt: now.toISOString(),
      expiresAt: addMonths(now, 11).toISOString(),
      thirtyDayNoticeSentAt: null,
      finalNoticeSentAt: null,
      archivedAt: null,
    });

    this.crm.recordTransaction({
      transactionId: `renewal:${licenseId}:${now.getTime()}`,
      email: license.email,
      productId: license.productId,
      status: 'renewed',
    });

    return renewed;
  }

  buildThirtyDayNotice(license, product) {
    const name = product?.name ?? license.productId;
    return {
      to: license.email,
      subject: `Your ${name} license is up in 30 days`,
      body: [
        `Your ${name} license is up in 30 days.`,
        '',
        `If you still need access, renew now so it doesn't lapse.`,
        '',
        `Renew here: https://unboundstatus.com/products/${license.productId}/renew`,
        '',
        `If you don't need it anymore, no action needed — your access will end on ${new Date(license.expiresAt).toDateString()} and you won't be charged again.`,
      ].join('\n'),
    };
  }

  buildFinalNotice(license, product) {
    const name = product?.name ?? license.productId;
    return {
      to: license.email,
      subject: `Final notice — your ${name} access ends soon`,
      body: [
        `Your ${name} license expired ${Math.abs(daysBetween(new Date(), new Date(license.expiresAt)))} days ago.`,
        '',
        'This is the last renewal reminder before access is archived.',
        '',
        `Renew here: https://unboundstatus.com/products/${license.productId}/renew`,
      ].join('\n'),
    };
  }
}

function addMonths(date, months) {
  const result = new Date(date);
  result.setMonth(result.getMonth() + months);
  return result;
}
