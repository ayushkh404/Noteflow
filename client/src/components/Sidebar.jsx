import {
  LogoIcon,
  DashboardIcon,
  NotesIcon,
  PlusIcon,
  CloseIcon,
  LogOutIcon,
} from './Icons';

export default function Sidebar({
  activeView,
  onNavigate,
  onCreateNote,
  notesCount,
  user,
  onLogout,
  isOpen,
  onClose,
}) {
  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: DashboardIcon },
    { id: 'all-notes', label: 'All Notes', icon: NotesIcon, badge: notesCount },
    { id: 'editor', label: 'Create Note', icon: PlusIcon, isCreate: true },
  ];

  const handleItemClick = (item) => {
    if (item.isCreate) {
      onCreateNote();
    } else {
      onNavigate(item.id);
    }
    onClose();
  };

  const userInitial = (user?.name || user?.email || 'U').trim().charAt(0).toUpperCase();

  return (
    <>
      {/* Mobile backdrop overlay */}
      <div
        className={`sidebar-backdrop ${isOpen ? 'visible' : ''}`}
        onClick={onClose}
        aria-hidden="true"
      />

      <aside className={`sidebar ${isOpen ? 'open' : ''}`} aria-label="Main navigation">
        <div className="sidebar-brand">
          <div className="brand-logo" aria-hidden="true">
            <LogoIcon size={20} />
          </div>
          <div className="brand-text">
            <span className="brand-name">NoteFlow</span>
            <span className="brand-tagline">Personal Workspace</span>
          </div>
          <button
            type="button"
            className="sidebar-close-btn"
            onClick={onClose}
            aria-label="Close navigation menu"
          >
            <CloseIcon size={18} />
          </button>
        </div>

        <nav className="sidebar-nav">
          <span className="nav-section-label">Menu</span>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;

            return (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${isActive ? 'active' : ''}`}
                onClick={() => handleItemClick(item)}
              >
                <span className="nav-icon">
                  <Icon size={18} />
                </span>
                <span className="nav-label">{item.label}</span>
                {typeof item.badge === 'number' && (
                  <span className="nav-badge">{item.badge}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          {user && (
            <div className="user-card">
              <div className="user-avatar" aria-hidden="true">
                {userInitial}
              </div>
              <div className="user-details">
                <span className="user-name">{user.name}</span>
                <span className="user-email">{user.email}</span>
              </div>
              <button
                type="button"
                className="logout-icon-btn"
                onClick={onLogout}
                title="Log out"
                aria-label="Log out"
              >
                <LogOutIcon size={16} />
              </button>
            </div>
          )}

          <div className="footer-card">
            <span className="footer-version">NoteFlow v2.0.0</span>
            <span className="footer-meta">Powered by SQLite &amp; Express</span>
          </div>
        </div>
      </aside>
    </>
  );
}
