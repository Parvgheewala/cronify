'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { getGoogleOAuthUrl } from '@/lib/oauth';
import { LogIn, Chrome } from 'lucide-react';

export default function LoginPage() {
  const router = useRouter();
  const { isAuthenticated, isLoading } = useAuth();

  // Redirect if already logged in
  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      router.push('/');
    }
  }, [isAuthenticated, isLoading, router]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 to-slate-800 flex items-center justify-center">
        <div className="text-white">Loading...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 to-slate-800 flex items-center justify-center px-4">
      <div className="w-full max-w-md">
        {/* Logo / Header */}
        <div className="text-center mb-8">
          <h1 className="text-4xl font-bold text-white mb-2">Cronify</h1>
          <p className="text-slate-300">
            Distributed Task Scheduling Platform
          </p>
        </div>

        {/* Login Card */}
        <div className="bg-white rounded-lg shadow-xl p-8">
          <h2 className="text-2xl font-bold text-slate-900 mb-6 text-center">
            Welcome Back
          </h2>

          <p className="text-slate-600 text-center mb-8">
            Sign in with Google to manage your cron schedules
          </p>

          {/* Google OAuth Button */}
          <a
            href={getGoogleOAuthUrl()}
            className="w-full bg-white border-2 border-slate-300 text-slate-900 py-3 px-4 rounded-lg font-semibold hover:bg-slate-50 transition flex items-center justify-center gap-3 mb-6"
          >
            <Chrome size={20} />
            Sign in with Google
          </a>

          {/* Divider */}
          <div className="relative mb-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-300"></div>
            </div>
            <div className="relative flex justify-center text-sm">
              <span className="px-2 bg-white text-slate-500">or</span>
            </div>
          </div>

          {/* Demo Info */}
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-6">
            <p className="text-sm text-blue-900">
              <strong>Demo:</strong> Use any Google account to sign in. Your data
              is automatically synced to the Cronify backend.
            </p>
          </div>

          {/* Footer */}
          <div className="text-center text-xs text-slate-500">
            <p>By signing in, you agree to our Terms of Service</p>
          </div>
        </div>

        {/* Status */}
        <div className="text-center mt-6 text-slate-400">
          <p className="flex items-center justify-center gap-2">
            <LogIn size={16} />
            Phase 5: JWT OAuth Authentication
          </p>
        </div>
      </div>
    </div>
  );
}
