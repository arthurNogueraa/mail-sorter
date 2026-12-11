import { useCallback, useEffect, useState } from "react";

/** Notification brève en bas de l'écran, avec une action facultative (« Annuler »…). Disparaît après 6 s. */
export type ToastMessage = { text: string; action?: { label: string; run: () => void } };

export function useToast() {
  const [toast, setToast] = useState<ToastMessage | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);
  const show = useCallback((t: ToastMessage) => setToast(t), []);
  const view = toast && (
    <div className="toast" role="status">
      <span>{toast.text}</span>
      {toast.action && (
        <button
          type="button"
          className="link"
          onClick={() => {
            setToast(null);
            toast.action?.run();
          }}
        >
          {toast.action.label}
        </button>
      )}
    </div>
  );
  return { show, view };
}
