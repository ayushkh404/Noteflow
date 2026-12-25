import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AuthScreen from './components/AuthScreen';
import Sidebar from './components/Sidebar';
import NoteCard from './components/NoteCard';
import NoteEditor from './components/NoteEditor';
import ConfirmModal from './components/ConfirmModal';
import {
  AlertIcon,
  CheckCircleIcon,
  ClockIcon,
  CloseIcon,
  DatabaseIcon,
  MenuIcon,
  NotesIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
} from './components/Icons';

// Base URL for the Express REST API backend
const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const AUTH_BASE_URL = `${API_BASE_URL}/auth`;
const NOTES_ENDPOINT = `${API_BASE_URL}/notes`;

/**
 * Helper: convert a network or HTTP error into a clear, user-friendly message.
 */
async function readErrorMessage(response, fallbackMessage) {
  try {
    const data = await response.json();
    return data.error || fallbackMessage;
  } catch {
    return fallbackMessage;
  }
}

export default function App() {
  // Authentication state
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authBanner, setAuthBanner] = useState('');

  // Notes & view state
  const [notes, setNotes] = useState([]);
  const [activeView, setActiveView] = useState('dashboard'); // 'dashboard' | 'all-notes' | 'editor'
  const [previousView, setPreviousView] = useState('dashboard');
  const [editingNote, setEditingNote] = useState(null);
  const [noteToDelete, setNoteToDelete] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Loading, connection, and error states
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [fetchError, setFetchError] = useState('');
  const [editorError, setEditorError] = useState('');
  const [connectionStatus, setConnectionStatus] = useState('loading'); // 'loading' | 'connected' | 'disconnected'

  // Mobile sidebar state
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  // Toast notification state
  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);

  const showToast = useCallback((message, type = 'success') => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToast({ message, type, id: Date.now() });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
    }, 3600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  /**
   * Handle expired or unauthorized session cleanly.
   */
  const handleSessionExpired = useCallback(() => {
    setUser(null);
    setNotes([]);
    setEditingNote(null);
    setNoteToDelete(null);
    setActiveView('dashboard');
    setAuthBanner('Your session has expired. Please log in again.');
  }, []);

  /**
   * Check whether the user already has a valid authenticated session cookie.
   */
  useEffect(() => {
    let cancelled = false;

    async function checkCurrentUser() {
      try {
        const response = await fetch(`${AUTH_BASE_URL}/me`, {
          credentials: 'include',
        });

        if (response.ok) {
          const data = await response.json();
          if (!cancelled) {
            setUser(data.user);
            setConnectionStatus('connected');
          }
        } else if (!cancelled) {
          setUser(null);
        }
      } catch {
        if (!cancelled) {
          setConnectionStatus('disconnected');
        }
      } finally {
        if (!cancelled) {
          setAuthChecking(false);
        }
      }
    }

    checkCurrentUser();
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * Fetch all saved notes for the authenticated user from Express + SQLite.
   */
  const fetchNotes = useCallback(async () => {
    setIsLoading(true);
    setFetchError('');

    try {
      const response = await fetch(NOTES_ENDPOINT, {
        credentials: 'include',
      });

      if (response.status === 401) {
        handleSessionExpired();
        return;
      }

      if (!response.ok) {
        const message = await readErrorMessage(response, 'Failed to load notes from the server.');
        setFetchError(message);
        setConnectionStatus('disconnected');
        return;
      }

      const data = await response.json();
      setNotes(Array.isArray(data.notes) ? data.notes : []);
      setConnectionStatus('connected');
    } catch {
      setFetchError(
        'Cannot connect to the backend server. Please make sure the Express server is running on port 5000.'
      );
      setConnectionStatus('disconnected');
    } finally {
      setIsLoading(false);
    }
  }, [handleSessionExpired]);

  // Load user's notes automatically once logged in
  useEffect(() => {
    if (user) {
      fetchNotes();
    }
  }, [user, fetchNotes]);

  /**
   * Called after successful login or verified email OTP signup.
   */
  const handleAuthenticated = (authenticatedUser, message) => {
    setAuthBanner('');
    setUser(authenticatedUser);
    setActiveView('dashboard');
    setPreviousView('dashboard');
    setEditingNote(null);
    setSearchQuery('');
    setConnectionStatus('connected');
    if (message) {
      showToast(message, 'success');
    }
  };

  /**
   * Log out cleanly, destroying the session in SQLite and clearing the cookie.
   */
  const handleLogout = async () => {
    try {
      await fetch(`${AUTH_BASE_URL}/logout`, {
        method: 'POST',
        credentials: 'include',
      });
    } catch {
      // Clear local UI state even if network is temporarily unreachable
    }
    setUser(null);
    setNotes([]);
    setEditingNote(null);
    setNoteToDelete(null);
    setActiveView('dashboard');
    setIsSidebarOpen(false);
    setAuthBanner('You have been logged out safely.');
  };

  /**
   * Navigation handlers
   */
  const handleNavigate = (view) => {
    setActiveView(view);
    setEditorError('');
    if (view !== 'editor') {
      setPreviousView(view);
      setEditingNote(null);
    }
  };

  const handleOpenCreate = () => {
    if (activeView !== 'editor') {
      setPreviousView(activeView);
    }
    setEditingNote(null);
    setEditorError('');
    setActiveView('editor');
  };

  const handleOpenEdit = (note) => {
    if (activeView !== 'editor') {
      setPreviousView(activeView);
    }
    setEditingNote(note);
    setEditorError('');
    setActiveView('editor');
  };

  const handleCancelEditor = () => {
    setEditingNote(null);
    setEditorError('');
    setActiveView(previousView);
  };

  /**
   * Create a new note (POST) or update an existing note (PUT).
   */
  const handleSaveNote = async (payload) => {
    setIsSaving(true);
    setEditorError('');

    const isEditMode = Boolean(editingNote);
    const url = isEditMode ? `${NOTES_ENDPOINT}/${editingNote.id}` : NOTES_ENDPOINT;
    const method = isEditMode ? 'PUT' : 'POST';

    try {
      const response = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });

      if (response.status === 401) {
        handleSessionExpired();
        return;
      }

      if (!response.ok) {
        const message = await readErrorMessage(
          response,
          isEditMode ? 'Failed to update note.' : 'Failed to create note.'
        );
        setEditorError(message);
        showToast(message, 'error');
        return;
      }

      const data = await response.json();
      const savedNote = data.note;

      setNotes((prevNotes) => {
        if (isEditMode) {
          const remaining = prevNotes.filter((item) => item.id !== savedNote.id);
          return [savedNote, ...remaining];
        }
        return [savedNote, ...prevNotes];
      });

      setConnectionStatus('connected');
      setFetchError('');
      setEditingNote(null);
      setActiveView(previousView);
      showToast(
        isEditMode ? 'Note updated successfully.' : 'Note created successfully.',
        'success'
      );
    } catch {
      const message =
        'Unable to reach the server. Please verify the Express backend is running and try again.';
      setEditorError(message);
      setConnectionStatus('disconnected');
      showToast(message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  /**
   * Delete the confirmed note from SQLite via DELETE /api/notes/:id.
   */
  const handleConfirmDelete = async () => {
    if (!noteToDelete) return;

    setIsDeleting(true);
    try {
      const response = await fetch(`${NOTES_ENDPOINT}/${noteToDelete.id}`, {
        method: 'DELETE',
        credentials: 'include',
      });

      if (response.status === 401) {
        handleSessionExpired();
        return;
      }

      if (!response.ok) {
        const message = await readErrorMessage(response, 'Failed to delete note.');
        showToast(message, 'error');
        return;
      }

      setNotes((prevNotes) => prevNotes.filter((item) => item.id !== noteToDelete.id));
      setConnectionStatus('connected');
      showToast('Note deleted successfully.', 'success');
      setNoteToDelete(null);
    } catch {
      const message = 'Unable to connect to the server to delete this note.';
      setConnectionStatus('disconnected');
      showToast(message, 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  const filteredNotes = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return notes;

    return notes.filter(
      (note) =>
        note.title.toLowerCase().includes(query) ||
        note.content.toLowerCase().includes(query)
    );
  }, [notes, searchQuery]);

  const editedCount = useMemo(
    () => notes.filter((n) => Boolean(n.updated_at)).length,
    [notes]
  );

  // Brief splash loader while verifying session cookie on page load
  if (authChecking) {
    return (
      <div className="auth-page">
        <div className="bg-glow bg-glow-blue" aria-hidden="true" />
        <div className="bg-glow bg-glow-purple" aria-hidden="true" />
        <div className="state-card loading-state auth-loader">
          <div className="spinner-lg" aria-hidden="true" />
          <p className="state-title">Loading NoteFlow...</p>
          <p className="state-subtitle">Checking your session.</p>
        </div>
      </div>
    );
  }

  // Show Login / Signup / OTP Verification / Forgot Password when not logged in
  if (!user) {
    return (
      <AuthScreen
        authBaseUrl={AUTH_BASE_URL}
        onAuthenticated={handleAuthenticated}
        initialBanner={authBanner}
      />
    );
  }

  const firstName = user.name ? user.name.trim().split(' ')[0] : '';

  const renderNotesContent = (items, isSearchFiltered = false) => {
    if (isLoading) {
      return (
        <div className="state-card loading-state" aria-live="polite">
          <div className="spinner-lg" aria-hidden="true" />
          <p className="state-title">Loading your notes...</p>
          <p className="state-subtitle">Fetching records from SQLite database.</p>
        </div>
      );
    }

    if (fetchError && notes.length === 0) {
      return (
        <div className="state-card error-state" role="alert">
          <div className="state-icon danger">
            <AlertIcon size={28} />
          </div>
          <h3 className="state-title">Connection Error</h3>
          <p className="state-subtitle">{fetchError}</p>
          <button type="button" className="btn btn-primary" onClick={fetchNotes}>
            <RefreshIcon size={15} />
            Retry Connection
          </button>
        </div>
      );
    }

    if (items.length === 0 && isSearchFiltered) {
      return (
        <div className="state-card empty-state">
          <div className="state-icon">
            <SearchIcon size={26} />
          </div>
          <h3 className="state-title">No matching notes</h3>
          <p className="state-subtitle">
            We couldn&apos;t find any notes matching &ldquo;{searchQuery}&rdquo;.
          </p>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setSearchQuery('')}
          >
            Clear Search
          </button>
        </div>
      );
    }

    if (items.length === 0) {
      return (
        <div className="state-card empty-state">
          <div className="state-icon">
            <NotesIcon size={28} />
          </div>
          <h3 className="state-title">No notes yet</h3>
          <p className="state-subtitle">
            Your workspace is clean and ready. Create your first note to store it permanently in SQLite.
          </p>
          <button type="button" className="btn btn-primary" onClick={handleOpenCreate}>
            <PlusIcon size={17} />
            Create Your First Note
          </button>
        </div>
      );
    }

    return (
      <div className="notes-grid">
        {items.map((note) => (
          <NoteCard
            key={note.id}
            note={note}
            onEdit={handleOpenEdit}
            onDelete={setNoteToDelete}
          />
        ))}
      </div>
    );
  };

  return (
    <div className="app-shell">
      <div className="bg-glow bg-glow-blue" aria-hidden="true" />
      <div className="bg-glow bg-glow-purple" aria-hidden="true" />

      <Sidebar
        activeView={activeView}
        onNavigate={handleNavigate}
        onCreateNote={handleOpenCreate}
        notesCount={notes.length}
        user={user}
        onLogout={handleLogout}
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
      />

      <main className="main-area">
        <header className="mobile-header">
          <button
            type="button"
            className="mobile-menu-btn"
            onClick={() => setIsSidebarOpen(true)}
            aria-label="Open navigation menu"
          >
            <MenuIcon size={20} />
          </button>
          <span className="mobile-brand-name">NoteFlow</span>
          <button
            type="button"
            className="mobile-add-btn"
            onClick={handleOpenCreate}
            aria-label="Create new note"
          >
            <PlusIcon size={18} />
          </button>
        </header>

        <div className="content-container">
          {fetchError && notes.length > 0 && activeView !== 'editor' && (
            <div className="connection-banner" role="alert">
              <div className="connection-banner-text">
                <AlertIcon size={17} />
                <span>{fetchError}</span>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={fetchNotes}
              >
                <RefreshIcon size={14} />
                Retry
              </button>
            </div>
          )}

          {activeView === 'dashboard' && (
            <>
              <section className="hero-header">
                <div>
                  <h1 className="page-title">
                    Welcome to NoteFlow{firstName ? `, ${firstName}` : ''}
                  </h1>
                  <p className="page-subtitle">
                    Capture ideas, organize your thoughts, and keep every note safely stored in SQLite.
                  </p>
                </div>

                <button
                  type="button"
                  className="btn btn-primary hero-cta"
                  onClick={handleOpenCreate}
                >
                  <PlusIcon size={18} />
                  Create New Note
                </button>
              </section>

              <section className="stats-grid" aria-label="Workspace statistics">
                <div className="stat-card">
                  <div className="stat-icon blue">
                    <NotesIcon size={20} />
                  </div>
                  <div className="stat-body">
                    <span className="stat-label">Total Notes</span>
                    <span className="stat-value">{isLoading ? '—' : notes.length}</span>
                  </div>
                </div>

                <div className="stat-card">
                  <div className="stat-icon purple">
                    <ClockIcon size={20} />
                  </div>
                  <div className="stat-body">
                    <span className="stat-label">Edited Notes</span>
                    <span className="stat-value">{isLoading ? '—' : editedCount}</span>
                  </div>
                </div>

                <div className="stat-card">
                  <div
                    className={`stat-icon ${
                      connectionStatus === 'connected'
                        ? 'emerald'
                        : connectionStatus === 'disconnected'
                          ? 'rose'
                          : 'blue'
                    }`}
                  >
                    <DatabaseIcon size={20} />
                  </div>
                  <div className="stat-body">
                    <span className="stat-label">Database Status</span>
                    <span className="stat-status">
                      <span className={`status-dot ${connectionStatus}`} />
                      {connectionStatus === 'connected'
                        ? 'SQLite Connected'
                        : connectionStatus === 'disconnected'
                          ? 'Disconnected'
                          : 'Connecting...'}
                    </span>
                  </div>
                </div>
              </section>

              <section className="notes-section">
                <div className="section-header">
                  <div>
                    <h2 className="section-title">Your Notes</h2>
                    <p className="section-caption">
                      Click any note card to view or edit its full content.
                    </p>
                  </div>

                  {notes.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={fetchNotes}
                      disabled={isLoading}
                      title="Refresh notes from database"
                    >
                      <RefreshIcon size={14} />
                      Refresh
                    </button>
                  )}
                </div>

                {renderNotesContent(notes, false)}
              </section>
            </>
          )}

          {activeView === 'all-notes' && (
            <>
              <section className="hero-header">
                <div>
                  <h1 className="page-title">All Notes</h1>
                  <p className="page-subtitle">
                    Browse, search, edit, or delete all {notes.length}{' '}
                    {notes.length === 1 ? 'note' : 'notes'} saved in your database.
                  </p>
                </div>

                <button
                  type="button"
                  className="btn btn-primary hero-cta"
                  onClick={handleOpenCreate}
                >
                  <PlusIcon size={18} />
                  Create New Note
                </button>
              </section>

              <div className="toolbar">
                <div className="search-box">
                  <SearchIcon size={16} />
                  <input
                    type="text"
                    className="search-input"
                    placeholder="Search notes by title or content..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    aria-label="Search notes"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      className="search-clear"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                    >
                      <CloseIcon size={15} />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={fetchNotes}
                  disabled={isLoading}
                >
                  <RefreshIcon size={15} />
                  Refresh
                </button>
              </div>

              <section className="notes-section">
                {renderNotesContent(filteredNotes, Boolean(searchQuery.trim()))}
              </section>
            </>
          )}

          {activeView === 'editor' && (
            <NoteEditor
              editingNote={editingNote}
              isSaving={isSaving}
              apiError={editorError}
              onSave={handleSaveNote}
              onCancel={handleCancelEditor}
            />
          )}
        </div>
      </main>

      <ConfirmModal
        note={noteToDelete}
        isDeleting={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => !isDeleting && setNoteToDelete(null)}
      />

      {toast && (
        <div
          key={toast.id}
          className={`toast ${toast.type}`}
          role={toast.type === 'error' ? 'alert' : 'status'}
          aria-live="polite"
        >
          <span className="toast-icon">
            {toast.type === 'error' ? (
              <AlertIcon size={18} />
            ) : (
              <CheckCircleIcon size={18} />
            )}
          </span>
          <span className="toast-message">{toast.message}</span>
          <button
            type="button"
            className="toast-close"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
          >
            <CloseIcon size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
