'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { statsAPI } from '@/lib/api-client';
import { DashboardStats } from '@/lib/types';
import ProtectedRoute from '@/components/ProtectedRoute';
import Sidebar from '@/components/Sidebar';
import StatsCard from '@/components/StatsCard';
import { Activity, CheckCircle, AlertCircle, Clock, RefreshCw } from 'lucide-react';

export default function Home() {
  const { user, currentTenantId } = useAuth();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);

  const fetchStats = async () => {
    try {
      if (!currentTenantId) {
        setError('No tenant selected');
        setLoading(false);
        return;
      }

      const response = await statsAPI.dashboard(currentTenantId);
      setStats(response);
      setError(null);
      setLastUpdated(new Date().toLocaleTimeString());
    } catch (err: any) {
      setError(err.message || 'Failed to fetch stats');
      console.error('❌ Dashboard error:', err);
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    if (currentTenantId) {
      fetchStats();
      const interval = setInterval(() => {
        setIsRefreshing(true);
        fetchStats();
      }, 5000);
      return () => clearInterval(interval);
    }
  }, [currentTenantId]);

  const handleManualRefresh = () => {
    setIsRefreshing(true);
    fetchStats();
  };

  return (
    <ProtectedRoute>
      <div className="flex h-screen bg-slate-50">
        <Sidebar />
        <main className="flex-1 overflow-auto p-8">
          {/* Header */}
          <div className="flex justify-between items-center mb-8">
            <div>
              <h1 className="text-3xl font-bold text-slate-900">Dashboard</h1>
              <p className="text-slate-600 mt-1">
                Welcome, <strong>{user?.name || user?.email}</strong>
              </p>
              <p className="text-sm text-slate-500 mt-1">
                Tenant ID: <code className="bg-slate-100 px-2 py-1 rounded">{currentTenantId?.substring(0, 8)}...</code>
              </p>
            </div>
            <div className="flex items-center gap-4">
              <span className="text-sm text-slate-600">Last updated: {lastUpdated}</span>
              <button
                onClick={handleManualRefresh}
                disabled={isRefreshing}
                className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition disabled:opacity-50"
              >
                <RefreshCw size={16} className={isRefreshing ? 'animate-spin' : ''} />
              </button>
            </div>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded mb-6">
              ⚠️ {error}
            </div>
          )}

          {loading ? (
            <div className="text-slate-600">Loading dashboard...</div>
          ) : stats ? (
            <>
              {/* Stats Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
                <StatsCard
                  title="Active Schedules"
                  value={stats.active_schedules}
                  icon={<Clock className="text-blue-600" />}
                />
                <StatsCard
                  title="Total Executions"
                  value={stats.total_executions}
                  icon={<Activity className="text-purple-600" />}
                />
                <StatsCard
                  title="Successful"
                  value={stats.successful_executions}
                  icon={<CheckCircle className="text-green-600" />}
                />
                <StatsCard
                  title="Failed"
                  value={stats.failed_executions}
                  icon={<AlertCircle className="text-red-600" />}
                />
              </div>

              {/* System Status */}
              <div className="bg-white rounded-lg shadow p-6">
                <h2 className="text-lg font-semibold text-slate-900 mb-4">System Status</h2>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-sm text-slate-600">Dispatcher</p>
                    <p className="text-lg font-semibold text-green-600">✅ Running</p>
                  </div>
                  <div>
                    <p className="text-sm text-slate-600">Database</p>
                    <p className="text-lg font-semibold text-green-600">✅ Connected</p>
                  </div>
                  <div>
                    <p className="text-sm text-slate-600">Success Rate</p>
                    <p className="text-lg font-semibold">{stats.success_rate}%</p>
                  </div>
                  <div>
                    <p className="text-sm text-slate-600">Avg Response</p>
                    <p className="text-lg font-semibold">{stats.avg_response_time}ms</p>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="text-slate-600">No data available</div>
          )}
        </main>
      </div>
    </ProtectedRoute>
  );
}
