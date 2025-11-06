// lib/api-client.ts
'use client';

import axios, { AxiosInstance, AxiosError, InternalAxiosRequestConfig } from 'axios';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

console.log('🌐 API Base URL:', API_BASE_URL);

// ============================================================================
// Axios Instance
// ============================================================================

export const apiClient: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 30000,
});

// ============================================================================
// Request Interceptor
// ============================================================================

apiClient.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    const token = localStorage.getItem('auth_token');

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    console.log(`📤 REQUEST: ${config.method?.toUpperCase()} ${config.url}`);
    if (config.params) {
      console.log(`   Params:`, config.params);
    }
    if (config.data && Object.keys(config.data).length > 0) {
      console.log(`   Body:`, config.data);
    }

    return config;
  },
  (error) => {
    console.error('❌ Request error:', error);
    return Promise.reject(error);
  }
);

// ============================================================================
// Response Interceptor
// ============================================================================

apiClient.interceptors.response.use(
  (response) => {
    console.log(`📥 RESPONSE: ${response.status} from ${response.config.url}`);
    return response;
  },
  (error: AxiosError) => {
    // Get detailed error info
    const status = error.response?.status;
    const data = error.response?.data;
    const url = error.config?.url;

    console.error('❌ HTTP ERROR:', {
      status,
      url,
      data,
      message: error.message,
    });

    if (status === 401) {
      console.error('❌ 401 Unauthorized - clearing token');
      localStorage.removeItem('auth_token');
      window.location.href = '/login';
    }

    return Promise.reject(error);
  }
);

// ============================================================================
// Auth API
// ============================================================================

export const authAPI = {
  oauthCallback: async (code: string, provider: string = 'google') => {
    try {
      console.log(
        `🔐 OAUTH CALLBACK: code=${code.substring(0, 20)}..., provider=${provider}`
      );

      // Create URL with query params for clarity
      const url = `/api/auth/oauth-callback?code=${encodeURIComponent(
        code
      )}&provider=${encodeURIComponent(provider)}`;
      console.log(`🔗 URL:`, url);

      // Send POST with empty body, query params in URL
      const response = await apiClient.post(url);

      console.log('✅ OAuth successful - token received');
      return response.data;
    } catch (error: any) {
      const errorMessage = error.response?.data?.detail || error.message;
      console.error('❌ OAuth callback error:', errorMessage);
      throw new Error(errorMessage || 'OAuth authentication failed');
    }
  },

  getCurrentUser: async () => {
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) {
        throw new Error('No token found');
      }

      const response = await axios.get(`${API_BASE_URL}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      return response.data;
    } catch (error: any) {
      console.error('❌ Failed to fetch user:', error.message);
      throw error;
    }
  },

  logout: async () => {
    try {
      await apiClient.post('/api/auth/logout');
      localStorage.removeItem('auth_token');
      console.log('✅ Logged out');
    } catch (error) {
      console.error('❌ Logout failed:', error);
    }
  },
};

// ============================================================================
// Tenant API
// ============================================================================

export const tenantAPI = {
  list: async () => {
    const response = await apiClient.get('/api/tenants');
    return response.data;
  },

  create: async (name: string) => {
    const response = await apiClient.post('/api/tenants', { name });
    return response.data;
  },

  get: async (tenantId: string) => {
    const response = await apiClient.get(`/api/tenants/${tenantId}`);
    return response.data;
  },
};

// ============================================================================
// Job API
// ============================================================================

export const jobAPI = {
  list: async (tenantId: string) => {
    const response = await apiClient.get('/api/jobs', {
      params: { tenant_id: tenantId },
    });
    return response.data;
  },

  create: async (tenantId: string, data: any) => {
    const response = await apiClient.post('/api/jobs', {
      tenant_id: tenantId,
      ...data,
    });
    return response.data;
  },

  get: async (jobId: string) => {
    const response = await apiClient.get(`/api/jobs/${jobId}`);
    return response.data;
  },
};

// ============================================================================
// Schedule API
// ============================================================================

export const scheduleAPI = {
  list: async (tenantId: string) => {
    const response = await apiClient.get('/api/schedules', {
      params: { tenant_id: tenantId },
    });
    return response.data;
  },

  create: async (tenantId: string, data: any) => {
    const response = await apiClient.post('/api/schedules', {
      tenant_id: tenantId,
      ...data,
    });
    return response.data;
  },

  get: async (scheduleId: string) => {
    const response = await apiClient.get(`/api/schedules/${scheduleId}`);
    return response.data;
  },

  update: async (scheduleId: string, data: any) => {
    const response = await apiClient.put(`/api/schedules/${scheduleId}`, data);
    return response.data;
  },

  delete: async (scheduleId: string) => {
    await apiClient.delete(`/api/schedules/${scheduleId}`);
  },
};

// ============================================================================
// Execution API
// ============================================================================

export const executionAPI = {
  list: async (tenantId: string, status?: string) => {
    const response = await apiClient.get('/api/executions', {
      params: {
        tenant_id: tenantId,
        status,
      },
    });
    return response.data;
  },

  get: async (executionId: string) => {
    const response = await apiClient.get(`/api/executions/${executionId}`);
    return response.data;
  },

  getAttempts: async (executionId: string) => {
    const response = await apiClient.get(
      `/api/executions/${executionId}/attempts`
    );
    return response.data;
  },

  manual: async (jobId: string, scheduleId?: string) => {
    const response = await apiClient.post('/api/executions/manual', {
      job_id: jobId,
      schedule_id: scheduleId,
    });
    return response.data;
  },
};

// ============================================================================
// Statistics API
// ============================================================================

export const statsAPI = {
  dashboard: async (tenantId: string) => {
    const response = await apiClient.get('/api/stats', {
      params: { tenant_id: tenantId },
    });
    return response.data;
  },
};

// ============================================================================
// Health Check API
// ============================================================================

export const healthAPI = {
  check: async () => {
    const response = await axios.get(`${API_BASE_URL}/health`);
    return response.data;
  },

  ready: async () => {
    const response = await axios.get(`${API_BASE_URL}/ready`);
    return response.data;
  },
};

export default apiClient;
