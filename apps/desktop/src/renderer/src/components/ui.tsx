/** Composants de base du design system (SPEC § 9.4). */
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';
import { forwardRef } from 'react';
import type { LucideIcon } from 'lucide-react';
import { euros, eurosParts } from '@/lib/format';
import { cn } from '@/lib/cn';

export function Card({ className, children, title, action }: { className?: string; children: ReactNode; title?: ReactNode; action?: ReactNode }) {
  return (
    <section className={cn('rounded-card bg-card p-5', className)}>
      {(title || action) && (
        <header className="mb-3 flex items-center justify-between gap-3">
          {title && <h2 className="text-[13px] font-normal text-muted">{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; icon?: LucideIcon; size?: 'sm' | 'md' }>(
  function Button({ variant = 'secondary', icon: Icon, size = 'md', className, children, ...props }, ref) {
    return (
      <button
        ref={ref}
        className={cn(
          'inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
          size === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-10 px-4 text-sm',
          variant === 'primary' && 'bg-accent text-white hover:brightness-110',
          variant === 'secondary' && 'bg-raised text-fg hover:bg-hover',
          variant === 'ghost' && 'text-fg hover:bg-raised',
          variant === 'danger' && 'bg-danger/15 text-danger hover:bg-danger/25',
          className,
        )}
        {...props}
      >
        {Icon && <Icon size={size === 'sm' ? 15 : 17} strokeWidth={2} />}
        {children}
      </button>
    );
  },
);

/** Action ronde avec libellé dessous (style Revolut). */
export function RoundAction({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="group flex w-20 flex-col items-center gap-2">
      <span className="flex size-12 items-center justify-center rounded-full bg-raised transition-colors group-hover:bg-hover">
        <Icon size={20} strokeWidth={2} />
      </span>
      <span className="text-xs text-muted group-hover:text-fg">{label}</span>
    </button>
  );
}

export function IconButton({ icon: Icon, label, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string }) {
  return (
    <button
      aria-label={label}
      title={label}
      className={cn('inline-flex size-8 items-center justify-center rounded-full text-muted hover:bg-raised hover:text-fg', className)}
      {...props}
    >
      <Icon size={17} />
    </button>
  );
}

export function Pill({ children, tone = 'neutral', className }: { children: ReactNode; tone?: 'neutral' | 'accent' | 'warning' | 'danger' | 'income'; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs whitespace-nowrap',
        tone === 'neutral' && 'bg-raised text-muted',
        tone === 'accent' && 'bg-accent-soft text-accent',
        tone === 'warning' && 'bg-warning/15 text-warning',
        tone === 'danger' && 'bg-danger/15 text-danger',
        tone === 'income' && 'bg-income/15 text-income',
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex rounded-full bg-raised p-1">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'rounded-full px-3 py-1 text-[13px] transition-colors',
            o.value === value ? 'bg-card text-fg shadow-sm' : 'text-muted hover:text-fg',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const fieldClass =
  'h-10 w-full rounded-xl border border-transparent bg-raised px-3 text-sm text-fg outline-none placeholder:text-muted focus:border-accent';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cn(fieldClass, className)} {...props} />;
});

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(fieldClass, 'cursor-pointer', className)} {...props}>
      {children}
    </select>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs text-muted">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

/** Montant coloré : entrées en vert avec « + », sorties en couleur normale. */
export function Amount({ cents, className, muted }: { cents: number; className?: string; muted?: boolean }) {
  return (
    <span className={cn('num whitespace-nowrap', cents > 0 && !muted && 'text-income', muted && 'text-muted', className)}>
      {euros(cents, { sign: true })}
    </span>
  );
}

/** Grand solde : entiers en grand, centimes plus petits. */
export function BigAmount({ cents, className }: { cents: number; className?: string }) {
  const { whole, decimals } = eurosParts(cents);
  return (
    <span className={cn('num font-medium tracking-tight', className)}>
      {whole}
      <span className="text-[0.6em]">{decimals}</span>
    </span>
  );
}

export function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: 'warning' | 'danger' | 'income' | 'accent' }) {
  return (
    <div className="rounded-2xl bg-raised px-4 py-3">
      <div className="text-xs text-muted">{label}</div>
      <div
        className={cn(
          'num mt-1 text-xl font-medium',
          tone === 'warning' && 'text-warning',
          tone === 'danger' && 'text-danger',
          tone === 'income' && 'text-income',
          tone === 'accent' && 'text-accent',
        )}
      >
        {value}
      </div>
    </div>
  );
}

export function EmptyState({ icon: Icon, title, children, action }: { icon: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-raised text-muted">
        <Icon size={24} />
      </span>
      <h3 className="text-base font-medium">{title}</h3>
      {children && <p className="max-w-sm text-sm text-muted">{children}</p>}
      {action}
    </div>
  );
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <h1 className="text-2xl font-medium tracking-tight">{title}</h1>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function ErrorNote({ message }: { message: string }) {
  return <div className="rounded-2xl bg-danger/10 px-4 py-3 text-sm text-danger">{message}</div>;
}
