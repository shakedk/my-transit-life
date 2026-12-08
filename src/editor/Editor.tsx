'use client';
// Agent C (editor UI) owns this file. PLACEHOLDER: the real editor has the pickers (network,
// routes, stops), the style and stickers panels, undo/redo, import/export and autosave.

import { PosterView } from '@/poster/PosterView';
import styles from './Editor.module.css';
import { useEditorStore } from './store';

export function Editor() {
  const poster = useEditorStore((state) => state.poster);
  return (
    <div className={styles.shell}>
      <aside className={styles.panel} aria-label="Poster settings">
        <h1>Poster editor</h1>
        <p>Pick a network to start.</p>
      </aside>
      <main className={styles.canvas}>
        <PosterView poster={poster} interactive className={styles.poster} />
      </main>
    </div>
  );
}
