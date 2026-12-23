import { useEffect, useState } from 'react';
import { format } from 'date-fns';

// Today's date (yyyy-MM-dd), kept current. On a phone the app stays in memory
// for days, so a date worked out once keeps showing yesterday the next morning.
export function useToday() {
  const [today, setToday] = useState(() => format(new Date(), 'yyyy-MM-dd'));

  useEffect(() => {
    const refresh = () => setToday(format(new Date(), 'yyyy-MM-dd'));
    document.addEventListener('visibilitychange', refresh);
    const timer = setInterval(refresh, 60 * 1000);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      clearInterval(timer);
    };
  }, []);

  return today;
}
