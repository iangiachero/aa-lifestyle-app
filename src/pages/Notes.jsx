import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { useModal } from '../context/ModalContext';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, Plus, ArrowLeft, Trash2, Pin, Pencil as Edit3, ChevronRight, Shield, ChevronLeft } from 'lucide-react';
import { motion } from 'framer-motion';
import { NotesSkeleton } from '../components/ui/PageSkeleton';

export default function Notes() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { openModal, closeModal } = useModal();
  const queryClient = useQueryClient();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNote, setSelectedNote] = useState(null);
  const [editingNote, setEditingNote] = useState(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // Typed but not stored yet, by note id. Emptied only when a save succeeds.
  const unsaved = useRef({});
  const saveFailed = useRef(false);
  const createdNoteId = useRef(null);

  useEffect(() => {
    if (showDeleteConfirm) {
      openModal();
      return () => closeModal();
    }
  }, [showDeleteConfirm, openModal, closeModal]);

  const { data: notes = [], isLoading: notesLoading } = useQuery({
    queryKey: ['notes', user?.id],
    queryFn: async () => {
      if (!user?.id) return [];
      const { data, error } = await supabase
        .from('notes')
        .select('*')
        .eq('user_id', user.id)
        .order('updated_at', { ascending: false });
      // Thrown, the list already on screen stays: an empty one looked like every
      // note was gone.
      if (error) throw error;
      return data || [];
    },
    enabled: !!user?.id,
  });

  const invalidateNotes = () => queryClient.invalidateQueries({ queryKey: ['notes', user?.id] });
  const changeList = (change) => queryClient.setQueryData(['notes', user?.id], (old) => old && change(old));

  const handleCreateNote = async () => {
    if (!user?.id) return;
    const { data, error } = await supabase
      .from('notes')
      // Empty title so the "Subject Title" placeholder shows instead of literal
      // text the user has to delete first. The list falls back to 'Untitled Note'.
      .insert({ user_id: user.id, title: '', content: '', pinned: false })
      .select()
      .single();
    if (error) {
      alert('Could not create the note. Please check your connection and try again.');
      return;
    }
    createdNoteId.current = data.id;
    invalidateNotes();
    setSelectedNote(data);
    setEditingNote({ title: data.title, content: data.content || '' });
  };

  const handleSelectNote = (note) => {
    setSelectedNote(note);
    setEditingNote({ title: note.title, content: note.content || '', ...unsaved.current[note.id] });
  };

  const saveNotes = async () => {
    clearTimeout(window.noteSaveTimeout);
    const errors = await Promise.all(Object.entries(unsaved.current).map(async ([id, fields]) => {
      const { error } = await supabase
        .from('notes')
        .update({ ...fields, updated_at: new Date().toISOString() })
        .eq('id', id)
        .eq('user_id', user.id);
      // Unless more was typed while this was on its way.
      if (!error && unsaved.current[id] === fields) delete unsaved.current[id];
      return error;
    }));
    if (!errors.some(Boolean)) {
      saveFailed.current = false;
      // Typed in the meantime: its own save, already on the way, reads the list.
      if (!Object.keys(unsaved.current).length) invalidateNotes();
      return;
    }
    // Reading the list again now would replace what was typed with the old text.
    clearTimeout(window.noteSaveTimeout);
    window.noteSaveTimeout = setTimeout(saveNotes, 10000);
    // Said once, not at every try while the connection is down.
    if (!saveFailed.current) alert('Your note is not saved yet. Please check your connection and keep the app open: it will try again by itself.');
    saveFailed.current = true;
  };

  const handleAutoSave = (field, value) => {
    if (!selectedNote) return;
    const { id } = selectedNote;
    setEditingNote({ ...editingNote, [field]: value });
    // Only the fields typed in here: with the whole note, correcting the title put
    // an old copy of the text back over one written on another device.
    unsaved.current[id] = { ...unsaved.current[id], [field]: value };
    // The list reads the cache: without this, leaving right after typing and
    // opening the note again brought back the old text.
    changeList((list) => list.map((n) => (n.id === id ? { ...n, [field]: value } : n)));
    clearTimeout(window.noteSaveTimeout);
    window.noteSaveTimeout = setTimeout(saveNotes, 500);
  };

  const togglePin = async () => {
    if (!selectedNote) return;
    const newPinned = !selectedNote.pinned;
    setSelectedNote({ ...selectedNote, pinned: newPinned });
    const { error } = await supabase
      .from('notes')
      .update({ pinned: newPinned })
      .eq('id', selectedNote.id)
      .eq('user_id', user.id);
    if (error) {
      setSelectedNote((now) => now && { ...now, pinned: !newPinned });
      alert('Could not change the pin. Please check your connection and try again.');
      return;
    }
    changeList((list) => list.map((n) => (n.id === selectedNote.id ? { ...n, pinned: newPinned } : n)));
    if (!Object.keys(unsaved.current).length) invalidateNotes();
  };

  const handleDeleteNote = async () => {
    if (!selectedNote) return;
    const { error } = await supabase
      .from('notes')
      .delete()
      .eq('id', selectedNote.id)
      .eq('user_id', user.id);
    if (error) {
      alert('Could not delete the note. Please check your connection and try again.');
      return;
    }
    delete unsaved.current[selectedNote.id];
    changeList((list) => list.filter((n) => n.id !== selectedNote.id));
    invalidateNotes();
    setSelectedNote(null);
    setEditingNote(null);
    setShowDeleteConfirm(false);
  };

  // A note opened with + and left empty is discarded rather than piling up in
  // the list as "Untitled Note". Only that one: another note that looks empty
  // here may have been written on another device since the list was read.
  const handleCloseNote = async () => {
    const { id } = selectedNote;
    const discard = id === createdNoteId.current && !editingNote.title?.trim() && !editingNote.content?.trim();
    setSelectedNote(null);
    setEditingNote(null);
    if (discard) {
      delete unsaved.current[id];
      // Off the list at once: tapped again while being deleted, it opened a note
      // that no longer existed and lost everything written in it.
      await queryClient.cancelQueries({ queryKey: ['notes', user?.id] });
      changeList((list) => list.filter((n) => n.id !== id));
      await supabase.from('notes').delete().eq('id', id).eq('user_id', user.id);
    }
    if (discard || Object.keys(unsaved.current).length) saveNotes();
  };

  const filteredNotes = notes
    .filter(note =>
      note.title?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      note.content?.toLowerCase().includes(searchQuery.toLowerCase())
    )
    .sort((a, b) => {
      if (a.pinned && !b.pinned) return -1;
      if (!a.pinned && b.pinned) return 1;
      return new Date(b.updated_at) - new Date(a.updated_at);
    });

  if (selectedNote && editingNote) {
    return (
      <div className="bg-[color:var(--app-bg)]">
        <div className="px-6 pt-6 pb-4 border-b-2 border-[rgba(201,169,98,0.25)]">
          <div className="flex items-center justify-between mb-4">
            <button
              onClick={handleCloseNote}
              className="w-10 h-10 rounded-full bg-[color:var(--app-bg)] border border-[rgba(201,169,98,0.3)] flex items-center justify-center hover:bg-[rgba(201,169,98,0.1)] transition-colors"
            >
              <ArrowLeft className="w-5 h-5 text-[color:var(--app-gold)]" strokeWidth={1.5} />
            </button>
            <div className="flex items-center gap-2">
              <button
                onClick={togglePin}
                className={`w-10 h-10 rounded-full flex items-center justify-center transition-all border ${
                  selectedNote.pinned ? 'bg-[#C9A962] border-[#C9A962]' : 'bg-[color:var(--app-bg)] border-[rgba(201,169,98,0.3)]'
                } hover:scale-105`}
              >
                <Pin className={`w-5 h-5 ${selectedNote.pinned ? 'text-[#000000]' : 'text-[color:var(--app-gold)]'}`} strokeWidth={1.5} />
              </button>
              <button
                onClick={() => setShowDeleteConfirm(true)}
                className="w-10 h-10 rounded-full bg-[color:var(--app-bg)] border border-red-400/30 hover:border-red-400 hover:scale-105 flex items-center justify-center transition-all"
              >
                <Trash2 className="w-5 h-5 text-red-400" strokeWidth={1.5} />
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl text-[color:var(--app-gold)] font-light">Edit Note</h2>
            {selectedNote.pinned && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-[rgba(201,169,98,0.2)] text-[color:var(--app-gold)]">Pinned</span>
            )}
          </div>
        </div>

        <div className="px-6 pt-6 pb-24 space-y-4">
          {/* The two fields look alike, so users tried to write paragraphs in the
              single-line title. Label them explicitly instead. */}
          <div>
            <label className="text-[10px] font-light uppercase tracking-wider text-[color:var(--app-text-2)] opacity-70 mb-1 block">
              Subject Title
            </label>
            <input
              value={editingNote.title}
              onChange={(e) => handleAutoSave('title', e.target.value)}
              placeholder="Give this note a title"
              className="w-full text-2xl font-light bg-transparent border-none text-[color:var(--app-text)] placeholder-[color:var(--app-text-3)] focus:outline-none"
            />
          </div>
          <div className="pt-1 border-t border-[rgba(201,169,98,0.15)]">
            <label className="text-[10px] font-light uppercase tracking-wider text-[color:var(--app-text-2)] opacity-70 mb-1 mt-3 block">
              Note
            </label>
            <textarea
              value={editingNote.content}
              onChange={(e) => handleAutoSave('content', e.target.value)}
              placeholder="Write your note here..."
              className="w-full min-h-[500px] bg-transparent border-none text-[color:var(--app-text)] placeholder-[color:var(--app-text-3)] resize-none focus:outline-none leading-relaxed"
            />
          </div>
          <div className="text-xs text-[color:var(--app-text-3)]">
            Last edited {new Date(selectedNote.updated_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
          </div>
        </div>

        {showDeleteConfirm && (
          <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-6" onClick={() => setShowDeleteConfirm(false)}>
            <div className="w-full max-w-md bg-[color:var(--app-bg)] rounded-2xl p-6 border-2 border-[rgba(201,169,98,0.3)]" onClick={(e) => e.stopPropagation()}>
              <h3 className="text-xl text-[color:var(--app-gold)] font-light mb-2">Delete Note?</h3>
              <p className="text-sm text-[color:var(--app-text-2)] mb-6">Are you sure you want to delete "{selectedNote.title || 'Untitled Note'}"? This cannot be undone.</p>
              <div className="flex gap-3">
                <button onClick={() => setShowDeleteConfirm(false)} className="flex-1 py-3 bg-[color:var(--app-bg)] border border-[rgba(201,169,98,0.3)] rounded-full text-sm text-[color:var(--app-text-2)] hover:bg-[rgba(201,169,98,0.1)] transition-colors">Cancel</button>
                <button onClick={handleDeleteNote} className="flex-1 py-3 bg-red-500 rounded-full text-sm text-white hover:bg-red-600 transition-colors">Delete</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="bg-[color:var(--app-bg)] pb-4">
      <div className="relative border-b-2 border-[rgba(201,169,98,0.25)] page-safe-x py-6">
        <button onClick={() => navigate(-1)} className="absolute left-4 top-1/2 -translate-y-1/2 hover:opacity-70 transition-opacity">
          <ChevronLeft className="w-6 h-6 text-[color:var(--app-gold)]" strokeWidth={1.5} />
        </button>
        <div className="w-full text-center">
          <h1 className="text-3xl text-[color:var(--app-gold)] font-light tracking-wide">Notes</h1>
        </div>
      </div>

      {notesLoading ? <NotesSkeleton /> : <div className="page-safe-x pt-4 space-y-4">
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
          <button onClick={() => navigate('/vault')} className="w-full bg-[color:var(--app-bg)] rounded-2xl p-4 border border-[rgba(201,169,98,0.3)] hover:border-[#C9A962] transition-all flex items-center gap-3">
            <div className="w-12 h-12 rounded-full bg-[#C9A962] flex items-center justify-center flex-shrink-0">
              <Shield className="w-6 h-6 text-[#000000]" strokeWidth={1.5} />
            </div>
            <div className="flex-1 text-left">
              <h3 className="text-base text-[color:var(--app-text)] font-light">Passwords Vault</h3>
              <p className="text-xs text-[color:var(--app-text-2)]">Secure password storage</p>
            </div>
            <ChevronRight className="w-5 h-5 text-[color:var(--app-gold)]" strokeWidth={1.5} />
          </button>
        </motion.div>

        <div className="relative">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[color:var(--app-gold)]" strokeWidth={1.5} />
          <input
            placeholder="Search notes..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-12 pr-4 py-3 bg-[color:var(--app-bg)] border border-[rgba(201,169,98,0.3)] rounded-xl text-[color:var(--app-text)] placeholder-[color:var(--app-text-3)] focus:border-[#C9A962] focus:outline-none"
          />
        </div>

        <div className="space-y-3">
          {filteredNotes.length === 0 ? (
            <div className="text-center py-16">
              <Edit3 className="w-12 h-12 mx-auto mb-3 text-[color:var(--app-gold)]/20" strokeWidth={1.5} />
              <div className="text-sm text-[color:var(--app-text-2)] mb-5">
                {searchQuery ? 'No notes found' : 'No notes yet'}
              </div>
            </div>
          ) : (
            filteredNotes.map((note, idx) => (
              <motion.div key={note.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: idx * 0.03 }}>
                <button
                  onClick={() => handleSelectNote(note)}
                  className="w-full bg-[color:var(--app-bg)] rounded-2xl p-4 border border-[rgba(201,169,98,0.3)] hover:border-[#C9A962] hover:shadow-lg transition-all text-left"
                >
                  <div className="flex items-start gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between mb-2">
                        <h3 className="text-base text-[color:var(--app-text)] font-light line-clamp-1">{note.title || 'Untitled Note'}</h3>
                        {note.pinned && <Pin className="w-4 h-4 flex-shrink-0 ml-2 text-[color:var(--app-gold)]" strokeWidth={1.5} />}
                      </div>
                      {note.content && (
                        <p className="text-sm text-[color:var(--app-text-2)] line-clamp-2 mb-2 leading-relaxed">{note.content}</p>
                      )}
                      <div className="text-xs text-[color:var(--app-text-3)]">
                        {new Date(note.updated_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                      </div>
                    </div>
                    <ChevronRight className="w-5 h-5 flex-shrink-0 mt-1 text-[color:var(--app-gold)]" strokeWidth={1.5} />
                  </div>
                </button>
              </motion.div>
            ))
          )}
        </div>
      </div>}

      <button onClick={handleCreateNote} className="fixed right-6 w-14 h-14 rounded-full bg-[#C9A962] flex items-center justify-center shadow-xl hover:bg-[#D4B574] hover:scale-110 transition-all z-[35]" style={{ bottom: 'calc(7.5rem + env(safe-area-inset-bottom, 0px))' }}>
        <Plus className="w-7 h-7 text-[#000000]" strokeWidth={2} />
      </button>
    </div>
  );
}
 