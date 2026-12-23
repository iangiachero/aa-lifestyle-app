//src/main.tsx
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MutationCache, QueryClient, QueryClientProvider, type Query } from '@tanstack/react-query';
import App from './App.tsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { ModalProvider } from './context/ModalContext.jsx';
import './index.css';

// A list that could not be loaded is asked for again at the first occasion:
// otherwise it stayed empty, or old, until the app was closed.
const ifFailed = (query: Query) => query.state.status === 'error';

const queryClient = new QueryClient({
  // A failed save is always told. Where the page has no message of its own the
  // habit, the item or the tick just stayed as it was, and passed for saved.
  mutationCache: new MutationCache({
    onError: (_error, _variables, _result, mutation) => {
      if (!mutation.options.onError) alert('Could not save the change. Please check your connection and try again.');
    },
  }),
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: ifFailed,
      refetchOnMount: ifFailed,
      refetchOnReconnect: ifFailed,
      retry: 1,
      retryDelay: 1000,
      staleTime: 5 * 60 * 1000,
      gcTime: 10 * 60 * 1000,
      networkMode: 'online',
    },
    mutations: {
      retry: 0,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ModalProvider>
          <App />
        </ModalProvider>
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>
);
