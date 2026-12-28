import { useContext, useEffect, useRef, useState } from 'react';
import { GoogleButtonContext } from './useAuth';

export function GoogleButton() {
  const render = useContext(GoogleButtonContext)!;
  const element = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    render(element.current!).then(
      () => setFailed(false),
      () => setFailed(true),
    );
  }, [render, attempt]);

  useEffect(() => {
    const retry = () => setAttempt((n) => n + 1);
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, []);

  return (
    <div className="flex flex-col items-center gap-2">
      <div ref={element} className="min-h-11" />
      {failed && <p className="text-muted">Google sign-in needs a connection.</p>}
    </div>
  );
}
