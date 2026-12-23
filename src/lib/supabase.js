//src/lib/supabase.js
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

// No answer is not "signed out". Most pages ask who the user is before reading
// their list, and took a dead signal for nobody signed in: the list went empty
// and stayed so until the app was reopened.
const askServer = supabase.auth.getUser.bind(supabase.auth);
// 4xx is an answer (the session is over), except 429, too many requests.
const noAnswer = (error) => error && !(error.status >= 400 && error.status < 500 && error.status !== 429);
supabase.auth.getUser = async (jwt) => {
  // The session first: an expired one is renewed here, and with no signal that
  // means 25 seconds of attempts, which asking the server would start again.
  const { data: { session }, error } = await supabase.auth.getSession();
  if (noAnswer(error)) throw error;
  const answer = await askServer(jwt);
  return session && noAnswer(answer.error) ? { data: { user: session.user }, error: null } : answer;
};
