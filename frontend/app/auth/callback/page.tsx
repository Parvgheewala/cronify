'use client';

import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { extractOAuthCode, extractOAuthError } from '@/lib/oauth';
import { authAPI } from '@/lib/api-client';

export default function OAuthCallbackPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login, isLoading: authLoading } = useAuth();

  const [error, setError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(true);

  useEffect(() => {
    const handleCallback = async () => {
      try {
        setIsProcessing(true);

        // Check for OAuth errors
        const oauthError = extractOAuthError(searchParams);
        if (oauthError) {
          setError(`OAuth error: ${oauthError}`);
          return;
        }

        // Extract authorization code
        const code = extractOAuthCode(searchParams);
        if (!code) {
          setError('No authorization code received');
          return;
        }

        console.log('🔐 Exchanging OAuth code for JWT token...');

        // Exchange code for JWT token
        const tokenResponse = await authAPI.oauthCallback(code, 'google');

        if (!tokenResponse.access_token) {
          throw new Error('No access token in response');
        }

        // Store token and fetch user
        await login(tokenResponse.access_token);

        console.log('✅ OAuth login successful, redirecting to dashboard...');

        // Redirect to dashboard
        setTimeout(() => {
          router.push('/');
        }, 500);
      } catch (err: any) {
        console.error('❌ OAuth callback error:', err);
        setError(err.message || 'Authentication failed');

        // Redirect to login after showing error
        setTimeout(() => {
          router.push('/login');
        }, 3000);
      } finally {
        setIsProcessing(false);
      }
    };

    handleCallback();
  }, [searchParams, login, router]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 to-slate-800 flex items-center justify-center px-4">
      <div className="text-center">
        {isProcessing ? (
          <>
            <div className="inline-flex items-center justify-center">
              <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-500"></div>
            </div>
            <h1 className="text-2xl font-bold text-white mt-6">
              Authenticating...
            </h1>
            <p className="text-slate-300 mt-2">
              Exchanging OAuth code for JWT token
            </p>
          </>
        ) : error ? (
          <>
            <div className="text-red-500 text-5xl mb-4">⚠️</div>
            <h1 className="text-2xl font-bold text-white mb-4">
              Authentication Failed
            </h1>
            <p className="text-slate-300 mb-6">{error}</p>
            <p className="text-slate-400 text-sm">
              Redirecting to login page in a few seconds...
            </p>
          </>
        ) : (
          <>
            <div className="text-green-500 text-5xl mb-4">✅</div>
            <h1 className="text-2xl font-bold text-white mb-4">
              Login Successful!
            </h1>
            <p className="text-slate-300">Redirecting to dashboard...</p>
          </>
        )}
      </div>
    </div>
  );
}
