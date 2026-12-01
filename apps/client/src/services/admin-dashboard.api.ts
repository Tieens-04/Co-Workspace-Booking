import { apiClient } from './api';
import {
  DashboardKpiData,
  DashboardScheduleData,
  DashboardTrendsData,
  DashboardPeriodType,
} from '../types/admin-dashboard';

export interface AdminDashboardKpiApiResponse {
  success: boolean;
  message: string;
  data: DashboardKpiData;
}

export interface AdminDashboardTrendsApiResponse {
  success: boolean;
  message: string;
  data: DashboardTrendsData;
}

export interface AdminDashboardScheduleApiResponse {
  success: boolean;
  message: string;
  data: DashboardScheduleData;
}

export interface GetDashboardKpiParams {
  date?: string;
  period?: DashboardPeriodType;
  startDate?: string;
  endDate?: string;
}

export type GetDashboardTrendsParams = GetDashboardKpiParams;

export interface GetDashboardScheduleParams {
  date?: string;
  page?: number;
  limit?: number;
}

export const adminDashboardApi = {
  getDashboardKpi: async (
    params?: GetDashboardKpiParams,
    signal?: AbortSignal,
  ): Promise<AdminDashboardKpiApiResponse> => {
    const response = await apiClient.get<AdminDashboardKpiApiResponse>('/admin/dashboard/kpi', {
      params,
      signal,
    });
    return response.data;
  },

  getDashboardTrends: async (
    params?: GetDashboardTrendsParams,
    signal?: AbortSignal,
  ): Promise<AdminDashboardTrendsApiResponse> => {
    const response = await apiClient.get<AdminDashboardTrendsApiResponse>(
      '/admin/dashboard/trends',
      {
        params,
        signal,
      },
    );
    return response.data;
  },

  getDashboardSchedule: async (
    params?: GetDashboardScheduleParams,
    signal?: AbortSignal,
  ): Promise<AdminDashboardScheduleApiResponse> => {
    const response = await apiClient.get<AdminDashboardScheduleApiResponse>(
      '/admin/dashboard/schedule',
      {
        params,
        signal,
      },
    );
    return response.data;
  },
};
