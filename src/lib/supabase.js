//src/lib/supabase.js
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

// No answer is not "signed out". Most pages ask who the user is before reading
// their list, and took a dead signal for nobody signed in: the list went empty
// and stayed so until the app was reopened.
const askServer = supabase.auth.getUser.bind(supabase.auth);
supabase.auth.getUser = async (jwt) => {
  const answer = await askServer(jwt);
  const { error } = answer;
  // 4xx is an answer (the session is over), except 429, too many requests.
  if (!error || (error.status >= 400 && error.status < 500 && error.status !== 429)) return answer;
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw error;
  return { data: { user: session.user }, error: null };
};
