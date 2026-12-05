import { useId, type ReactNode } from 'react';

/** A word with a plain-language explanation on hover or keyboard focus. */
export function Term({ tip, children }: { tip: string; children: ReactNode }) {
  const id = useId();
  return (
    <span className="term" tabIndex={0} aria-describedby={id}>
      {children}
      <span role="tooltip" id={id} className="tip">{tip}</span>
    </span>
  );
}

/** Pick the Simple or Technical wording. */
export const pick = (view: 'simple' | 'technical', simple: string, technical: string) => (view === 'simple' ? simple : technical);
