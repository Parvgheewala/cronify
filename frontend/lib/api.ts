// lib/api.ts
'use client';

import axios from 'axios';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

export const api = axios.create({
  baseURL: API_BASE,
  headers: { 'Content-Type': 'application/json' },
  timeout: 30000,
});

// Add bearer token to all requests
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('auth_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Handle 401 errors globally
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('auth_token');
      window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);

// ============================================================================
// API Functions with CORRECT endpoint paths
// ============================================================================

export const scheduleAPI = {
  list: (tenantId: string) =>
    api.get('/api/schedules', { params: { tenant_id: tenantId } }),
  
  get: (scheduleId: string) =>
    api.get(`/api/schedules/${scheduleId}`),
  
  create: (tenantId: string, data: any) =>
    api.post('/api/schedules', { tenant_id: tenantId, ...data }),
  
  update: (scheduleId: string, data: any) =>
    api.put(`/api/schedules/${scheduleId}`, data),
  
  delete: (scheduleId: string) =>
    api.delete(`/api/schedules/${scheduleId}`),
};

export const executionAPI = {
  list: (tenantId: string, params?: any) =>
    api.get('/api/executions', { params: { tenant_id: tenantId, ...params } }),
  
  get: (executionId: string) =>
    api.get(`/api/executions/${executionId}`),
  
  getAttempts: (executionId: string) =>
    api.get(`/api/executions/${executionId}/attempts`),
};

export const statsAPI = {
  dashboard: (tenantId: string) =>
    api.get('/api/stats', { params: { tenant_id: tenantId } }),
};

export const jobAPI = {
  list: (tenantId: string) =>
    api.get('/api/jobs', { params: { tenant_id: tenantId } }),
  
  get: (jobId: string) =>
    api.get(`/api/jobs/${jobId}`),
  
  create: (tenantId: string, data: any) =>
    api.post('/api/jobs', { tenant_id: tenantId, ...data }),
};

export default api;
