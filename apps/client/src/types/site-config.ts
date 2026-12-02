export interface SiteContactConfig {
  address: string;
  hotline: string;
  email: string;
  mapsUrl: string | null;
  openingTime: string;
  closingTime: string;
  timezone: string;
}

export interface SiteBookingPolicyConfig {
  slotDurationMinutes: number;
  minDurationMinutes: number;
  maxDurationMinutes: number;
  advanceNoticeMinutes: number;
  cancellationMinLeadMinutes: number;
  rescheduleMinLeadMinutes: number;
  maxAdvanceDays: number;
  maxActiveBookingsPerCustomer: number;
  termsVersion: string;
}

export interface SiteOnlinePaymentConfig {
  enabled: boolean;
  provider: 'VNPAY' | null;
}

export interface PublicSiteConfig {
  contact: SiteContactConfig;
  bookingPolicy: SiteBookingPolicyConfig;
  onlinePayment: SiteOnlinePaymentConfig;
}
