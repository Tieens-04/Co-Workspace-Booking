import { useEffect, useState } from 'react';
import { DEFAULT_SITE_CONFIG, siteConfigApi } from '../services/site-config.api';
import type { PublicSiteConfig } from '../types/site-config';

let cachedConfig: PublicSiteConfig | null = null;
let inflightRequest: Promise<PublicSiteConfig> | null = null;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isPositiveFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isValidPublicSiteConfig(data: unknown): data is PublicSiteConfig {
  if (!data || typeof data !== 'object') return false;
  const candidate = data as Record<string, unknown>;
  const contact = candidate.contact as Record<string, unknown> | undefined;
  const bookingPolicy = candidate.bookingPolicy as Record<string, unknown> | undefined;
  const onlinePayment = candidate.onlinePayment as Record<string, unknown> | undefined;
  if (
    !contact ||
    typeof contact !== 'object' ||
    !bookingPolicy ||
    typeof bookingPolicy !== 'object' ||
    !onlinePayment ||
    typeof onlinePayment !== 'object'
  ) {
    return false;
  }

  const validOnlinePayment =
    typeof onlinePayment.enabled === 'boolean' &&
    (onlinePayment.provider === null || onlinePayment.provider === 'VNPAY');

  const validMapsUrl =
    contact.mapsUrl === null ||
    (typeof contact.mapsUrl === 'string' && /^https:\/\//.test(contact.mapsUrl));

  return (
    validOnlinePayment &&
    isNonEmptyString(contact.address) &&
    isNonEmptyString(contact.hotline) &&
    isNonEmptyString(contact.email) &&
    validMapsUrl &&
    isNonEmptyString(contact.openingTime) &&
    isNonEmptyString(contact.closingTime) &&
    isNonEmptyString(contact.timezone) &&
    isPositiveFiniteNumber(bookingPolicy.slotDurationMinutes) &&
    isPositiveFiniteNumber(bookingPolicy.minDurationMinutes) &&
    isPositiveFiniteNumber(bookingPolicy.maxDurationMinutes) &&
    isPositiveFiniteNumber(bookingPolicy.advanceNoticeMinutes) &&
    isPositiveFiniteNumber(bookingPolicy.cancellationMinLeadMinutes) &&
    isPositiveFiniteNumber(bookingPolicy.rescheduleMinLeadMinutes) &&
    isPositiveFiniteNumber(bookingPolicy.maxAdvanceDays) &&
    isPositiveFiniteNumber(bookingPolicy.maxActiveBookingsPerCustomer) &&
    isNonEmptyString(bookingPolicy.termsVersion)
  );
}

function fetchSharedSiteConfig(): Promise<PublicSiteConfig> {
  if (cachedConfig) return Promise.resolve(cachedConfig);
  if (!inflightRequest) {
    inflightRequest = siteConfigApi
      .getPublicConfig()
      .then((res) => {
        if (res?.success && isValidPublicSiteConfig(res.data)) {
          cachedConfig = res.data;
          return res.data;
        }
        return DEFAULT_SITE_CONFIG;
      })
      .catch(() => DEFAULT_SITE_CONFIG)
      .finally(() => {
        inflightRequest = null;
      });
  }
  return inflightRequest;
}

export function resetSiteConfigCacheForTests(): void {
  cachedConfig = null;
  inflightRequest = null;
}

if (import.meta.env.MODE === 'test') {
  (globalThis as Record<string, unknown>).__cospaceResetSiteConfigCache =
    resetSiteConfigCacheForTests;
}

/**
 * Returns runtime venue contact & policy configuration from GET /api/v1/site-config,
 * starting synchronously with DEFAULT_SITE_CONFIG so public shells render immediately.
 */
export function useSiteConfig(): PublicSiteConfig {
  const [config, setConfig] = useState<PublicSiteConfig>(() => cachedConfig ?? DEFAULT_SITE_CONFIG);

  useEffect(() => {
    if (cachedConfig) return;
    let active = true;
    void fetchSharedSiteConfig().then((next) => {
      if (active) setConfig(next);
    });
    return () => {
      active = false;
    };
  }, []);

  return config;
}
