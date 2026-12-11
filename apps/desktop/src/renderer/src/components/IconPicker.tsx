/** Choix de l'icône et de la couleur d'une catégorie ou d'un compte. */
import { Check } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import { ICON_GROUPS, TINTS, tint } from '@/lib/icons';
import { Avatar } from './transactions';

const TINT_LABELS: Record<(typeof TINTS)[number], string> = {
  blue: 'Bleu', green: 'Vert', orange: 'Orange', pink: 'Rose', violet: 'Violet', teal: 'Turquoise', yellow: 'Jaune', red: 'Rouge', gray: 'Gris',
};

export function IconPicker({
  name,
  icon,
  color,
  onChange,
  size = 32,
}: {
  name: string;
  icon: string | null;
  color: string | null;
  onChange: (change: { icon?: string; color?: string }) => void;
  size?: number;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Fermeture au clic à l'extérieur ou avec Échap.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Changer l’icône et la couleur"
        className="rounded-full ring-accent ring-offset-2 ring-offset-card hover:ring-2"
      >
        <Avatar name={name} icon={icon} color={color} size={size} />
      </button>
      {open && (
        <div className="animate-fade absolute top-full left-0 z-40 mt-2 w-[360px] rounded-2xl border border-line bg-raised p-3 shadow-2xl">
          <div className="mb-3 flex gap-1.5">
            {TINTS.map((t) => (
              <button
                key={t}
                type="button"
                title={TINT_LABELS[t]}
                aria-label={TINT_LABELS[t]}
                onClick={() => onChange({ color: t })}
                className="flex size-7 items-center justify-center rounded-full"
                style={{ background: tint(t).background, color: tint(t).color }}
              >
                {color === t && <Check size={14} strokeWidth={3} />}
              </button>
            ))}
          </div>
          <div className="max-h-[320px] overflow-y-auto pr-1">
            {ICON_GROUPS.map((group) => (
              <div key={group.label} className="mb-2">
                <div className="mb-1 text-[11px] text-muted">{group.label}</div>
                <div className="grid grid-cols-8 gap-1">
                  {group.icons.map(([key, Icon]) => (
                    <button
                      key={key}
                      type="button"
                      title={key}
                      onClick={() => {
                        onChange({ icon: key });
                        setOpen(false);
                      }}
                      className={cn(
                        'flex size-9 items-center justify-center rounded-xl text-muted hover:bg-hover hover:text-fg',
                        icon === key && 'bg-accent-soft text-accent',
                      )}
                    >
                      <Icon size={18} />
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
