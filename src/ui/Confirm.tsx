import { useEffect, useRef } from 'preact/hooks';

export function ConfirmDialog(p: { message: string; confirmLabel: string; resolve: (ok: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} class="modal" onCancel={(e) => { e.preventDefault(); p.resolve(false); }}>
      <p>{p.message}</p>
      <div class="buttons">
        <button onClick={() => p.resolve(false)}>Cancel</button>
        <button class="primary" onClick={() => p.resolve(true)} autofocus>{p.confirmLabel}</button>
      </div>
    </dialog>
  );
}
