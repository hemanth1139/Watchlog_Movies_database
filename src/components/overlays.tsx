import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, X } from 'lucide-react';
import { MOTION, usePrefersReducedMotion } from './motion-primitives';

/* ---------------------------------- Modal ----------------------------------- */

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  wide?: boolean;
  className?: string;
  ariaLabelledBy?: string;
}

export function Modal({ isOpen, onClose, title, children, wide, className = '', ariaLabelledBy }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!isOpen) return;
    const previousBodyOverflow = document.body.style.overflow;
    const previousHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
      if (event.key === 'Tab' && panelRef.current) {
        const focusables = panelRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!first || !last) return;
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousHtmlOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !window.matchMedia('(pointer: fine)').matches) return;
    panelRef.current?.querySelector<HTMLElement>('input, select, textarea, button:not([data-no-autofocus])')?.focus({ preventScroll: true });
  }, [isOpen]);

  if (!isOpen) return null;

  return createPortal(
    <motion.div
      className="wl-overlay"
      onClick={onClose}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: MOTION.duration.fast }}
    >
      <motion.div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabelledBy ? undefined : title}
        aria-labelledby={ariaLabelledBy}
        className={`wl-modal ${wide ? 'wl-modal-wide' : ''} ${className}`.trim()}
        onClick={(event) => event.stopPropagation()}
        initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.18, ease: MOTION.ease }}
      >
        {title && <h2 className="wl-modal-title">{title}</h2>}
        {children}
      </motion.div>
    </motion.div>,
    document.body
  );
}

/* ---------------------------------- Drawer ---------------------------------- */

interface DrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
}

export function Drawer({ isOpen, onClose, title, children }: DrawerProps) {
  const reduced = usePrefersReducedMotion();
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!isOpen) return;
    const previousBodyOverflow = document.body.style.overflow;
    const previousHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousHtmlOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <motion.div
      className="wl-overlay wl-overlay-right"
      onClick={onClose}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: MOTION.duration.base }}
    >
      <motion.aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="wl-drawer"
        onClick={(event) => event.stopPropagation()}
        initial={reduced ? { opacity: 0 } : { x: '100%' }}
        animate={{ opacity: 1, x: 0 }}
        transition={reduced ? { duration: MOTION.duration.fast } : { type: 'spring', ...MOTION.spring }}
      >
        {title && <h2 className="wl-drawer-title">{title}</h2>}
        {children}
      </motion.aside>
    </motion.div>
  );
}

/* ------------------------------ ConfirmDialog ------------------------------- */

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  isOpen,
  title,
  message,
  confirmLabel = 'Confirm',
  danger = true,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal isOpen={isOpen} onClose={onCancel} title={title}>
      <p className="wl-confirm-message">{message}</p>
      <div className="wl-modal-actions">
        <button type="button" className="wl-btn wl-btn-secondary wl-btn-md" onClick={onCancel}>Cancel</button>
        <button
          type="button"
          className={`wl-btn wl-btn-md ${danger ? 'wl-btn-danger' : 'wl-btn-primary'}`}
          onClick={onConfirm}
          autoFocus
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

/* ----------------------------------- Toast ---------------------------------- */

interface ToastAction {
  label: string;
  onClick: () => void;
}

interface Toast {
  id: number;
  message: string;
  action?: ToastAction;
}

interface ToastContextValue {
  toast: (message: string, action?: ToastAction) => void;
}

const ToastContext = createContext<ToastContextValue>({ toast: () => {} });

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);
  const timersRef = useRef(new Map<number, number>());

  useEffect(() => () => {
    timersRef.current.forEach((timer) => window.clearTimeout(timer));
    timersRef.current.clear();
  }, []);

  const toast = useCallback((message: string, action?: ToastAction) => {
    const id = ++nextId.current;
    setToasts((current) => [...current, { id, message, action }]);
    const timer = window.setTimeout(() => {
      timersRef.current.delete(id);
      setToasts((current) => current.filter((item) => item.id !== id));
    }, 4200);
    timersRef.current.set(id, timer);
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="wl-toast-stack" role="status" aria-live="polite">
        <AnimatePresence>
        {toasts.map((item) => (
          <motion.div
            key={item.id}
            className="wl-toast"
            layout
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ type: 'spring', ...MOTION.spring }}
          >
            <CheckCircle2 size={16} className="wl-toast-icon" aria-hidden="true" />
            <span className="wl-toast-text">{item.message}</span>
            {item.action && (
              <button
                type="button"
                className="wl-toast-action"
                onClick={() => {
                  item.action?.onClick();
                  setToasts((current) => current.filter((t) => t.id !== item.id));
                }}
              >
                {item.action.label}
              </button>
            )}
            <button
              type="button"
              className="wl-toast-close"
              aria-label="Dismiss notification"
              onClick={() => setToasts((current) => current.filter((t) => t.id !== item.id))}
            >
              <X size={14} />
            </button>
            <motion.span
              className="wl-toast-progress"
              initial={{ scaleX: 1 }}
              animate={{ scaleX: 0 }}
              transition={{ duration: 3.4, ease: 'linear' }}
              aria-hidden="true"
            />
          </motion.div>
        ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}
