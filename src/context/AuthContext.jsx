// src/context/AuthContext.jsx
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { configureRevenueCat, logOutRevenueCat } from '../lib/iap';
import { registerPush, unregisterPush } from '../lib/push';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(undefined);
  const [user, setUser] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  // A read still on its way when the account changes must not touch the profile
  // of the next one: finding nothing with the new session, it cleared it.
  const signedInId = useRef(null);
  const applySession = (next) => {
    signedInId.current = next?.user?.id ?? null;
    setSession(next);
    setUser(next?.user ?? null);
  };

  const fetchUserProfile = async (userId, authUser = null) => {
    if (!userId) {
      setUserProfile(null);
      return null;
    }

    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (signedInId.current !== userId) return null;

    if (!error && data) {
      setUserProfile(data);
      return data;
    }

    // A failed read is not a missing profile. Keep the one we have: clearing it
    // dropped the user to the free plan until the next successful read. Not one
    // from before onboarding, though: it sent whoever had just finished back to
    // the first step.
    if (error) {
      setUserProfile((prev) => (prev?.user_id === userId && prev.onboarding_complete ? prev : null));
      return null;
    }

    if (authUser?.email) {
      const { data: recovered } = await supabase
        .from('users')
        .insert({
          user_id: userId,
          email: authUser.email,
          full_name: authUser.user_metadata?.full_name || '',
          plan: 'free',
        })
        .select()
        .maybeSingle();

      if (recovered) {
        setUserProfile(recovered);
        return recovered;
      }
    }

    setUserProfile(null);
    return null;
  };

  const refreshUserProfile = async () => {
    if (user?.id) return await fetchUserProfile(user.id);
    return null;
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      applySession(session);
      if (session?.user) {
        fetchUserProfile(session.user.id, session.user).finally(() => setLoading(false));
        configureRevenueCat(session.user.id).catch((err) => console.error('[iap] identify:', err)); // no-op on the web build
        registerPush(session.user.id); // no-op on the web build
      } else {
        setLoading(false);
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      applySession(session);
      if (session?.user) {
        (async () => { await fetchUserProfile(session.user.id, session.user); })();
        configureRevenueCat(session.user.id).catch((err) => console.error('[iap] identify:', err));
        registerPush(session.user.id);
      } else {
        setUserProfile(null);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const signIn = async (email, password) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    return { data, error };
  };

  const signUp = async (email, password, fullName = '') => {
    // Sign up with metadata - the trigger will create the profile automatically
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
        },
      },
    });

    // Wait a moment for the trigger to create the profile
    if (!error && data?.user) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      await fetchUserProfile(data.user.id);
    }

    return { data, error };
  };

  const signOut = async () => {
    // Drop the local auth state *before* the network round trip. Waiting for
    // supabase.auth.signOut() left a window where the tokens were already gone
    // but React still held a session, so RequireAuth kept rendering the authed
    // pages and their queries fired unauthenticated — which surfaced as the
    // error boundary instead of the login screen.
    applySession(null);
    setUserProfile(null);
    await logOutRevenueCat(); // no-op on the web build
    await unregisterPush();   // before signOut — the row delete needs the session
    await supabase.auth.signOut();
  };

  const isPro = userProfile?.plan === 'pro';

  return (
    <AuthContext.Provider value={{ session, user, userProfile, loading, isPro, signIn, signUp, signOut, refreshUserProfile }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}