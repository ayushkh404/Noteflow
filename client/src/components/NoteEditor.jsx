import { useEffect, useState } from 'react';
import { ArrowLeftIcon, AlertIcon, CalendarIcon } from './Icons';
import { formatDate } from './NoteCard';

const MAX_TITLE_LENGTH = 150;
const MAX_CONTENT_LENGTH = 10000;

export default function NoteEditor({
  editingNote,
  isSaving,
  apiError,
  onSave,
  onCancel,
}) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [errors, setErrors] = useState({});

  const isEditMode = Boolean(editingNote);

  // Sync form fields whenever switching between create mode and a selected note
  useEffect(() => {
    if (editingNote) {
      setTitle(editingNote.title);
      setContent(editingNote.content);
    } else {
      setTitle('');
      setContent('');
    }
    setErrors({});
  }, [editingNote]);

  const validate = () => {
    const nextErrors = {};
    const trimmedTitle = title.trim();
    const trimmedContent = content.trim();

    if (!trimmedTitle) {
      nextErrors.title = 'Please enter a title for your note.';
    } else if (trimmedTitle.length > MAX_TITLE_LENGTH) {
      nextErrors.title = `Title must be ${MAX_TITLE_LENGTH} characters or fewer.`;
    }

    if (!trimmedContent) {
      nextErrors.content = 'Please write some content before saving.';
    } else if (trimmedContent.length > MAX_CONTENT_LENGTH) {
      nextErrors.content = `Content must be ${MAX_CONTENT_LENGTH.toLocaleString()} characters or fewer.`;
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!validate()) return;

    onSave({
      title: title.trim(),
      content: content.trim(),
    });
  };

  return (
    <section className="editor-section">
      <div className="editor-top-bar">
        <button
          type="button"
          className="btn btn-ghost"
          onClick={onCancel}
          disabled={isSaving}
        >
          <ArrowLeftIcon size={16} />
          Back to Notes
        </button>

        {isEditMode && (
          <div className="editor-meta">
            <span className="meta-pill">
              <CalendarIcon size={13} />
              Created {formatDate(editingNote.created_at)}
            </span>
            {editingNote.updated_at && (
              <span className="meta-pill meta-pill-purple">
                Updated {formatDate(editingNote.updated_at)}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="editor-card">
        <div className="editor-header">
          <span className={`mode-badge ${isEditMode ? 'edit' : 'create'}`}>
            {isEditMode ? 'Edit Mode' : 'New Note'}
          </span>
          <h1 className="editor-title">
            {isEditMode ? 'Update Your Note' : 'Create a New Note'}
          </h1>
          <p className="editor-subtitle">
            {isEditMode
              ? 'Make your changes below and save them directly to SQLite.'
              : 'Write down your thoughts, tasks, or ideas. Everything is saved automatically to the database.'}
          </p>
        </div>

        {apiError && (
          <div className="inline-alert error" role="alert">
            <AlertIcon size={18} />
            <span>{apiError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="editor-form" noValidate>
          <div className="form-group">
            <div className="label-row">
              <label htmlFor="note-title" className="form-label">
                Title <span className="required-star">*</span>
              </label>
              <span className={`char-count ${title.length > MAX_TITLE_LENGTH ? 'limit' : ''}`}>
                {title.length}/{MAX_TITLE_LENGTH}
              </span>
            </div>
            <input
              id="note-title"
              type="text"
              className={`form-input ${errors.title ? 'has-error' : ''}`}
              placeholder="e.g., Sprint Planning Checklist"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (errors.title) {
                  setErrors((prev) => ({ ...prev, title: '' }));
                }
              }}
              disabled={isSaving}
              autoFocus
            />
            {errors.title && (
              <span className="field-error" role="alert">
                {errors.title}
              </span>
            )}
          </div>

          <div className="form-group">
            <div className="label-row">
              <label htmlFor="note-content" className="form-label">
                Content <span className="required-star">*</span>
              </label>
              <span className={`char-count ${content.length > MAX_CONTENT_LENGTH ? 'limit' : ''}`}>
                {content.length.toLocaleString()}/{MAX_CONTENT_LENGTH.toLocaleString()}
              </span>
            </div>
            <textarea
              id="note-content"
              className={`form-textarea ${errors.content ? 'has-error' : ''}`}
              placeholder="Start writing your note here..."
              rows={10}
              value={content}
              onChange={(e) => {
                setContent(e.target.value);
                if (errors.content) {
                  setErrors((prev) => ({ ...prev, content: '' }));
                }
              }}
              disabled={isSaving}
            />
            {errors.content && (
              <span className="field-error" role="alert">
                {errors.content}
              </span>
            )}
          </div>

          <div className="editor-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onCancel}
              disabled={isSaving}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={isSaving}
            >
              {isSaving && <span className="btn-spinner" aria-hidden="true" />}
              {isSaving
                ? isEditMode
                  ? 'Updating...'
                  : 'Saving...'
                : isEditMode
                  ? 'Save Changes'
                  : 'Save Note'}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
