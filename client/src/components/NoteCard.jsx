import { CalendarIcon, EditIcon, TrashIcon } from './Icons';

/**
 * Safely parse SQLite UTC timestamps ("YYYY-MM-DD HH:MM:SS") into a readable local date.
 */
export function formatDate(dateString) {
  if (!dateString) return 'Just now';

  const normalized = dateString.includes('T')
    ? dateString
    : `${dateString.replace(' ', 'T')}Z`;

  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return dateString;

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export default function NoteCard({ note, onEdit, onDelete }) {
  const isEdited = Boolean(note.updated_at);

  return (
    <article
      className="note-card"
      onClick={() => onEdit(note)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onEdit(note);
        }
      }}
      aria-label={`Open note: ${note.title}`}
    >
      <div className="note-card-header">
        <h3 className="note-card-title">{note.title}</h3>
        {isEdited && <span className="note-edited-badge">Edited</span>}
      </div>

      <p className="note-card-content">{note.content}</p>

      <div className="note-card-footer">
        <span className="note-date">
          <CalendarIcon size={13} />
          {formatDate(note.created_at)}
        </span>

        <div className="note-card-actions" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="icon-btn edit-btn"
            onClick={() => onEdit(note)}
            title="Edit note"
            aria-label={`Edit ${note.title}`}
          >
            <EditIcon size={15} />
          </button>
          <button
            type="button"
            className="icon-btn delete-btn"
            onClick={() => onDelete(note)}
            title="Delete note"
            aria-label={`Delete ${note.title}`}
          >
            <TrashIcon size={15} />
          </button>
        </div>
      </div>
    </article>
  );
}
