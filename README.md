# NoteFlow — Personal Notes Manager

**Repository:** `dintern_notes_manager`

NoteFlow is a full-stack **Personal Notes Manager** built for the **Full Stack Development Internship at DInterns**. It lets users create, view, search, edit, and delete personal notes with permanent storage in a **SQLite** database, powered by a **Node.js + Express** REST API and a modern dark glassmorphism **React + Vite** frontend.

---

## Features

- **Create Notes** — Add notes with a title and content. Creation dates are generated automatically by SQLite (`DEFAULT CURRENT_TIMESTAMP`).
- **View Notes** — Load all saved notes from SQLite when the app opens, showing title, content preview, creation date, and an `Edited` badge for modified notes.
- **Edit Notes** — Click any note card or its edit button to open it in Edit Mode, update it in SQLite, and see a success toast notification.
- **Delete Notes** — Delete notes permanently from SQLite after confirming inside a custom glass confirmation modal.
- **Search Notes** — Quickly filter your notes by title or content from the **All Notes** view.
- **Validation & Error Handling** — Client-side and server-side validation for empty/invalid inputs, clear inline error messages, loading indicators, empty states, and graceful server disconnection handling with a Retry button.
- **Responsive Dark Glassmorphism UI** — Works smoothly on desktop, tablet, and mobile screens with a collapsible sidebar drawer.
- **Real Persistence** — Every note is saved in a local SQLite database file (`server/database/notes.db`) and persists across page refreshes and server restarts.

---

## Technology Stack

| Layer | Technology |
| --- | --- |
| Frontend | React.js (Vite) |
| Styling | Pure CSS (Dark Glassmorphism) |
| Backend | Node.js & Express.js |
| Database | SQLite (via Node.js built-in `node:sqlite`) |
| API Communication | Fetch API |
| Language | JavaScript |

---

## Project Folder Structure

```text
dintern_notes_manager/
├── client/
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js
│   └── src/
│       ├── components/
│       │   ├── ConfirmModal.jsx   # Delete confirmation modal
│       │   ├── Icons.jsx          # Clean inline SVG icons
│       │   ├── NoteCard.jsx       # Note card with preview, date & actions
│       │   ├── NoteEditor.jsx     # Create & Edit note form with validation
│       │   └── Sidebar.jsx        # Responsive navigation sidebar
│       ├── App.jsx                # Main state, Fetch API calls, views & toasts
│       ├── index.css              # Dark glassmorphism styles & responsive layout
│       └── main.jsx               # React entry point
├── server/
│   ├── database/
│   │   └── db.js                  # SQLite connection & automatic table creation
│   ├── routes/
│   │   └── notes.js               # REST API routes for CRUD operations
│   ├── package.json
│   └── server.js                  # Express app, CORS, JSON parsing & error handler
├── .gitignore
└── README.md
```

---

## Prerequisites

- **Node.js v22.5 or newer** (uses the built-in `node:sqlite` module — no C++ build tools needed)
- **npm** (included with Node.js)

Verify your versions:

```bash
node -v
npm -v
```

---

## Installation Instructions

1. **Clone the repository**

   ```bash
   git clone https://github.com/<your-username>/dintern_notes_manager.git
   cd dintern_notes_manager
   ```

2. **Install backend dependencies**

   ```bash
   cd server
   npm install
   ```

3. **Install frontend dependencies**

   ```bash
   cd ../client
   npm install
   ```

---

## Running the Application

Open **two separate terminal windows**:

### 1. Start the Backend Server

```bash
cd server
npm start
```

The server starts at **http://localhost:5000** and automatically creates `server/database/notes.db` and the `notes` table.

### 2. Start the Frontend Development Server

```bash
cd client
npm run dev
```

Open **http://localhost:5173** in your browser.

> **Tip:** For automatic backend restarts during development, you can run `npm run dev` inside `server/` (uses `node --watch server.js`).

---

## REST API Documentation

Base URL: `http://localhost:5000/api/notes`

| Method | Endpoint | Description | Success Status |
| --- | --- | --- | --- |
| `GET` | `/api/notes` | Retrieve all notes (newest/recently updated first) | `200 OK` |
| `GET` | `/api/notes/:id` | Retrieve a single note by ID | `200 OK` |
| `POST` | `/api/notes` | Create a new note | `201 Created` |
| `PUT` | `/api/notes/:id` | Update an existing note | `200 OK` |
| `DELETE` | `/api/notes/:id` | Delete a note | `200 OK` |

### Example Request Body (`POST` / `PUT`)

```json
{
  "title": "Internship Checklist",
  "content": "Finish testing all five REST API endpoints and push to GitHub."
}
```

### Example Responses

**`GET /api/notes`** (`200 OK`)

```json
{
  "notes": [
    {
      "id": 1,
      "title": "Internship Checklist",
      "content": "Finish testing all five REST API endpoints and push to GitHub.",
      "created_at": "2026-12-24 12:30:00",
      "updated_at": null
    }
  ],
  "count": 1
}
```

**`POST /api/notes`** (`201 Created`)

```json
{
  "message": "Note created successfully.",
  "note": {
    "id": 1,
    "title": "Internship Checklist",
    "content": "Finish testing all five REST API endpoints and push to GitHub.",
    "created_at": "2026-12-24 12:30:00",
    "updated_at": null
  }
}
```

**Error Response** (`400 Bad Request` / `404 Not Found` / `500 Internal Server Error`)

```json
{
  "error": "Title is required and cannot be empty."
}
```

### Validation Rules

- `id` must be a positive integer (`400 Bad Request` if invalid, `404 Not Found` if missing).
- `title` is required, cannot be empty/whitespace-only, and must be **150 characters or fewer**.
- `content` is required, cannot be empty/whitespace-only, and must be **10,000 characters or fewer**.
- Malformed JSON requests return `400 Bad Request`.

---

## Database Information

- **Engine:** SQLite (stored at `server/database/notes.db`)
- **Initialization:** Automatically created when `server/server.js` starts (via `server/database/db.js`).
- **Journal Mode:** WAL (`PRAGMA journal_mode = WAL;`) for reliable concurrent reads/writes.
- **Security:** All SQL queries use parameterized placeholders (`?`) to prevent SQL injection.

### `notes` Table Schema

```sql
CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME
);
```

---

## Screenshots

Replace the placeholders below with actual screenshots of your running application before submitting:

### Dashboard View
![Dashboard Screenshot](./screenshots/dashboard.png)

### Create / Edit Note View
![Note Editor Screenshot](./screenshots/editor.png)

### All Notes & Search View
![All Notes Screenshot](./screenshots/all-notes.png)

### Delete Confirmation Modal
![Delete Modal Screenshot](./screenshots/delete-modal.png)

### Mobile Responsive View
![Mobile View Screenshot](./screenshots/mobile.png)

---

## License

Built for educational and internship evaluation purposes at DInterns.
