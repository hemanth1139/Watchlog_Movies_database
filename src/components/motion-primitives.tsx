import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type HTMLMotionProps,
  type Variants,
} from 'motion/react';
import { useEffect, type ReactNode } from 'react';

/* ------------------------------ Motion tokens ------------------------------ */

export const MOTION = {
  duration: { fast: 0.15, base: 0.25, slow: 0.5 },
  ease: [0.22, 1, 0.36, 1] as const,
  spring: { stiffness: 260, damping: 28 },
} as const;

export const fadeUpVariants: Variants = {
  hidden: { opacity: 0, y: 16 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: MOTION.duration.base, ease: MOTION.ease },
  },
};

export function usePrefersReducedMotion(): boolean {
  return Boolean(useReducedMotion());
}

/* ---------------------------- PageTransition ------------------------------ */

interface PageTransitionProps extends HTMLMotionProps<'div'> {
  children: ReactNode;
}

/** Fade + 8px slide-up page transition. Key it by route and wrap in <AnimatePresence mode="wait">. */
export function PageTransition({ children, ...props }: PageTransitionProps) {
  const reduced = usePrefersReducedMotion();
  return (
    <motion.div
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
      transition={{ duration: MOTION.duration.base, ease: MOTION.ease }}
      {...props}
    >
      {children}
    </motion.div>
  );
}

/* --------------------------------- FadeUp ----------------------------------- */

interface FadeUpProps extends HTMLMotionProps<'div'> {
  children: ReactNode;
  delay?: number;
  className?: string;
}

/** Scroll-reveal wrapper: fades up once when it enters the viewport. */
export function FadeUp({ children, delay = 0, className, ...props }: FadeUpProps) {
  const reduced = usePrefersReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: MOTION.duration.base, delay, ease: MOTION.ease }}
      {...props}
    >
      {children}
    </motion.div>
  );
}

/* ------------------------------- StaggerGrid -------------------------------- */

interface StaggerItemProps extends HTMLMotionProps<'div'> {
  children: ReactNode;
  index: number;
  /** Max number of items that play the entrance animation. */
  maxAnimated?: number;
  stagger?: number;
}

/** Grid/list item with a capped staggered fade-up entrance and layout animation. */
export function StaggerItem({ children, index, maxAnimated = 20, stagger = 0.03, ...props }: StaggerItemProps) {
  const reduced = usePrefersReducedMotion();
  const animated = index < maxAnimated;
  return (
    <motion.div
      layout={!reduced}
      initial={reduced || !animated ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.94, transition: { duration: MOTION.duration.fast } }}
      transition={{
        duration: MOTION.duration.base,
        delay: animated ? Math.min(index * stagger, 0.6) : 0,
        ease: MOTION.ease,
        layout: { duration: MOTION.duration.base, ease: MOTION.ease },
      }}
      {...props}
    >
      {children}
    </motion.div>
  );
}

/* ------------------------------- AnimatedNumber ----------------------------- */

interface AnimatedNumberProps {
  value: number;
  decimals?: number;
  className?: string;
}

/** Count-up number that springs to its target. Falls back to static text with reduced motion. */
export function AnimatedNumber({ value, decimals = 0, className }: AnimatedNumberProps) {
  const reduced = usePrefersReducedMotion();
  const motionValue = useMotionValue(0);
  const spring = useSpring(motionValue, { stiffness: 90, damping: 22 });
  const text = useTransform(spring, (v) => v.toFixed(decimals));

  useEffect(() => {
    motionValue.set(value);
  }, [value, motionValue]);

  if (reduced) {
    return <span className={className}>{value.toFixed(decimals)}</span>;
  }
  return <motion.span className={className}>{text}</motion.span>;
}

/* ------------------------------ DrawnCheck --------------------------------- */

/** Self-drawing SVG checkmark, used for "watched" confirmations. */
export function DrawnCheck({ size = 12 }: { size?: number }) {
  const reduced = usePrefersReducedMotion();
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <motion.path
        d="M4 12.5l5 5L20 6.5"
        stroke="currentColor"
        strokeWidth={3}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={reduced ? false : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.4, ease: MOTION.ease }}
      />
    </svg>
  );
}

export { AnimatePresence };
