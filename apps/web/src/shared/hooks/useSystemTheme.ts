import { useEffect, useState } from 'react';

/** Follow the OS without adding a new settings entry or persisting business state. */
export function useSystemTheme(): 'light' | 'dark' {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const previous = document.body.getAttribute('theme-mode');
    const update = () => {
      const next = media?.matches ? 'dark' : 'light';
      setTheme(next);
      if (next === 'dark') document.body.setAttribute('theme-mode', 'dark');
      else document.body.removeAttribute('theme-mode');
    };
    update();
    media?.addEventListener('change', update);
    return () => {
      media?.removeEventListener('change', update);
      if (previous === null) document.body.removeAttribute('theme-mode');
      else document.body.setAttribute('theme-mode', previous);
    };
  }, []);
  return theme;
}
