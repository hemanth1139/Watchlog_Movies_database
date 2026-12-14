import type { ReactNode } from 'react';
import { Star } from 'lucide-react';
import { motion, type HTMLMotionProps } from 'motion/react';
import { usePrefersReducedMotion } from './motion-primitives';

/* ---------------------------------- Button --------------------------------- */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends HTMLMotionProps<'button'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function Button({ variant = 'secondary', size = 'md', className = '', disabled, ...props }: ButtonProps) {
  const reduced = usePrefersReducedMotion();
  return (
    <motion.button
      type="button"
      className={`wl-btn wl-btn-${variant} wl-btn-${size} ${className}`}
      disabled={disabled}
      whileTap={disabled || reduced ? undefined : { scale: 0.97 }}
      transition={{ duration: 0.12 }}
      {...props}
    />
  );
}

/* ----------------------------------- Chip ---------------------------------- */

interface ChipProps {
  label: string;
  count?: number;
  active?: boolean;
  onClick?: () => void;
}

export function Chip({ label, count, active, onClick }: ChipProps) {
  return (
    <button
      type="button"
      className={`wl-chip ${active ? 'wl-chip-active' : ''}`}
      aria-pressed={active}
      onClick={onClick}
    >
      {label}
      {count !== undefined && <span className="wl-chip-count">{count}</span>}
    </button>
  );
}

/* ----------------------------------- Card ---------------------------------- */

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`wl-card ${className}`}>{children}</div>;
}

/* --------------------------------- StatCard -------------------------------- */

interface StatCardProps {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  hint?: string;
  className?: string;
}

export function StatCard({ icon, label, value, hint, className = '' }: StatCardProps) {
  return (
    <article className={`wl-stat ${className}`}>
      <span className="wl-stat-icon" aria-hidden="true">{icon}</span>
      <div className="wl-stat-body">
        <strong className="wl-stat-value">{value}</strong>
        <span className="wl-stat-label">{label}</span>
        {hint && <span className="wl-stat-hint">{hint}</span>}
      </div>
    </article>
  );
}

/* -------------------------------- RatingStars ------------------------------- */

export function RatingStars({ rating, size = 14 }: { rating: number; size?: number }) {
  if (rating <= 0) return null;
  return (
    <span className="wl-stars" role="img" aria-label={`Rated ${rating} out of 5`}>
      {[1, 2, 3, 4, 5].map((star) => {
        const fill = Math.min(Math.max(rating - (star - 1), 0), 1);
        return (
          <span key={star} className="wl-star-wrap" style={{ width: size, height: size }}>
            <Star size={size} className="wl-star-bg" aria-hidden="true" />
            <span className="wl-star-fill" style={{ width: `${fill * 100}%` }} aria-hidden="true">
              <Star size={size} className="wl-star-fg" aria-hidden="true" />
            </span>
          </span>
        );
      })}
      <span className="wl-stars-value">{rating.toFixed(1)}</span>
    </span>
  );
}

/* --------------------------------- Skeleton --------------------------------- */

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`wl-skeleton ${className}`} aria-hidden="true" />;
}

export function PosterSkeletonGrid({ count = 12, rail = false }: { count?: number; rail?: boolean }) {
  return (
    <div className={rail ? 'wl-poster-rail' : 'wl-poster-grid'} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i}>
          <Skeleton className="wl-skeleton-poster" />
          <Skeleton className="wl-skeleton-line wl-skeleton-line-lg" />
          <Skeleton className="wl-skeleton-line" />
        </div>
      ))}
    </div>
  );
}

/* -------------------------------- EmptyState -------------------------------- */

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({ icon, title, message, actionLabel, onAction }: EmptyStateProps) {
  return (
    <div className="wl-empty">
      <div className="wl-empty-icon" aria-hidden="true">{icon}</div>
      <h3 className="wl-empty-title">{title}</h3>
      {message && <p className="wl-empty-message">{message}</p>}
      {actionLabel && onAction && (
        <Button variant="primary" onClick={onAction}>{actionLabel}</Button>
      )}
    </div>
  );
}

/* ------------------------------- Page heading ------------------------------ */

export function PageHeading({ title, count, subtitle }: { title: string; count?: number; subtitle?: string }) {
  return (
    <div className="wl-page-heading">
      <h1 className="wl-page-title">
        {title}
        {count !== undefined && <span className="wl-page-count">{count}</span>}
      </h1>
      {subtitle && <p className="wl-page-subtitle">{subtitle}</p>}
    </div>
  );
}
