const express = require('express');
const db = require('../database/db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// Protect every notes endpoint so users can only access their own notes
router.use(requireAuth);

/**
 * Helper: parse and validate a note ID from route params.
 */
function parseNoteId(rawId) {
  if (!/^\d+$/.test(rawId)) {
    return null;
  }
  const id = Number(rawId);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/**
 * Helper: validate and normalize title and content from request body.
 */
function validateNotePayload(body) {
  if (!body || typeof body !== 'object') {
    return { error: 'Request body must be valid JSON with title and content.' };
  }

  const { title, content } = body;

  if (typeof title !== 'string' || title.trim().length === 0) {
    return { error: 'Title is required and cannot be empty.' };
  }

  if (typeof content !== 'string' || content.trim().length === 0) {
    return { error: 'Content is required and cannot be empty.' };
  }

  const trimmedTitle = title.trim();
  const trimmedContent = content.trim();

  if (trimmedTitle.length > 150) {
    return { error: 'Title must be 150 characters or fewer.' };
  }

  if (trimmedContent.length > 10000) {
    return { error: 'Content must be 10,000 characters or fewer.' };
  }

  return { title: trimmedTitle, content: trimmedContent };
}

/**
 * GET /api/notes
 * Retrieve all notes belonging to the authenticated user.
 */
router.get('/', (req, res, next) => {
  try {
    const notes = db
      .prepare(
        `SELECT id, title, content, created_at, updated_at
         FROM notes
         WHERE user_id = ?
         ORDER BY COALESCE(updated_at, created_at) DESC, id DESC`
      )
      .all(req.user.id);

    res.status(200).json({
      notes,
      count: notes.length,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/notes/:id
 * Retrieve a single note belonging to the authenticated user.
 */
router.get('/:id', (req, res, next) => {
  try {
    const id = parseNoteId(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid note ID. Please provide a positive integer.' });
    }

    const note = db
      .prepare(
        `SELECT id, title, content, created_at, updated_at
         FROM notes
         WHERE id = ? AND user_id = ?`
      )
      .get(id, req.user.id);

    if (!note) {
      return res.status(404).json({ error: 'Note not found.' });
    }

    res.status(200).json({ note });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/notes
 * Create a new note owned by the authenticated user.
 */
router.post('/', (req, res, next) => {
  try {
    const validation = validateNotePayload(req.body);
    if (validation.error) {
      return res.status(400).json({ error: validation.error });
    }

    const { title, content } = validation;

    const result = db
      .prepare(
        `INSERT INTO notes (user_id, title, content)
         VALUES (?, ?, ?)`
      )
      .run(req.user.id, title, content);

    const newNote = db
      .prepare(
        `SELECT id, title, content, created_at, updated_at
         FROM notes
         WHERE id = ? AND user_id = ?`
      )
      .get(result.lastInsertRowid, req.user.id);

    res.status(201).json({
      message: 'Note created successfully.',
      note: newNote,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * PUT /api/notes/:id
 * Update an existing note owned by the authenticated user.
 */
router.put('/:id', (req, res, next) => {
  try {
    const id = parseNoteId(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid note ID. Please provide a positive integer.' });
    }

    const validation = validateNotePayload(req.body);
    if (validation.error) {
      return res.status(400).json({ error: validation.error });
    }

    const { title, content } = validation;

    const result = db
      .prepare(
        `UPDATE notes
         SET title = ?, content = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND user_id = ?`
      )
      .run(title, content, id, req.user.id);

    if (result.changes === 0) {
      return res.status(404).json({ error: 'Note not found.' });
    }

    const updatedNote = db
      .prepare(
        `SELECT id, title, content, created_at, updated_at
         FROM notes
         WHERE id = ? AND user_id = ?`
      )
      .get(id, req.user.id);

    res.status(200).json({
      message: 'Note updated successfully.',
      note: updatedNote,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * DELETE /api/notes/:id
 * Delete a note owned by the authenticated user.
 */
router.delete('/:id', (req, res, next) => {
  try {
    const id = parseNoteId(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid note ID. Please provide a positive integer.' });
    }

    const result = db
      .prepare('DELETE FROM notes WHERE id = ? AND user_id = ?')
      .run(id, req.user.id);

    if (result.changes === 0) {
      return res.status(404).json({ error: 'Note not found.' });
    }

    res.status(200).json({
      message: 'Note deleted successfully.',
      deletedId: id,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
