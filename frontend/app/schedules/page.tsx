'use client';

import { useEffect, useState, useCallback } from 'react';
import { Trash2, Power, Plus, Edit2, Clock } from 'lucide-react';
import Link from 'next/link';
import Sidebar from '@/components/Sidebar';
import { scheduleAPI } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

const TENANT_ID = process.env.NEXT_PUBLIC_TENANT_ID || 'tenant-123';

export default function SchedulesPage() {
  const { currentTenantId } = useAuth();
  const [schedules, setSchedules] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

const fetchSchedules = useCallback(async (tenantId: string) => {
    try {
      setLoading(true);
      setError('');
      console.log('📋 Fetching schedules for tenant:', tenantId);
      
      const response = await scheduleAPI.list(tenantId); // ✅ Correct API call
      setSchedules(response.data);
      console.log('✅ Schedules fetched:', response.data?.length ?? 0);
    } catch (err: any) {
      console.error('❌ Failed to fetch schedules:', err);
      setError(err.message || 'Failed to load schedules');
    } finally {
      setLoading(false);
    }
  }, []);

  // ✅ CONSOLIDATED: Single useEffect for both initial fetch and polling
  useEffect(() => {
    // Guard: Don't fetch if no tenant
    if (!currentTenantId) {
      console.log('⏳ Waiting for tenant ID...');
      return;
    }

    // Initial fetch
    fetchSchedules(currentTenantId);

    // Setup polling interval (every 10 seconds)
    const interval = setInterval(() => {
      fetchSchedules(currentTenantId);
    }, 10000);

    // Cleanup interval on unmount or when tenant changes
    return () => {
      console.log('🧹 Clearing interval');
      clearInterval(interval);
    };
  }, [currentTenantId, fetchSchedules]); // Re-setup when tenant changes


  const handleToggle = async (scheduleId: string, currentStatus: boolean) => {
    try {
      // Note: You'll need to add an update endpoint to API
      console.log(`Toggle schedule ${scheduleId} to ${!currentStatus}`);
      if (!currentTenantId) {
        console.warn('No tenant ID available, skipping refresh');
        return;
      }
      // Placeholder: call API to update the schedule active state when available
      // await scheduleAPI.update(scheduleId, { is_active: !currentStatus }, currentTenantId);
      await fetchSchedules(currentTenantId);
    } catch (err) {
      console.error('Failed to toggle:', err);
    }
  };

  const handleDelete = async (scheduleId: string) => {
    if (!confirm('Are you sure you want to delete this schedule?')) return;
    try {
      // Note: You'll need to add a delete endpoint to API
      console.log(`Delete schedule ${scheduleId}`);
      if (!currentTenantId) {
        console.warn('No tenant ID available, skipping refresh');
        return;
      }
      // Placeholder: call API to delete the schedule when available
      // await scheduleAPI.delete(scheduleId, currentTenantId);
      await fetchSchedules(currentTenantId);
    } catch (err) {
      console.error('Failed to delete:', err);
    }
  };

  if (loading) {
    return (
      <div className="flex">
        <Sidebar />
        <main className="flex-1 ml-64 p-8 bg-slate-50">
          <div className="animate-pulse text-center py-12">
            <Clock className="inline animate-spin mb-4" />
            <p className="text-slate-600">Loading schedules...</p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex">
      <Sidebar />
      <main className="flex-1 ml-64 p-8 bg-slate-50 min-h-screen">
        <div className="max-w-6xl mx-auto">
          {/* Header */}
          <div className="flex justify-between items-center mb-8">
            <div>
              <h1 className="text-4xl font-bold text-slate-900">Schedules</h1>
              <p className="text-slate-600 mt-1">Manage all your cron schedules</p>
            </div>
            <Link
              href="/create"
              className="flex items-center gap-2 px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium transition"
            >
              <Plus size={20} />
              New Schedule
            </Link>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-6 text-red-700">
              {error}
            </div>
          )}

          {schedules.length === 0 ? (
            <div className="bg-white rounded-lg shadow p-12 text-center border border-slate-200">
              <Clock size={48} className="mx-auto text-slate-300 mb-4" />
              <p className="text-slate-500 text-lg mb-4">No schedules yet</p>
              <Link
                href="/create"
                className="inline-block px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
              >
                Create your first schedule
              </Link>
            </div>
          ) : (
            <div className="bg-white rounded-lg shadow overflow-hidden border border-slate-200">
              <table className="w-full">
                <thead className="bg-slate-100 border-b border-slate-200">
                  <tr>
                    <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">
                      Job
                    </th>
                    <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">
                      CRON Expression
                    </th>
                    <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">
                      Timezone
                    </th>
                    <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">
                      Next Run
                    </th>
                    <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">
                      Status
                    </th>
                    <th className="px-6 py-4 text-right text-sm font-semibold text-slate-900">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {schedules.map((schedule) => (
                    <tr
                      key={schedule.id}
                      className="hover:bg-slate-50 transition"
                    >
                      <td className="px-6 py-4">
                        <div>
                          <p className="font-semibold text-slate-900">
                            {schedule.job_name}
                          </p>
                          <p className="text-xs text-slate-500 font-mono mt-1">
                            {schedule.id}
                          </p>
                        </div>
                      </td>
                      <td className="px-6 py-4 font-mono text-sm text-slate-600">
                        {schedule.cron_expr}
                      </td>
                      <td className="px-6 py-4 text-sm text-slate-600">
                        {schedule.timezone}
                      </td>
                      <td className="px-6 py-4 text-sm text-slate-600">
                        {new Date(schedule.next_run_at).toLocaleString()}
                      </td>
                      <td className="px-6 py-4">
                        <span
                          className={`inline-block px-3 py-1 rounded-full text-sm font-medium ${
                            schedule.is_active
                              ? 'bg-green-100 text-green-800'
                              : 'bg-red-100 text-red-800'
                          }`}
                        >
                          {schedule.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            onClick={() =>
                              handleToggle(
                                schedule.id,
                                schedule.is_active
                              )
                            }
                            className={`p-2 rounded transition ${
                              schedule.is_active
                                ? 'hover:bg-red-100 text-red-600'
                                : 'hover:bg-green-100 text-green-600'
                            }`}
                            title={
                              schedule.is_active ? 'Disable' : 'Enable'
                            }
                          >
                            <Power size={18} />
                          </button>
                          <button
                            onClick={() => handleDelete(schedule.id)}
                            className="p-2 hover:bg-red-100 rounded text-red-600 transition"
                            title="Delete"
                          >
                            <Trash2 size={18} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
