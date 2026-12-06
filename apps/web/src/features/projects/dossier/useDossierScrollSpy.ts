import { useEffect, useState } from 'react';

export function useDossierScrollSpy(ids: string[], observationKey?: string): string | undefined {
  const [activeId, setActiveId] = useState<string>();
  const idsKey = ids.join('|');

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const elements = idsKey.split('|').filter(Boolean).map((id) => document.getElementById(id)).filter((element): element is HTMLElement => Boolean(element));
    if (elements.length === 0) return undefined;

    const visible = new Map<string, number>();
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) visible.set(entry.target.id, entry.intersectionRatio);
        else visible.delete(entry.target.id);
      });
      const next = [...visible.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      setActiveId(next);
    }, { rootMargin: '-30% 0px -60% 0px' });

    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [idsKey, observationKey]);

  return activeId;
}
