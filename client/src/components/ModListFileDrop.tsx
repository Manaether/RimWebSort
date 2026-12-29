import { useEffect, useState } from 'react';
import { FileUp } from 'lucide-react';

interface Props {
  disabled?: boolean;
  onFiles: (files: FileList) => void;
}

/** Mount on the workspace or inside Mod Lists, never over another dialog. */
export function ModListFileDrop({ disabled, onFiles }: Props) {
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const reset = () => setDragging(false);
    const over = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
      setDragging(!disabled);
    };
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget) reset();
    };
    const drop = (event: DragEvent) => {
      reset();
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      if (!disabled) onFiles(event.dataTransfer.files);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    window.addEventListener('dragend', reset);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
      window.removeEventListener('dragend', reset);
      window.removeEventListener('blur', reset);
    };
  }, [disabled, onFiles]);

  if (!dragging || disabled) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-[80] grid place-items-center bg-black/60 p-5">
      <div className="flex items-center gap-3 rounded-xl border-2 border-dashed border-[var(--accent)] bg-[var(--bg-surface)] px-8 py-6 shadow-xl">
        <FileUp className="h-7 w-7 text-[var(--accent)]" />
        <div>
          <div className="text-sm font-semibold">Drop an XML mod list here</div>
          <div className="text-xs text-[var(--text-secondary)]">Review the list before importing.</div>
        </div>
      </div>
    </div>
  );
}
