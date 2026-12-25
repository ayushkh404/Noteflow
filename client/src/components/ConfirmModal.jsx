import { useEffect } from 'react';
import { AlertIcon, CloseIcon } from './Icons';

export default function ConfirmModal({
  note,
  isDeleting,
  onConfirm,
  onCancel,
}) {
  // Allow closing the confirmation dialog with the Escape key
  useEffect(() => {
    if (!note) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !isDeleting) {
        onCancel();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [note, isDeleting, onCancel]);

  if (!note) return null;

  return (
    <div
      className="modal-overlay"
      onClick={() => !isDeleting && onCancel()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-modal-title"
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="modal-close"
          onClick={onCancel}
          disabled={isDeleting}
          aria-label="Close modal"
        >
          <CloseIcon size={18} />
        </button>

        <div className="modal-icon-wrap danger">
          <AlertIcon size={24} />
        </div>

        <h2 id="delete-modal-title" className="modal-title">
          Delete Note?
        </h2>
        <p className="modal-text">
          Are you sure you want to permanently delete{' '}
          <strong className="modal-highlight">&ldquo;{note.title}&rdquo;</strong>?
          This action cannot be undone.
        </p>

        <div className="modal-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onCancel}
            disabled={isDeleting}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={onConfirm}
            disabled={isDeleting}
          >
            {isDeleting && <span className="btn-spinner" aria-hidden="true" />}
            {isDeleting ? 'Deleting...' : 'Delete Note'}
          </button>
        </div>
      </div>
    </div>
  );
}
