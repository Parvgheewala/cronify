// lib/types.ts

export interface Schedule {
  id: string;
  job_id: string;
  cron_expr: string;
  timezone: string;
  jitter_ms: number;
  next_run_at: string;
  is_active: boolean;
  created_at: string;
}

export interface Execution {
  id: string;
  schedule_id: string;
  status: 'queued' | 'running' | 'success' | 'failed' | 'deadletter';
  due_at: string;
  created_at: string;
  info?: Record<string, any>;
}

export interface Attempt {
  id: string;
  execution_id: string;
  attempt_number: number;
  status: 'success' | 'failed' | 'timeout';
  http_status?: number;
  error_message?: string;
  response_time_ms: number;
  completed_at: string;
}

export interface DashboardStats {
  total_schedules: number;
  active_schedules: number;
  total_executions: number;
  successful_executions: number;
  failed_executions: number;
  success_rate: number;
  avg_response_time: number;
  latest_executions: Execution[];
}

export interface User {
  id: string;
  email: string;
  name?: string;
  oauth_provider: string;
  created_at: string;
}

export interface Tenant {
  id: string;
  name: string;
  created_at: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
}

export interface AuthContextType {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (token: string) => Promise<void>;
  logout: () => void;
  setUser: (user: User) => void;
}
