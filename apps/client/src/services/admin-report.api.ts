import { apiClient } from './api';

export type ReportKind = 'bookings' | 'revenue';
export type ReportPaymentStatus = 'UNPAID' | 'PAID' | 'PARTIALLY_REFUNDED' | 'REFUNDED';

export interface ReportExportParams {
  startDate: string;
  endDate: string;
  paymentStatus?: ReportPaymentStatus;
}

/** Downloads an ADMIN CSV report (CWB-69) through the authenticated API client. */
export const adminReportApi = {
  async download(kind: ReportKind, params: ReportExportParams): Promise<Blob> {
    const response = await apiClient.get<Blob>(`/admin/reports/${kind}.csv`, {
      params,
      responseType: 'blob',
    });
    return response.data;
  },
};

export { saveBlob } from '../utils/blob';
