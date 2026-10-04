import { createContext, useContext } from 'react';

export type Tone = 'info' | 'success' | 'error';

export const ToastContext = createContext<(text: string, tone?: Tone) => void>(() => {});

/** Show a toast: `toast('Saved', 'success')`. */
export function useToast() {
  return useContext(ToastContext);
}
