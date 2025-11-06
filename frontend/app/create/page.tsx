'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import Sidebar from '@/components/Sidebar';
import { scheduleAPI, api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { jobAPI } from '@/lib/api-client'

const TENANT_ID = process.env.NEXT_PUBLIC_TENANT_ID || 'tenant-123';

const CRON_TEMPLATES = [
  { label: 'Every minute', value: '* * * * *' },
  { label: 'Every 5 minutes', value: '*/5 * * * *' },
  { label: 'Every 15 minutes', value: '*/15 * * * *' },
  { label: 'Every hour', value: '0 * * * *' },
  { label: 'Every 2 hours', value: '0 */2 * * *' },
  { label: 'Daily at 9 AM', value: '0 9 * * *' },
  { label: 'Daily at 6 PM', value: '0 18 * * *' },
  { label: 'Monday at 9 AM', value: '0 9 * * 1' },
  { label: 'Friday at 5 PM', value: '0 17 * * 5' },
  { label: 'First day of month', value: '0 0 1 * *' },
  { label: 'Every Sunday', value: '0 0 * * 0' },
];

const TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Asia/Tokyo',
  'Asia/Shanghai',
  'Asia/Hong_Kong',
  'Asia/Singapore',
  'Australia/Sydney',
  'Australia/Melbourne',
  'India/Kolkata',
];

export default function CreatePage() {
  const { currentTenantId } = useAuth();  
  const router = useRouter();
  const [formData, setFormData] = useState({
    job_id: '',
    cron_expr: '*/5 * * * *',
    timezone: 'UTC',
    jitter_ms: 0,
  });
  const [jobs, setJobs] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');



  // Fetch available jobs on mount
useEffect(() => {
    // Guard clause: Don't fetch if no tenant ID
    if (!currentTenantId) {
      console.log('⏳ Waiting for tenant ID...');
      return;
    }

    const fetchJobs = async () => {
      setLoading(true);
      setError('');
      
      try {
        console.log('📋 Fetching jobs for tenant:', currentTenantId);
        const jobs = await jobAPI.list(currentTenantId); // ✅ Correct API call
        setJobs(jobs);
        console.log('✅ Jobs fetched:', jobs.length);
      } catch (err) {
        console.error('❌ Failed to fetch jobs:', err);
        setError('Failed to load jobs. Please try again.');
      } finally {
        setLoading(false);
      }
    };

    fetchJobs();
  }, [currentTenantId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setLoading(true);

    try {
      await scheduleAPI.create(TENANT_ID, formData);
      setSuccess('Schedule created successfully! Redirecting...');
      setTimeout(() => {
        router.push('/schedules');
      }, 1500);
    } catch (err: any) {
      setError(err.message || 'Failed to create schedule');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex">
      <Sidebar />
      <main className="flex-1 ml-64 p-8 bg-slate-50 min-h-screen">
        <div className="max-w-2xl mx-auto">
          <h1 className="text-4xl font-bold text-slate-900 mb-2">Create Schedule</h1>
          <p className="text-slate-600 mb-8">Set up a new cron schedule for your jobs</p>

          <form
            onSubmit={handleSubmit}
            className="bg-white rounded-lg shadow border border-slate-200 p-8 space-y-6"
          >
            {error && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-red-700">
                ❌ {error}
              </div>
            )}

            {success && (
              <div className="bg-green-50 border border-green-200 rounded-lg p-4 text-green-700">
                ✅ {success}
              </div>
            )}

            {/* Job Selection */}
            <div>
              <label className="block text-sm font-semibold text-slate-900 mb-2">
                Select Job *
              </label>
              <select
                value={formData.job_id}
                onChange={(e) =>
                  setFormData({ ...formData, job_id: e.target.value })
                }
                className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                required
              >
                <option value="">-- Choose a job --</option>
                {jobs.map((job) => (
                  <option key={job.id} value={job.id}>
                    {job.name}
                  </option>
                ))}
              </select>
              {jobs.length === 0 && (
                <p className="text-sm text-amber-600 mt-1">
                  ⚠️ No jobs available. Create a job first.
                </p>
              )}
            </div>

            {/* CRON Expression */}
            <div>
              <label className="block text-sm font-semibold text-slate-900 mb-2">
                CRON Expression *
              </label>
              <input
                type="text"
                placeholder="0 0 * * *"
                value={formData.cron_expr}
                onChange={(e) =>
                  setFormData({ ...formData, cron_expr: e.target.value })
                }
                className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                required
              />
              <p className="text-xs text-slate-500 mt-1">
                Format: minute hour day month weekday (0-6, 0=Sunday)
              </p>
            </div>

            {/* CRON Templates */}
            <div>
              <p className="text-sm font-semibold text-slate-900 mb-3">Quick Templates</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {CRON_TEMPLATES.map((template) => (
                  <button
                    key={template.value}
                    type="button"
                    onClick={() =>
                      setFormData({ ...formData, cron_expr: template.value })
                    }
                    className="px-3 py-2 text-sm bg-slate-100 text-slate-700 rounded hover:bg-blue-100 hover:text-blue-700 transition font-medium text-left"
                  >
                    {template.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Timezone */}
            <div>
              <label className="block text-sm font-semibold text-slate-900 mb-2">
                Timezone *
              </label>
              <select
                value={formData.timezone}
                onChange={(e) =>
                  setFormData({ ...formData, timezone: e.target.value })
                }
                className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>

            {/* Jitter */}
            <div>
              <label className="block text-sm font-semibold text-slate-900 mb-2">
                Jitter (milliseconds)
              </label>
              <input
                type="number"
                min="0"
                max="60000"
                step="100"
                value={formData.jitter_ms}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    jitter_ms: parseInt(e.target.value) || 0,
                  })
                }
                className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <p className="text-xs text-slate-500 mt-1">
                Adds random delay (0-N ms) to execution time
              </p>
            </div>

            {/* Info Box */}
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
              <p className="text-sm text-blue-900">
                <strong>ℹ️ How it works:</strong> Your schedule will be checked every 5
                seconds. When the next run time arrives, a job execution will be
                created and sent to your webhook URL.
              </p>
            </div>

            {/* Buttons */}
            <div className="flex gap-4 pt-4">
              <button
                type="submit"
                disabled={loading || !formData.job_id}
                className="flex-1 px-6 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed font-semibold transition flex items-center justify-center gap-2"
              >
                {loading ? 'Creating...' : (
                  <>
                    Create Schedule
                    <ChevronRight size={20} />
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => router.back()}
                className="flex-1 px-6 py-3 bg-slate-200 text-slate-900 rounded-lg hover:bg-slate-300 font-semibold transition"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}
