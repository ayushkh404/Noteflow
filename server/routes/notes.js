
const express = require('express');
const supabase = require('../database/supabase');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth);

function parseNoteId(rawId) {
  if (!/^\d+$/.test(rawId)) return null;

  const id = Number(rawId);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function validateNotePayload(body) {
  if (!body || typeof body !== 'object') {
    return { error: 'Request body must be valid JSON with title and content.' };
  }

  const { title, content } = body;

  if (typeof title !== 'string' || !title.trim()) {
    return { error: 'Title is required and cannot be empty.' };
  }

  if (typeof content !== 'string' || !content.trim()) {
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

const NOTE_FIELDS = 'id, title, content, created_at, updated_at';

/**
 * GET /api/notes
 */
router.get('/', async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('notes')
      .select(NOTE_FIELDS)
      .eq('user_id', req.user.id);

    if (error) throw error;

    const notes = (data || []).sort((a, b) => {
      const timeA = Date.parse(a.updated_at || a.created_at);
      const timeB = Date.parse(b.updated_at || b.created_at);

      return timeB - timeA || Number(b.id) - Number(a.id);
    });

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
 */
router.get('/:id', async (req, res, next) => {
  try {
    const id = parseNoteId(req.params.id);

    if (!id) {
      return res.status(400).json({
        error: 'Invalid note ID. Please provide a positive integer.',
      });
    }

    const { data: note, error } = await supabase
      .from('notes')
      .select(NOTE_FIELDS)
      .eq('id', id)
      .eq('user_id', req.user.id)
      .maybeSingle();

    if (error) throw error;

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
 */
router.post('/', async (req, res, next) => {
  try {
    const validation = validateNotePayload(req.body);

    if (validation.error) {
      return res.status(400).json({ error: validation.error });
    }

    const { title, content } = validation;

    const { data: note, error } = await supabase
      .from('notes')
      .insert({
        user_id: req.user.id,
        title,
        content,
      })
      .select(NOTE_FIELDS)
      .single();

    if (error) throw error;

    res.status(201).json({
      message: 'Note created successfully.',
      note,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * PUT /api/notes/:id
 */
router.put('/:id', async (req, res, next) => {
  try {
    const id = parseNoteId(req.params.id);

    if (!id) {
      return res.status(400).json({
        error: 'Invalid note ID. Please provide a positive integer.',
      });
    }

    const validation = validateNotePayload(req.body);

    if (validation.error) {
      return res.status(400).json({ error: validation.error });
    }

    const { title, content } = validation;

    const { data: note, error } = await supabase
      .from('notes')
      .update({
        title,
        content,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .eq('user_id', req.user.id)
      .select(NOTE_FIELDS)
      .maybeSingle();

    if (error) throw error;

    if (!note) {
      return res.status(404).json({ error: 'Note not found.' });
    }

    res.status(200).json({
      message: 'Note updated successfully.',
      note,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * DELETE /api/notes/:id
 */
router.delete('/:id', async (req, res, next) => {
  try {
    const id = parseNoteId(req.params.id);

    if (!id) {
      return res.status(400).json({
        error: 'Invalid note ID. Please provide a positive integer.',
      });
    }

    const { data: deletedNote, error } = await supabase
      .from('notes')
      .delete()
      .eq('id', id)
      .eq('user_id', req.user.id)
      .select('id')
      .maybeSingle();

    if (error) throw error;

    if (!deletedNote) {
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
