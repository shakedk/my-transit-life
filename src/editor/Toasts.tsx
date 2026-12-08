'use client';
// Toast messages: a polite live region for news, an assertive one for errors.

import { useUiStore } from './ui-store';
import { IconButton, cx } from './ui/controls';
import { Icon } from './ui/Icon';
import styles from './Editor.module.css';

export function Toasts() {
  const toasts = useUiStore((s) => s.toasts);
  const dismiss = useUiStore((s) => s.dismiss);
  const polite = toasts.filter((t) => t.tone !== 'error');
  const errors = toasts.filter((t) => t.tone === 'error');
  const render = (list: typeof toasts) =>
    list.map((t) => (
      <div key={t.id} className={cx(styles.toast, styles[`toast-${t.tone}`])}>
        <Icon
          name={t.tone === 'error' ? 'alert' : t.tone === 'success' ? 'check' : 'info'}
          size={16}
        />
        <span className={styles.toastText}>{t.message}</span>
        <IconButton size="sm" icon="close" label="Dismiss" onClick={() => dismiss(t.id)} />
      </div>
    ));
  return (
    <div className={styles.toasts}>
      <output aria-live="polite" className={styles.toastStack}>
        {render(polite)}
      </output>
      <div role="alert" aria-live="assertive" className={styles.toastStack}>
        {render(errors)}
      </div>
    </div>
  );
}
