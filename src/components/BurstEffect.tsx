import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { usePrefersReducedMotion } from './motion-primitives';

const PARTICLES = [
  { angle: 0, dist: 54, color: '#F25C3D', size: 8 },
  { angle: 36, dist: 68, color: '#F2B441', size: 6 },
  { angle: 72, dist: 52, color: '#F6EEE3', size: 7 },
  { angle: 108, dist: 64, color: '#F25C3D', size: 8 },
  { angle: 144, dist: 50, color: '#F2B441', size: 6 },
  { angle: 180, dist: 66, color: '#F6EEE3', size: 7 },
  { angle: 216, dist: 54, color: '#F25C3D', size: 8 },
  { angle: 252, dist: 62, color: '#F2B441', size: 6 },
  { angle: 288, dist: 56, color: '#F6EEE3', size: 7 },
  { angle: 324, dist: 68, color: '#F25C3D', size: 7 },
];

export default function BurstEffect({ trigger }: { trigger: number }) {
  const reduced = usePrefersReducedMotion();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (trigger <= 0 || reduced) return;
    setVisible(true);
    const t = window.setTimeout(() => setVisible(false), 750);
    return () => window.clearTimeout(t);
  }, [trigger, reduced]);

  if (reduced) return null;

  return (
    <AnimatePresence>
      {visible && (
        <div
          key={trigger}
          aria-hidden="true"
          style={{
            position: 'fixed',
            inset: 0,
            pointerEvents: 'none',
            zIndex: 120,
            display: 'grid',
            placeItems: 'center',
          }}
        >
          {PARTICLES.map((p, i) => {
            const rad = (p.angle * Math.PI) / 180;
            const x = Math.cos(rad) * p.dist;
            const y = Math.sin(rad) * p.dist;
            return (
              <motion.span
                key={i}
                initial={{ opacity: 1, scale: 0.4, x: 0, y: 0 }}
                animate={{ opacity: 0, scale: 1.2, x, y }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  position: 'absolute',
                  width: p.size,
                  height: p.size,
                  borderRadius: '999px',
                  background: p.color,
                  boxShadow: `0 0 12px ${p.color}`,
                }}
              />
            );
          })}
        </div>
      )}
    </AnimatePresence>
  );
}
