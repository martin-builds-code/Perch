import { useEffect, useId, useRef, useState } from 'react';

const views = [
  ['/', 'Aircraft display'],
  ['/stats', 'Statistics'],
  ['/dashboard', 'Dashboard'],
] as const;

export function DisplayNavigation({ current = '/', floating = false }: {
  current?: '/' | '/stats' | '/dashboard';
  floating?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const keyboard = useRef(false);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const element = root.current;
    let timer: ReturnType<typeof setTimeout>;
    const close = (restore: boolean) => {
      setOpen(false);
      if (restore) trigger.current?.focus();
    };
    const restart = () => {
      clearTimeout(timer);
      if (!keyboard.current) {
        timer = setTimeout(() => close(!!element?.contains(document.activeElement)), 8000);
      }
    };
    const outside = (event: Event) => {
      if (!element?.contains(event.target as Node)) close(false);
    };
    const keys = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close(true);
      } else if (element?.contains(document.activeElement)) {
        keyboard.current = true;
        clearTimeout(timer);
      }
    };
    if (keyboard.current) panel.current?.querySelector('a')?.focus();
    restart();
    element?.addEventListener('pointermove', restart);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', keys);
    return () => {
      clearTimeout(timer);
      element?.removeEventListener('pointermove', restart);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', keys);
    };
  }, [open]);

  return (
    <div ref={root} className={'brand display-navigation' + (floating ? ' navigation-floating' : '')}>
      <button ref={trigger} type="button" className="brand-trigger"
        aria-label="Aero Pane navigation" aria-expanded={open} aria-controls={id}
        onClick={event => { keyboard.current = event.detail === 0; setOpen(!open); }}>
        <span className="brand-symbol" aria-hidden="true">A<span>·</span>P</span>
        <span>Aero Pane</span>
      </button>
      <nav ref={panel} id={id} className="display-menu" aria-label="Aero Pane views" hidden={!open}>
        {views.map(([href, label]) => (
          <a key={href} href={href} aria-current={current === href ? 'page' : undefined}
            onClick={() => setOpen(false)}>{label}</a>
        ))}
      </nav>
    </div>
  );
}
