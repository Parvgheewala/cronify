// lib/oauth.ts

export function getGoogleOAuthUrl() {
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  const redirectUri = `${window.location.origin}/auth/callback`;
  const scope = 'openid profile email';

  const params = new URLSearchParams({
    client_id: clientId!,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope,
    access_type: 'offline',
    prompt: 'consent',
  });

  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export function extractOAuthCode(searchParams: URLSearchParams) {
  return searchParams.get('code');
}

export function extractOAuthError(searchParams: URLSearchParams) {
  return searchParams.get('error');
}
