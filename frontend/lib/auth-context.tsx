'use client';

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { User, AuthContextType } from './types';

interface AuthContextTypeExtended extends AuthContextType {
  currentTenantId: string | null;
  setCurrentTenantId: (tenantId: string) => void;
}

const AuthContext = createContext<AuthContextTypeExtended | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setTokenState] = useState<string | null>(null);
  const [currentTenantId, setCurrentTenantId] = useState<string | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  // Load token and user from localStorage on mount
  useEffect(() => {
    const loadStoredAuth = async () => {
      try {
        const savedToken = localStorage.getItem('auth_token');
        const savedTenantId = localStorage.getItem('current_tenant_id');
        
        if (savedToken) {
          setTokenState(savedToken);
          setIsAuthenticated(true);
          
          // Fetch current user info
          const response = await fetch(
            `${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'}/api/auth/me`,
            {
              headers: {
                'Authorization': `Bearer ${savedToken}`,
              },
            }
          );
          
          if (response.ok) {
            const userData = await response.json();
            setUser(userData);
            console.log('✅ User restored:', userData.email);
            
            // Restore tenant ID or fetch default
            if (savedTenantId) {
              setCurrentTenantId(savedTenantId);
              console.log('✅ Tenant restored:', savedTenantId);
            } else {
              // Fetch user's first tenant
              await fetchUserTenant(savedToken);
            }
          } else {
            localStorage.removeItem('auth_token');
            localStorage.removeItem('current_tenant_id');
            setTokenState(null);
            setIsAuthenticated(false);
          }
        }
      } catch (error) {
        console.error('❌ Error loading auth:', error);
        localStorage.removeItem('auth_token');
        localStorage.removeItem('current_tenant_id');
        setTokenState(null);
        setIsAuthenticated(false);
      } finally {
        setIsLoading(false);
      }
    };

    loadStoredAuth();
  }, []);

  // Fetch user's first tenant
  const fetchUserTenant = async (token: string) => {
    try {
      console.log('📋 Fetching user tenants...');
      const response = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'}/api/tenants`,
        {
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        }
      );

      if (response.ok) {
        const tenants = await response.json();
        
        if (tenants.length > 0) {
          const tenantId = tenants[0].id;
          setCurrentTenantId(tenantId);
          localStorage.setItem('current_tenant_id', tenantId);
          console.log('✅ Default tenant set:', tenantId);
        } else {
          // No tenants exist, create default one
          console.log('📝 Creating default tenant...');
          const createResponse = await fetch(
            `${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'}/api/tenants`,
            {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ name: 'Default Tenant' }),
            }
          );

          if (createResponse.ok) {
            const newTenant = await createResponse.json();
            setCurrentTenantId(newTenant.id);
            localStorage.setItem('current_tenant_id', newTenant.id);
            console.log('✅ Default tenant created:', newTenant.id);
          }
        }
      }
    } catch (error) {
      console.error('❌ Error fetching tenant:', error);
    }
  };

  const login = useCallback(async (newToken: string) => {
    try {
      setTokenState(newToken);
      localStorage.setItem('auth_token', newToken);
      setIsAuthenticated(true);

      // Fetch user info
      const response = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'}/api/auth/me`,
        {
          headers: {
            'Authorization': `Bearer ${newToken}`,
          },
        }
      );

      if (response.ok) {
        const userData = await response.json();
        setUser(userData);
        console.log('✅ User logged in:', userData.email);
        
        // Fetch and set user's first tenant
        await fetchUserTenant(newToken);
      }
    } catch (error) {
      console.error('❌ Error during login:', error);
      throw error;
    }
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem('auth_token');
    localStorage.removeItem('current_tenant_id');
    setTokenState(null);
    setUser(null);
    setCurrentTenantId(null);
    setIsAuthenticated(false);
    console.log('✅ User logged out');
  }, []);

  const value: AuthContextTypeExtended = {
    user,
    token,
    isAuthenticated,
    isLoading,
    currentTenantId,
    login,
    logout,
    setUser,
    setCurrentTenantId,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}
