// frontend/app/executions/page.tsx

'use client';

import { useEffect, useState } from 'react';
import { CheckCircle, AlertCircle, Clock, ZapOff } from 'lucide-react';
import Sidebar from '@/components/Sidebar';
import { executionAPI } from '@/lib/api';

const TENANT_ID = process.env.NEXT_PUBLIC_TENANT_ID || 'tenant-123';

type StatusConfig = {
  [key: string]: {
    icon: React.ComponentType<any>;
    color: string;
    bg: string;
  };
};

const statusConfig: StatusConfig = {
  success: { icon: CheckCircle, color: 'text-green-600', bg: 'bg-green-50' },
  failed: { icon: AlertCircle, color: 'text-red-600', bg: 'bg-red-50' },
  deadletter: { icon: AlertCircle, color: 'text-red-800', bg: 'bg-red-100' },
  running: { icon: Clock, color: 'text-blue-600', bg: 'bg-blue-50' },
  queued: { icon: Clock, color: 'text-yellow-600', bg: 'bg-yellow-50' },
};


export default function ExecutionsPage() {
  const [executions, setExecutions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');

  useEffect(() => {
    const fetchExecutions = async () => {
      try {
        const { data } = await executionAPI.list(
          TENANT_ID,
          filter === 'all' ? {} : { status: filter }
        );
        setExecutions(data);
      } catch (err) {
        console.error('Failed to fetch executions:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchExecutions();
  }, [filter]);

  if (loading) {
    return (
      <div className="flex">
        <Sidebar />
        <main className="flex-1 ml-64 p-8">
          <div className="animate-pulse">Loading executions...</div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex">
      <Sidebar />
      <main className="flex-1 ml-64 p-8 bg-slate-50">
        <div className="max-w-6xl mx-auto">
          <h1 className="text-4xl font-bold text-slate-900 mb-8">Execution History</h1>

          <div className="flex gap-2 mb-6">
            {['all', 'success', 'failed', 'running', 'queued'].map((status) => (
              <button
                key={status}
                onClick={() => setFilter(status)}
                className={`px-4 py-2 rounded-lg font-medium transition ${
                  filter === status
                    ? 'bg-blue-600 text-white'
                    : 'bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {status.charAt(0).toUpperCase() + status.slice(1)}
              </button>
            ))}
          </div>

          {executions.length === 0 ? (
            <div className="bg-white rounded-lg shadow p-8 text-center">
              <p className="text-slate-500">No executions found</p>
            </div>
          ) : (
            <div className="space-y-3">
              {executions.map((execution) => {
                const config = statusConfig[execution.status as string] || statusConfig.queued;

                const Icon = config.icon;
                return (
                  <div
                    key={execution.id}
                    className={`${config.bg} border border-slate-200 rounded-lg p-4 flex items-center justify-between`}
                  >
                    <div className="flex items-center gap-4">
                      <Icon className={`${config.color}`} size={24} />
                      <div>
                        <p className="font-mono text-sm text-slate-600">{execution.id}</p>
                        <p className="text-sm text-slate-500">
                          {new Date(execution.created_at).toLocaleString()}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <span
                        className={`inline-block px-3 py-1 rounded-full text-sm font-medium ${
                          execution.status === 'success'
                            ? 'bg-green-200 text-green-800'
                            : 'bg-red-200 text-red-800'
                        }`}
                      >
                        {execution.status}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
