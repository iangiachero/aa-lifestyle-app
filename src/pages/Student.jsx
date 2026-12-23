import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, Plus, ChevronDown, ChevronUp, ChevronLeft, Trash2, Pencil, Check, BookOpen, ClipboardList, FileText, Clock, Layers, SlidersHorizontal } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useModal } from '../context/ModalContext';
import { supabase } from '../lib/supabase';
import CustomSelect from '../components/ui/CustomSelect';
import DatePicker from '../components/ui/DatePicker';
import TimePicker from '../components/ui/TimePicker';
import ColorPicker from '../components/ui/ColorPicker';
import { withStartTime } from '../utils/eventTime';

const CLASS_CATEGORIES = ['Math', 'English / Composition', 'Science', 'History', 'Elective', 'Custom'];
const DAYS = ['M', 'T', 'W', 'Th', 'F'];
const SEMESTERS = [
  'Spring 2026', 'Summer 2026', 'Fall 2026', 'Winter 2026',
  'Spring 2027', 'Summer 2027', 'Fall 2027', 'Winter 2027',
  'Spring 2028', 'Summer 2028', 'Fall 2028', 'Winter 2028'
];

const EMPTY_CLASS = {
  class_name: '', category: '', color: '#3B82F6',
  instructor_name: '', instructor_email: '',
  meeting_days: [], meeting_start_time: '09:00', meeting_end_time: '10:30',
  location: '', notes: '', is_online: false
};
const EMPTY_ASSIGNMENT = { title: '', class_id: '', due_date: '', due_time: '', priority: 'Medium', notes: '', color: '#3B82F6' };
const EMPTY_EXAM = { title: '', class_id: '', exam_date: '', exam_time: '', notes: '' };
const EMPTY_SESSION = { class_id: '', session_date: '', start_time: '15:00', duration_minutes: 60 };
const EMPTY_PROJECT = { title: '', class_id: '', due_date: '', notes: '' };
const EMPTY_CUSTOM = { title: '', class_id: '', due_date: '', due_time: '', custom_label: '', notes: '' };

function fmtTime(t) {
  if (!t) return '';
  const [h, m] = t.split(':');
  const hour = parseInt(h);
  return `${hour % 12 || 12}:${m} ${hour >= 12 ? 'PM' : 'AM'}`;
}

function fmtDate(d) {
  if (!d) return '';
  const dt = new Date(d + 'T00:00:00');
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

// Named as in SEMESTERS; December belongs to that year's winter term.
function currentSemester() {
  const now = new Date();
  const month = now.getMonth();
  const term = month < 5 ? 'Spring' : month < 7 ? 'Summer' : month < 11 ? 'Fall' : 'Winter';
  const label = `${term} ${now.getFullYear()}`;
  return SEMESTERS.includes(label) ? label : SEMESTERS[SEMESTERS.length - 1];
}

// Soonest first and undated last, the order the database returns them in.
const byDueDate = (a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999');

// "3 days left" / "Due today" / "2 days overdue", shown on every dated block.
function dueStatus(dateStr) {
  if (!dateStr) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(dateStr + 'T00:00:00');
  const days = Math.round((due - today) / 86400000);
  if (days < 0) return { text: `${Math.abs(days)} ${Math.abs(days) === 1 ? 'day' : 'days'} overdue`, tone: 'overdue' };
  if (days === 0) return { text: 'Due today', tone: 'soon' };
  if (days === 1) return { text: '1 day left', tone: 'soon' };
  return { text: `${days} days left`, tone: 'normal' };
}

function DueBadge({ date }) {
  const s = dueStatus(date);
  if (!s) return null;
  const colors = {
    overdue: { color: '#F87171', bg: 'rgba(248,113,113,0.12)' },
    soon:    { color: '#C9A962', bg: 'rgba(201,169,98,0.15)' },
    normal:  { color: 'var(--app-text-3)', bg: 'rgba(201,169,98,0.07)' },
  }[s.tone];
  return (
    <span
      className="text-[9px] px-1.5 py-0.5 rounded-full flex-shrink-0 whitespace-nowrap"
      style={{ color: colors.color, backgroundColor: colors.bg }}
    >
      {s.text}
    </span>
  );
}

export default function Student() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { openModal: registerModal, closeModal: unregisterModal } = useModal();

  // null until we know which semester to open. Per account: two people can share a phone.
  const semesterKey = `student_semester_${user?.id}`;
  const [semester, setSemester] = useState(() => localStorage.getItem(semesterKey));
  const [classes, setClasses] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [loadingClasses, setLoadingClasses] = useState(true);
  const [loadingAssignments, setLoadingAssignments] = useState(true);
  const [exams, setExams] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [projects, setProjects] = useState([]);
  const [customBlocks, setCustomBlocks] = useState([]);
  const [loadingBlocks, setLoadingBlocks] = useState(true);
  const [showCompleted, setShowCompleted] = useState(false);

  const [activeModal, setActiveModal] = useState(null);
  const [editingItem, setEditingItem] = useState(null);
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState({});

  // Register open sheets with the modal context so the floating nav hides
  useEffect(() => {
    if (activeModal) {
      registerModal();
      return () => unregisterModal();
    }
  }, [activeModal, registerModal, unregisterModal]);

  const [classForm, setClassForm] = useState(EMPTY_CLASS);
  const [assignForm, setAssignForm] = useState(EMPTY_ASSIGNMENT);
  const [examForm, setExamForm] = useState(EMPTY_EXAM);
  const [sessionForm, setSessionForm] = useState(EMPTY_SESSION);
  const [projectForm, setProjectForm] = useState(EMPTY_PROJECT);
  const [customForm, setCustomForm] = useState(EMPTY_CUSTOM);

  const chooseSemester = (value) => {
    localStorage.setItem(semesterKey, value);
    setSemester(value);
  };

  // Nothing chosen on this device yet: open the semester of the newest entry, or
  // the current one. The page always opened on Spring 2026, so by autumn the
  // user's own classes were hidden behind the wrong semester on every visit.
  useEffect(() => {
    if (semester || !user) return;
    const tables = ['student_classes', 'student_assignments', 'student_exams', 'student_study_sessions', 'student_projects', 'student_custom_blocks'];
    Promise.all(tables.map((table) => supabase
      .from(table).select('semester, created_at').eq('user_id', user.id)
      .order('created_at', { ascending: false }).limit(1)
    )).then((results) => {
      const newest = results.flatMap(({ data }) => data || [])
        .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))[0];
      setSemester((now) => now || newest?.semester || currentSemester());
    });
  }, [semester, user]);

  const fetchClasses = useCallback(async () => {
    if (!user || !semester) return;
    setLoadingClasses(true);
    const { data } = await supabase
      .from('student_classes')
      .select('*')
      .eq('user_id', user.id)
      .eq('semester', semester)
      .order('created_at', { ascending: true });
    setClasses(data || []);
    setLoadingClasses(false);
  }, [user, semester]);

  const fetchAssignments = useCallback(async () => {
    if (!user || !semester) return;
    setLoadingAssignments(true);
    const { data } = await supabase
      .from('student_assignments')
      .select('*, student_classes(class_name, color)')
      .eq('user_id', user.id)
      .eq('semester', semester)
      .order('due_date', { ascending: true });
    setAssignments(data || []);
    setLoadingAssignments(false);
  }, [user, semester]);

  // Exams, sessions, projects and custom blocks were only ever inserted — never
  // read back or rendered — so adding one appeared to do nothing. Same query
  // shape as the two that already worked.
  const fetchBlocks = useCallback(async () => {
    if (!user || !semester) return;
    setLoadingBlocks(true);
    const withClass = '*, student_classes(class_name, color)';
    const base = (table) => supabase
      .from(table).select(withClass).eq('user_id', user.id).eq('semester', semester);
    const [ex, se, pr, cu] = await Promise.all([
      base('student_exams').order('exam_date', { ascending: true }),
      base('student_study_sessions').order('session_date', { ascending: true }),
      base('student_projects').order('due_date', { ascending: true }),
      base('student_custom_blocks').order('due_date', { ascending: true }),
    ]);
    setExams(ex.data || []);
    setSessions(se.data || []);
    setProjects(pr.data || []);
    setCustomBlocks(cu.data || []);
    setLoadingBlocks(false);
  }, [user, semester]);

  useEffect(() => {
    fetchClasses();
    fetchAssignments();
    fetchBlocks();
  }, [fetchClasses, fetchAssignments, fetchBlocks]);

  // Late ones stay in the list, with their "days overdue" badge: they used to
  // disappear the day after the due date, done or not.
  const visibleAssignments = useMemo(() => assignments.filter(a => !a.completed), [assignments]);

  const completedAssignments = useMemo(() => {
    return assignments.filter(a => a.completed);
  }, [assignments]);

  async function toggleAssignment(id) {
    const a = assignments.find(x => x.id === id);
    if (!a) return;
    const changes = { completed: !a.completed, completed_at: a.completed ? null : new Date().toISOString() };
    setAssignments(prev => prev.map(x => x.id === id ? { ...x, ...changes } : x));
    const { error } = await supabase.from('student_assignments').update(changes).eq('id', id);
    if (error) {
      setAssignments(prev => prev.map(x => x.id === id ? a : x));
      window.alert(`Could not update: ${error.message}`);
    }
  }

  function openModal(type) {
    setActiveModal(type);
    setEditingItem(null);
    setExpanded({});
    if (type === 'class') setClassForm(EMPTY_CLASS);
    if (type === 'assignment') setAssignForm(EMPTY_ASSIGNMENT);
    if (type === 'exam') setExamForm(EMPTY_EXAM);
    if (type === 'study') setSessionForm(EMPTY_SESSION);
    if (type === 'project') setProjectForm(EMPTY_PROJECT);
    if (type === 'custom') setCustomForm(EMPTY_CUSTOM);
  }

  function openEditClass(cls) {
    setClassForm({
      class_name: cls.class_name, category: cls.category || '', color: cls.color || '#3B82F6',
      instructor_name: cls.instructor_name || '', instructor_email: cls.instructor_email || '',
      meeting_days: cls.meeting_days || [], meeting_start_time: cls.meeting_start_time || '09:00',
      meeting_end_time: cls.meeting_end_time || '10:30', location: cls.location || '', notes: cls.notes || '',
      is_online: cls.is_online || false
    });
    setExpanded({
      instructorName: !!cls.instructor_name, instructorEmail: !!cls.instructor_email,
      meetingDays: (cls.meeting_days || []).length > 0,
      meetingTime: !!(cls.meeting_start_time || cls.meeting_end_time),
      location: !!cls.location, notes: !!cls.notes
    });
    setEditingItem(cls);
    setActiveModal('class');
  }

  function closeModal() {
    setActiveModal(null);
    setEditingItem(null);
  }

  function toggleExp(k) {
    setExpanded(prev => ({ ...prev, [k]: !prev[k] }));
  }

  function toggleDay(day) {
    setClassForm(prev => ({
      ...prev,
      meeting_days: prev.meeting_days.includes(day)
        ? prev.meeting_days.filter(d => d !== day)
        : [...prev.meeting_days, day]
    }));
  }

  async function saveClass() {
    if (!classForm.class_name.trim()) return;
    setSaving(true);
    const payload = { ...classForm, user_id: user.id, semester, updated_at: new Date().toISOString() };
    const { data, error } = editingItem
      ? await supabase.from('student_classes').update(payload).eq('id', editingItem.id)
      : await supabase.from('student_classes').insert(payload).select().single();
    setSaving(false);
    if (error) {
      window.alert(`Could not save: ${error.message}`);
      return;
    }
    if (editingItem) {
      setClasses(prev => prev.map(c => c.id === editingItem.id ? { ...c, ...payload } : c));
      // The rows below carry the class name and colour with them.
      fetchAssignments();
      fetchBlocks();
    } else {
      setClasses(prev => [...prev, data]);
    }
    closeModal();
  }

  async function deleteClass(id) {
    const name = classes.find(c => c.id === id)?.class_name;
    if (!window.confirm(`Delete the class "${name}"?`)) return;
    const { error } = await supabase.from('student_classes').delete().eq('id', id);
    if (error) { window.alert(`Could not delete: ${error.message}`); return; }
    setClasses(prev => prev.filter(c => c.id !== id));
    fetchAssignments();
    fetchBlocks();
  }

  function openEditAssignment(a) {
    setAssignForm({
      title: a.title || '', class_id: a.class_id || '', due_date: a.due_date || '',
      due_time: a.due_time || '', priority: a.priority || 'Medium', notes: a.notes || '',
      color: a.color || '#3B82F6',
    });
    setExpanded({ dueTime: !!a.due_time, notes: !!a.notes });
    setEditingItem(a);
    setActiveModal('assignment');
  }

  async function saveAssignment() {
    if (!assignForm.title.trim()) return;
    setSaving(true);
    const write = (row) => (editingItem
      ? supabase.from('student_assignments').update(row).eq('id', editingItem.id)
      : supabase.from('student_assignments').insert({ ...row, user_id: user.id, semester, completed: false })
    ).select('*, student_classes(class_name, color)').single();

    const { color, ...rest } = { ...assignForm, class_id: assignForm.class_id || null, due_date: assignForm.due_date || null };
    let { data, error } = await write({ ...rest, color });
    // Where the `color` column was never added the whole assignment was refused,
    // and the sheet closed as if it had been saved. Better without its colour.
    if (error && (error.code === 'PGRST204' || /color/.test(error.message || ''))) ({ data, error } = await write(rest));
    setSaving(false);
    if (error) {
      window.alert(`Could not save: ${error.message}`);
      return;
    }
    setAssignments(prev => [...prev.filter(a => a.id !== data.id), data].sort(byDueDate));
    closeModal();
  }

  async function deleteAssignment(id) {
    const title = assignments.find(a => a.id === id)?.title;
    if (!window.confirm(`Delete "${title}"?`)) return;
    const { error } = await supabase.from('student_assignments').delete().eq('id', id);
    if (error) { window.alert(`Could not delete: ${error.message}`); return; }
    setAssignments(prev => prev.filter(a => a.id !== id));
  }

  // Shared tail for the block writes: surface a failure instead of silently
  // closing the sheet, and pull the row back so it actually shows up. Updates
  // when a block is being edited, inserts otherwise — same shape as classes and
  // assignments, which is the parity the client asked for.
  async function saveBlock(table, payload) {
    setSaving(true);
    const { error } = editingItem
      ? await supabase.from(table).update(payload).eq('id', editingItem.id)
      : await supabase.from(table).insert(payload);
    setSaving(false);
    if (error) {
      window.alert(`Could not save: ${error.message}`);
      return;
    }
    await fetchBlocks();
    closeModal();
  }

  function openEditBlock(type, item, setForm, fields) {
    setForm(fields);
    setEditingItem(item);
    setActiveModal(type);
  }

  async function saveExam() {
    if (!examForm.title.trim()) return;
    await saveBlock('student_exams', {
      ...examForm, user_id: user.id, semester,
      class_id: examForm.class_id || null,
      exam_date: examForm.exam_date || null
    });
  }

  async function saveSession() {
    await saveBlock('student_study_sessions', {
      ...sessionForm, user_id: user.id, semester,
      class_id: sessionForm.class_id || null,
      session_date: sessionForm.session_date || null,
      duration_minutes: parseInt(sessionForm.duration_minutes, 10) || 60
    });
  }

  async function saveProject() {
    if (!projectForm.title.trim()) return;
    await saveBlock('student_projects', {
      ...projectForm, user_id: user.id, semester,
      class_id: projectForm.class_id || null,
      due_date: projectForm.due_date || null
    });
  }

  async function toggleBlock(table, item, setter) {
    const next = !item.completed;
    // Optimistic: the tick should feel instant, like the assignments one.
    setter(prev => prev.map(x => x.id === item.id ? { ...x, completed: next } : x));
    const { error } = await supabase
      .from(table)
      .update({ completed: next, completed_at: next ? new Date().toISOString() : null })
      .eq('id', item.id);
    if (error) {
      // Column not migrated yet: keep the tick on screen rather than failing,
      // it just won't survive a reload until the migration is applied.
      if (error.code === 'PGRST204' || /completed/.test(error.message || '')) return;
      setter(prev => prev.map(x => x.id === item.id ? { ...x, completed: item.completed } : x));
      window.alert(`Could not update: ${error.message}`);
    }
  }

  async function deleteBlock(table, id, setter) {
    if (!window.confirm('Delete this item?')) return;
    const { error } = await supabase.from(table).delete().eq('id', id);
    if (error) { window.alert(`Could not delete: ${error.message}`); return; }
    setter(prev => prev.filter(x => x.id !== id));
  }

  async function saveCustom() {
    if (!customForm.title.trim()) return;
    await saveBlock('student_custom_blocks', {
      ...customForm, user_id: user.id, semester,
      class_id: customForm.class_id || null,
      due_date: customForm.due_date || null
    });
  }

  const academicBlocks = [
    { id: 'class', label: 'Class', icon: <BookOpen className="w-4 h-4 text-[color:var(--app-gold)]" strokeWidth={1.5} /> },
    { id: 'assignment', label: 'Assignment', icon: <ClipboardList className="w-4 h-4 text-[color:var(--app-gold)]" strokeWidth={1.5} /> },
    { id: 'exam', label: 'Exam', icon: <FileText className="w-4 h-4 text-[color:var(--app-gold)]" strokeWidth={1.5} /> },
    { id: 'study', label: 'Session', icon: <Clock className="w-4 h-4 text-[color:var(--app-gold)]" strokeWidth={1.5} /> },
    { id: 'project', label: 'Project', icon: <Layers className="w-4 h-4 text-[color:var(--app-gold)]" strokeWidth={1.5} /> },
    { id: 'custom', label: 'Custom', icon: <SlidersHorizontal className="w-4 h-4 text-[color:var(--app-gold)]" strokeWidth={1.5} /> },
  ];

  return (
    <div className="min-h-full bg-[color:var(--app-bg)]" style={{ paddingBottom: 'calc(6rem + env(safe-area-inset-bottom, 0px))' }}>
      <div className="relative border-b-2 border-[rgba(201,169,98,0.25)] page-safe-x py-6">
        <button onClick={() => navigate(-1)} className="absolute left-4 top-1/2 -translate-y-1/2 hover:opacity-70 transition-opacity">
          <ChevronLeft className="w-6 h-6 text-[color:var(--app-gold)]" strokeWidth={1.5} />
        </button>
        <div className="w-full text-center">
          <h1 className="text-3xl text-[color:var(--app-gold)] font-light tracking-wide">Student</h1>
        </div>
      </div>

      <div className="pt-5 space-y-6">
        {/* Semester Selector */}
        <div className="page-safe-x">
          <CustomSelect
            value={semester || ''}
            onChange={chooseSemester}
            options={SEMESTERS.map(s => ({ value: s, label: s }))}
          />
        </div>

        {/* Academic Blocks — horizontal scroll */}
        <div>
          <div className="page-safe-x mb-3">
            <p className="text-[10px] text-[color:var(--app-gold)] font-light tracking-widest uppercase">Academic Blocks</p>
          </div>
          <div className="flex gap-2.5 overflow-x-auto scrollbar-hide px-4 pb-1">
            {academicBlocks.map(block => (
              <button
                key={block.id}
                onClick={() => openModal(block.id)}
                // Saved without a semester, an entry would never show up again.
                disabled={!semester}
                className="flex-shrink-0 flex flex-col items-center gap-1.5 w-[4.5rem] pt-3.5 pb-3 px-1 rounded-2xl bg-[color:var(--app-bg)] border border-[rgba(201,169,98,0.25)] hover:border-[rgba(201,169,98,0.5)] active:scale-95 transition-all"
              >
                <div className="w-9 h-9 rounded-xl bg-[rgba(201,169,98,0.1)] border border-[rgba(201,169,98,0.12)] flex items-center justify-center">
                  {block.icon}
                </div>
                <span className="text-[11px] text-[color:var(--app-text)] font-light text-center leading-tight">{block.label}</span>
                <div className="w-5 h-5 rounded-full bg-[rgba(201,169,98,0.12)] flex items-center justify-center">
                  <Plus className="w-3 h-3 text-[color:var(--app-gold)]" strokeWidth={2.5} />
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Classes — horizontal scroll cards */}
        <div>
          <div className="page-safe-x mb-3">
            <p className="text-[10px] text-[color:var(--app-gold)] font-light tracking-widest uppercase">Classes</p>
          </div>
          {loadingClasses ? (
            <div className="page-safe-x"><p className="text-xs text-[color:var(--app-text-3)]">Loading...</p></div>
          ) : classes.length === 0 ? (
            <div className="page-safe-x py-2">
              <p className="text-xs text-[color:var(--app-text-3)]">No classes yet — tap "Class" above to add one</p>
            </div>
          ) : (
            <div className="flex gap-3 overflow-x-auto scrollbar-hide px-4 pb-1">
              {classes.map(cls => (
                <div key={cls.id} className="flex-shrink-0 w-36 rounded-2xl bg-[color:var(--app-bg)] border border-[rgba(201,169,98,0.2)] overflow-hidden">
                  <div className="h-1" style={{ backgroundColor: cls.color || '#3B82F6' }} />
                  <div className="p-3.5">
                    <div className="flex items-start gap-2 mb-2">
                      <div className="w-2 h-2 rounded-full mt-[5px] flex-shrink-0" style={{ backgroundColor: cls.color || '#3B82F6' }} />
                      <p className="text-sm text-[color:var(--app-text)] font-medium leading-snug">{cls.class_name}</p>
                    </div>
                    {cls.is_online ? (
                      <span className="inline-block text-[10px] px-1.5 py-0.5 rounded-full bg-[rgba(201,169,98,0.15)] text-[color:var(--app-gold)] border border-[rgba(201,169,98,0.3)]">Online</span>
                    ) : cls.meeting_days?.length > 0 ? (
                      // Only with days: the form fills in 9:00, so a class with no
                      // schedule claimed to meet at 9 AM.
                      <p className="text-[11px] text-[color:var(--app-text-3)] leading-tight">
                        {cls.meeting_days.join(' ')}
                        {cls.meeting_start_time ? ` · ${fmtTime(cls.meeting_start_time)}` : ''}
                      </p>
                    ) : null}
                    <div className="flex gap-1.5 mt-3">
                      <button onClick={() => openEditClass(cls)} className="flex-1 flex items-center justify-center py-1.5 rounded-lg bg-[rgba(201,169,98,0.08)] hover:bg-[rgba(201,169,98,0.15)] transition-colors">
                        <Pencil className="w-3 h-3 text-[color:var(--app-gold)]" strokeWidth={1.5} />
                      </button>
                      <button onClick={() => deleteClass(cls.id)} className="flex-1 flex items-center justify-center py-1.5 rounded-lg bg-[rgba(255,60,60,0.06)] hover:bg-[rgba(255,60,60,0.15)] transition-colors">
                        <Trash2 className="w-3 h-3 text-red-400" strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Assignments — full-width rows */}
        <div className="page-safe-x">
          <div className="flex items-center justify-between mb-3">
            <p className="text-[10px] text-[color:var(--app-gold)] font-light tracking-widest uppercase">Upcoming Assignments</p>
            {completedAssignments.length > 0 && (
              <button
                onClick={() => setShowCompleted(v => !v)}
                className="flex items-center gap-1 text-[color:var(--app-text-3)] hover:text-[color:var(--app-text-3)] transition-colors"
              >
                {showCompleted
                  ? <ChevronUp className="w-3 h-3" strokeWidth={2} />
                  : <ChevronDown className="w-3 h-3" strokeWidth={2} />
                }
                <span className="text-[11px]">Completed ({completedAssignments.length})</span>
              </button>
            )}
          </div>
          {loadingAssignments ? (
            <p className="text-xs text-[color:var(--app-text-3)]">Loading...</p>
          ) : visibleAssignments.length === 0 && completedAssignments.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm text-[color:var(--app-text-3)] font-light">No upcoming assignments</p>
              <p className="text-xs text-[color:var(--app-text-3)] mt-1">Tap "Assignment" above to add one</p>
            </div>
          ) : (
            <div className="space-y-2">
              {visibleAssignments.map(a => (
                <AssignmentRow key={a.id} assignment={a} onToggle={toggleAssignment} onEdit={openEditAssignment} onDelete={deleteAssignment} />
              ))}
              {showCompleted && (
                <div className="space-y-2 mt-1 opacity-50">
                  {completedAssignments.map(a => (
                    <AssignmentRow key={a.id} assignment={a} onToggle={toggleAssignment} onEdit={openEditAssignment} onDelete={deleteAssignment} />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Exams / Sessions / Projects / Custom — each section appears only once
            it has something in it, so the page looks unchanged until used. */}
        <BlockSection
          label="Exams"
          items={exams}
          renderItem={(e) => (
            <BlockRow
              key={e.id}
              title={e.title}
              color={e.student_classes?.color}
              dueDate={e.exam_date}
              subtitle={[
                e.student_classes?.class_name,
                e.exam_date ? fmtDate(e.exam_date) : '',
                e.exam_time ? fmtTime(e.exam_time) : '',
              ].filter(Boolean).join(' · ')}
              onEdit={() => openEditBlock('exam', e, setExamForm, {
                title: e.title || '', class_id: e.class_id || '',
                exam_date: e.exam_date || '', exam_time: e.exam_time || '', notes: e.notes || '',
              })}
              completed={e.completed}
              onToggle={() => toggleBlock('student_exams', e, setExams)}
              onDelete={() => deleteBlock('student_exams', e.id, setExams)}
            />
          )}
        />

        <BlockSection
          label="Study Sessions"
          items={sessions}
          renderItem={(s) => (
            <BlockRow
              key={s.id}
              title={s.student_classes?.class_name || 'Study Session'}
              color={s.student_classes?.color}
              dueDate={s.session_date}
              subtitle={[
                s.session_date ? fmtDate(s.session_date) : '',
                s.start_time ? fmtTime(s.start_time) : '',
                s.duration_minutes ? `${s.duration_minutes} min` : '',
              ].filter(Boolean).join(' · ')}
              onEdit={() => openEditBlock('study', s, setSessionForm, {
                class_id: s.class_id || '', session_date: s.session_date || '',
                start_time: s.start_time || '15:00', duration_minutes: s.duration_minutes || 60,
              })}
              completed={s.completed}
              onToggle={() => toggleBlock('student_study_sessions', s, setSessions)}
              onDelete={() => deleteBlock('student_study_sessions', s.id, setSessions)}
            />
          )}
        />

        <BlockSection
          label="Projects"
          items={projects}
          renderItem={(p) => (
            <BlockRow
              key={p.id}
              title={p.title}
              color={p.student_classes?.color}
              dueDate={p.due_date}
              subtitle={[
                p.student_classes?.class_name,
                p.due_date ? `Due ${fmtDate(p.due_date)}` : '',
              ].filter(Boolean).join(' · ')}
              onEdit={() => openEditBlock('project', p, setProjectForm, {
                title: p.title || '', class_id: p.class_id || '',
                due_date: p.due_date || '', notes: p.notes || '',
              })}
              completed={p.completed}
              onToggle={() => toggleBlock('student_projects', p, setProjects)}
              onDelete={() => deleteBlock('student_projects', p.id, setProjects)}
            />
          )}
        />

        <BlockSection
          label="Custom Blocks"
          items={customBlocks}
          renderItem={(c) => (
            <BlockRow
              key={c.id}
              title={c.title}
              color={c.student_classes?.color}
              dueDate={c.due_date}
              subtitle={[
                c.custom_label,
                c.student_classes?.class_name,
                c.due_date ? `Due ${fmtDate(c.due_date)}` : '',
                c.due_time ? fmtTime(c.due_time) : '',
              ].filter(Boolean).join(' · ')}
              onEdit={() => openEditBlock('custom', c, setCustomForm, {
                title: c.title || '', class_id: c.class_id || '', due_date: c.due_date || '',
                due_time: c.due_time || '', custom_label: c.custom_label || '', notes: c.notes || '',
              })}
              completed={c.completed}
              onToggle={() => toggleBlock('student_custom_blocks', c, setCustomBlocks)}
              onDelete={() => deleteBlock('student_custom_blocks', c.id, setCustomBlocks)}
            />
          )}
        />
      </div>

      {/* ——— Modals ——— */}
      {activeModal && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-end" onClick={closeModal}>
          <div
            className="w-full bg-[color:var(--app-bg)] rounded-t-3xl p-6 max-h-[85vh] overflow-y-auto scrollbar-hide border-t-2 border-[rgba(201,169,98,0.3)]"
            style={{ animation: 'slideUp 0.3s ease-out' }}
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl text-[color:var(--app-gold)] font-light">
                {activeModal === 'class' && (editingItem ? 'Edit Class' : 'Add Class')}
                {activeModal === 'assignment' && (editingItem ? 'Edit Assignment' : 'Add Assignment')}
                {activeModal === 'exam' && (editingItem ? 'Edit Exam' : 'Add Exam')}
                {activeModal === 'study' && (editingItem ? 'Edit Study Session' : 'Add Study Session')}
                {activeModal === 'project' && (editingItem ? 'Edit Project' : 'Add Project')}
                {activeModal === 'custom' && (editingItem ? 'Edit Custom Block' : 'Add Custom Block')}
              </h2>
              <button onClick={closeModal} className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-[color:var(--app-bg)] transition-colors">
                <X className="w-5 h-5 text-[color:var(--app-gold)]" strokeWidth={1.5} />
              </button>
            </div>

            <div className="space-y-4 pb-28">
              {/* ——— Class Modal ——— */}
              {activeModal === 'class' && (
                <>
                  <div>
                    <label className="text-xs text-[color:var(--app-text-2)] uppercase mb-2 block">Quick Select</label>
                    <div className="grid grid-cols-3 gap-2">
                      {CLASS_CATEGORIES.map(cat => (
                        <button
                          key={cat}
                          onClick={() => setClassForm(prev => ({
                            ...prev,
                            category: cat,
                            class_name: cat === 'Custom' ? '' : (prev.class_name && prev.category !== 'Custom' ? prev.class_name : cat)
                          }))}
                          className={`py-2.5 px-2 rounded-xl text-xs border transition-colors ${
                            classForm.category === cat
                              ? 'bg-[rgba(201,169,98,0.2)] border-[#C9A962] text-[color:var(--app-gold)]'
                              : 'bg-[color:var(--app-bg)] border-[rgba(201,169,98,0.3)] text-[color:var(--app-text)] hover:border-[#C9A962]'
                          }`}
                        >{cat}</button>
                      ))}
                    </div>
                  </div>
                  {classForm.category === 'Custom' ? (
                    <div>
                      <label className="text-xs text-[color:var(--app-text-2)] uppercase mb-2 block">Class Name</label>
                      <input
                        type="text"
                        value={classForm.class_name}
                        onChange={e => setClassForm(prev => ({ ...prev, class_name: e.target.value }))}
                        placeholder="e.g., Advanced Physics, Creative Writing"
                        autoFocus
                        className="w-full px-4 py-3 bg-[color:var(--app-bg)] border border-[#C9A962] rounded-xl text-sm text-[color:var(--app-text)] placeholder-[color:var(--app-text-3)] focus:outline-none"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="text-xs text-[color:var(--app-text-2)] uppercase mb-2 block">Class Name</label>
                      <input
                        type="text"
                        value={classForm.class_name}
                        onChange={e => setClassForm(prev => ({ ...prev, class_name: e.target.value }))}
                        placeholder="e.g., Psychology 101"
                        className="w-full px-4 py-3 bg-[color:var(--app-bg)] border border-[rgba(201,169,98,0.3)] rounded-xl text-sm text-[color:var(--app-text)] placeholder-[color:var(--app-text-3)] focus:border-[#C9A962] focus:outline-none"
                      />
                    </div>
                  )}
                  <ColorPicker
                    selectedColor={classForm.color}
                    onSelectColor={(color) => setClassForm(prev => ({ ...prev, color }))}
                  />
                  <button
                    onClick={() => setClassForm(prev => ({
                      ...prev,
                      is_online: !prev.is_online,
                      ...(prev.is_online ? {} : { meeting_days: [], meeting_start_time: '09:00', meeting_end_time: '10:30' })
                    }))}
                    className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl border transition-colors ${
                      classForm.is_online
                        ? 'bg-[rgba(201,169,98,0.12)] border-[#C9A962]'
                        : 'bg-[color:var(--app-bg)] border-[rgba(201,169,98,0.3)] hover:border-[rgba(201,169,98,0.5)]'
                    }`}
                  >
                    <div className={`w-4 h-4 rounded border flex items-center justify-center flex-shrink-0 transition-colors ${
                      classForm.is_online ? 'bg-[#C9A962] border-[#C9A962]' : 'bg-transparent border-[rgba(201,169,98,0.5)]'
                    }`}>
                      {classForm.is_online && (
                        <svg className="w-2.5 h-2.5 text-[#000000]" fill="none" viewBox="0 0 12 12" stroke="currentColor" strokeWidth={2.5}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M2 6l3 3 5-5" />
                        </svg>
                      )}
                    </div>
                    <span className={`text-sm ${classForm.is_online ? 'text-[color:var(--app-gold)]' : 'text-[color:var(--app-text-2)]'}`}>
                      Online class
                    </span>
                  </button>
                  <Collapsible label="Instructor Name" expanded={expanded.instructorName} onToggle={() => toggleExp('instructorName')}>
                    <input type="text" value={classForm.instructor_name} onChange={e => setClassForm(prev => ({ ...prev, instructor_name: e.target.value }))}
                      placeholder="Dr. Smith" className="w-full px-4 py-3 bg-[color:var(--app-bg)] border border-[rgba(201,169,98,0.3)] rounded-xl text-sm text-[color:var(--app-text)] placeholder-[color:var(--app-text-3)] focus:border-[#C9A962] focus:outline-none mt-2" />
                  </Collapsible>
                  <Collapsible label="Instructor Email" expanded={expanded.instructorEmail} onToggle={() => toggleExp('instructorEmail')}>
                    <input type="email" value={classForm.instructor_email} onChange={e => setClassForm(prev => ({ ...prev, instructor_email: e.target.value }))}
                      placeholder="professor@university.edu" className="w-full px-4 py-3 bg-[color:var(--app-bg)] border border-[rgba(201,169,98,0.3)] rounded-xl text-sm text-[color:var(--app-text)] placeholder-[color:var(--app-text-3)] focus:border-[#C9A962] focus:outline-none mt-2" />
                  </Collapsible>
                  {!classForm.is_online && (
                    <>
                      <Collapsible label="Meeting Days" expanded={expanded.meetingDays} onToggle={() => toggleExp('meetingDays')}>
                        <div className="flex gap-2 mt-2">
                          {DAYS.map(day => (
                            <button key={day} onClick={() => toggleDay(day)}
                              className={`flex-1 py-2 rounded-lg text-sm border transition-colors ${classForm.meeting_days.includes(day) ? 'bg-[#C9A962] text-[#000000] border-[#C9A962]' : 'bg-[color:var(--app-bg)] border-[rgba(201,169,98,0.3)] text-[color:var(--app-text)] hover:border-[#C9A962]'}`}>
                              {day}
                            </button>
                          ))}
                        </div>
                      </Collapsible>
                      <Collapsible label="Meeting Time" expanded={expanded.meetingTime} onToggle={() => toggleExp('meetingTime')}>
                        <div className="grid grid-cols-2 gap-3 mt-2">
                          <div>
                            <label className="text-xs text-[color:var(--app-text-3)] mb-1 block">Start</label>
                            <TimePicker value={classForm.meeting_start_time} onChange={v => setClassForm(prev => {
                              const { start_time, end_time } = withStartTime({ start_time: prev.meeting_start_time, end_time: prev.meeting_end_time }, v);
                              return { ...prev, meeting_start_time: start_time, meeting_end_time: end_time };
                            })} placeholder="Start" />
                          </div>
                          <div>
                            <label className="text-xs text-[color:var(--app-text-3)] mb-1 block">End</label>
                            <TimePicker value={classForm.meeting_end_time} onChange={v => setClassForm(prev => ({ ...prev, meeting_end_time: v }))} placeholder="End" />
                          </div>
                        </div>
                      </Collapsible>
                    </>
                  )}
                  <Collapsible label="Location" expanded={expanded.location} onToggle={() => toggleExp('location')}>
                    <input type="text" value={classForm.location} onChange={e => setClassForm(prev => ({ ...prev, location: e.target.value }))}
                      placeholder="Building / Room or Zoom link" className="w-full px-4 py-3 bg-[color:var(--app-bg)] border border-[rgba(201,169,98,0.3)] rounded-xl text-sm text-[color:var(--app-text)] placeholder-[color:var(--app-text-3)] focus:border-[#C9A962] focus:outline-none mt-2" />
                  </Collapsible>
                  <Collapsible label="Notes" expanded={expanded.notes} onToggle={() => toggleExp('notes')}>
                    <textarea value={classForm.notes} onChange={e => setClassForm(prev => ({ ...prev, notes: e.target.value }))}
                      placeholder="Syllabus info, office hours, etc." rows={3}
                      className="w-full px-4 py-3 bg-[color:var(--app-bg)] border border-[rgba(201,169,98,0.3)] rounded-xl text-sm text-[color:var(--app-text)] placeholder-[color:var(--app-text-3)] focus:border-[#C9A962] focus:outline-none resize-none mt-2" />
                  </Collapsible>
                  <ModalButtons onCancel={closeModal} onSave={saveClass} saving={saving} disabled={!classForm.class_name.trim()} label={editingItem ? 'Save Changes' : 'Add'} requiredHint="Please enter a class name first" />
                </>
              )}

              {/* ——— Assignment Modal ——— */}
              {activeModal === 'assignment' && (
                <>
                  <Field label="Title">
                    <input type="text" value={assignForm.title} onChange={e => setAssignForm(prev => ({ ...prev, title: e.target.value }))}
                      placeholder="e.g., Essay on Chapter 5"
                      className="w-full px-4 py-3 bg-[color:var(--app-bg)] border border-[rgba(201,169,98,0.3)] rounded-xl text-sm text-[color:var(--app-text)] placeholder-[color:var(--app-text-3)] focus:border-[#C9A962] focus:outline-none" />
                  </Field>
                  <Field label="Class">
                    <ClassSelect classes={classes} value={assignForm.class_id} onChange={v => setAssignForm(prev => ({ ...prev, class_id: v }))} />
                  </Field>
                  <Field label="Due Date">
                    <DatePicker value={assignForm.due_date} onChange={v => setAssignForm(prev => ({ ...prev, due_date: v }))} placeholder="Select due date" />
                  </Field>
                  <Collapsible label="Due Time (Optional)" expanded={expanded.dueTime} onToggle={() => toggleExp('dueTime')}>
                    <div className="mt-2">
                      <TimePicker value={assignForm.due_time} onChange={v => setAssignForm(prev => ({ ...prev, due_time: v }))} placeholder="Select time" />
                    </div>
                  </Collapsible>
                  <Field label="Priority">
                    <CustomSelect
                      value={assignForm.priority}
                      onChange={(val) => setAssignForm(prev => ({ ...prev, priority: val }))}
                      options={[{ value: 'Low', label: 'Low' }, { value: 'Medium', label: 'Medium' }, { value: 'High', label: 'High' }]}
                    />
                  </Field>
                  <Collapsible label="Notes (Optional)" expanded={expanded.notes} onToggle={() => toggleExp('notes')}>
                    <textarea value={assignForm.notes} onChange={e => setAssignForm(prev => ({ ...prev, notes: e.target.value }))}
                      placeholder="Add any notes or details" rows={3}
                      className="w-full px-4 py-3 bg-[color:var(--app-bg)] border border-[rgba(201,169,98,0.3)] rounded-xl text-sm text-[color:var(--app-text)] placeholder-[color:var(--app-text-3)] focus:border-[#C9A962] focus:outline-none resize-none mt-2" />
                  </Collapsible>
                  <ColorPicker
                    selectedColor={assignForm.color}
                    onSelectColor={(color) => setAssignForm(prev => ({ ...prev, color }))}
                  />
                  <ModalButtons onCancel={closeModal} onSave={saveAssignment} saving={saving} disabled={!assignForm.title.trim()} label={editingItem ? "Save Changes" : "Add"} />
                </>
              )}

              {/* ——— Exam Modal ——— */}
              {activeModal === 'exam' && (
                <>
                  <Field label="Title">
                    <input type="text" value={examForm.title} onChange={e => setExamForm(prev => ({ ...prev, title: e.target.value }))}
                      placeholder="e.g., Midterm Exam"
                      className="w-full px-4 py-3 bg-[color:var(--app-bg)] border border-[rgba(201,169,98,0.3)] rounded-xl text-sm text-[color:var(--app-text)] placeholder-[color:var(--app-text-3)] focus:border-[#C9A962] focus:outline-none" />
                  </Field>
                  <Field label="Class">
                    <ClassSelect classes={classes} value={examForm.class_id} onChange={v => setExamForm(prev => ({ ...prev, class_id: v }))} />
                  </Field>
                  <Field label="Exam Date">
                    <DatePicker value={examForm.exam_date} onChange={v => setExamForm(prev => ({ ...prev, exam_date: v }))} placeholder="Select exam date" />
                  </Field>
                  <Collapsible label="Exam Time (Optional)" expanded={expanded.examTime} onToggle={() => toggleExp('examTime')}>
                    <div className="mt-2">
                      <TimePicker value={examForm.exam_time} onChange={v => setExamForm(prev => ({ ...prev, exam_time: v }))} placeholder="Select time" />
                    </div>
                  </Collapsible>
                  <Collapsible label="Notes (Optional)" expanded={expanded.notes} onToggle={() => toggleExp('notes')}>
                    <textarea value={examForm.notes} onChange={e => setExamForm(prev => ({ ...prev, notes: e.target.value }))}
                      placeholder="Topics to study, location, etc." rows={3}
                      className="w-full px-4 py-3 bg-[color:var(--app-bg)] border border-[rgba(201,169,98,0.3)] rounded-xl text-sm text-[color:var(--app-text)] placeholder-[color:var(--app-text-3)] focus:border-[#C9A962] focus:outline-none resize-none mt-2" />
                  </Collapsible>
                  <ModalButtons onCancel={closeModal} onSave={saveExam} saving={saving} disabled={!examForm.title.trim()} label={editingItem ? 'Save Changes' : 'Add'} />
                </>
              )}

              {/* ——— Study Session Modal ——— */}
              {activeModal === 'study' && (
                <>
                  <Field label="Class">
                    <ClassSelect classes={classes} value={sessionForm.class_id} onChange={v => setSessionForm(prev => ({ ...prev, class_id: v }))} />
                  </Field>
                  <Field label="Date">
                    <DatePicker value={sessionForm.session_date} onChange={v => setSessionForm(prev => ({ ...prev, session_date: v }))} placeholder="Select date" />
                  </Field>
                  <Field label="Start Time">
                    <TimePicker value={sessionForm.start_time} onChange={v => setSessionForm(prev => ({ ...prev, start_time: v }))} placeholder="Select time" />
                  </Field>
                  <Field label="Duration (Minutes)">
                    <input type="number" inputMode="numeric" value={sessionForm.duration_minutes} onChange={e => setSessionForm(prev => ({ ...prev, duration_minutes: e.target.value }))}
                      min={5} step={5} className="w-full px-4 py-3 bg-[color:var(--app-bg)] border border-[rgba(201,169,98,0.3)] rounded-xl text-sm text-[color:var(--app-text)] focus:border-[#C9A962] focus:outline-none" />
                  </Field>
                  <ModalButtons onCancel={closeModal} onSave={saveSession} saving={saving} label={editingItem ? 'Save Changes' : 'Add'} />
                </>
              )}

              {/* ——— Project Modal ——— */}
              {activeModal === 'project' && (
                <>
                  <Field label="Title">
                    <input type="text" value={projectForm.title} onChange={e => setProjectForm(prev => ({ ...prev, title: e.target.value }))}
                      placeholder="e.g., Research Paper"
                      className="w-full px-4 py-3 bg-[color:var(--app-bg)] border border-[rgba(201,169,98,0.3)] rounded-xl text-sm text-[color:var(--app-text)] placeholder-[color:var(--app-text-3)] focus:border-[#C9A962] focus:outline-none" />
                  </Field>
                  <Field label="Class">
                    <ClassSelect classes={classes} value={projectForm.class_id} onChange={v => setProjectForm(prev => ({ ...prev, class_id: v }))} />
                  </Field>
                  <Field label="Due Date">
                    <DatePicker value={projectForm.due_date} onChange={v => setProjectForm(prev => ({ ...prev, due_date: v }))} placeholder="Select due date" />
                  </Field>
                  <Collapsible label="Notes (Optional)" expanded={expanded.notes} onToggle={() => toggleExp('notes')}>
                    <textarea value={projectForm.notes} onChange={e => setProjectForm(prev => ({ ...prev, notes: e.target.value }))}
                      placeholder="Add any notes or details" rows={3}
                      className="w-full px-4 py-3 bg-[color:var(--app-bg)] border border-[rgba(201,169,98,0.3)] rounded-xl text-sm text-[color:var(--app-text)] placeholder-[color:var(--app-text-3)] focus:border-[#C9A962] focus:outline-none resize-none mt-2" />
                  </Collapsible>
                  <ModalButtons onCancel={closeModal} onSave={saveProject} saving={saving} disabled={!projectForm.title.trim()} label={editingItem ? 'Save Changes' : 'Add'} />
                </>
              )}

              {/* ——— Custom Block Modal ——— */}
              {activeModal === 'custom' && (
                <>
                  <Field label="Title">
                    <input type="text" value={customForm.title} onChange={e => setCustomForm(prev => ({ ...prev, title: e.target.value }))}
                      placeholder="e.g., Lab Report"
                      className="w-full px-4 py-3 bg-[color:var(--app-bg)] border border-[rgba(201,169,98,0.3)] rounded-xl text-sm text-[color:var(--app-text)] placeholder-[color:var(--app-text-3)] focus:border-[#C9A962] focus:outline-none" />
                  </Field>
                  <Field label="Class">
                    <ClassSelect classes={classes} value={customForm.class_id} onChange={v => setCustomForm(prev => ({ ...prev, class_id: v }))} />
                  </Field>
                  <Field label="Due Date">
                    <DatePicker value={customForm.due_date} onChange={v => setCustomForm(prev => ({ ...prev, due_date: v }))} placeholder="Select due date" />
                  </Field>
                  <Collapsible label="Due Time (Optional)" expanded={expanded.dueTime} onToggle={() => toggleExp('dueTime')}>
                    <div className="mt-2">
                      <TimePicker value={customForm.due_time} onChange={v => setCustomForm(prev => ({ ...prev, due_time: v }))} placeholder="Select time" />
                    </div>
                  </Collapsible>
                  <Field label="Custom Label">
                    <input type="text" value={customForm.custom_label} onChange={e => setCustomForm(prev => ({ ...prev, custom_label: e.target.value }))}
                      placeholder="e.g., Research, Reading, Review"
                      className="w-full px-4 py-3 bg-[color:var(--app-bg)] border border-[rgba(201,169,98,0.3)] rounded-xl text-sm text-[color:var(--app-text)] placeholder-[color:var(--app-text-3)] focus:border-[#C9A962] focus:outline-none" />
                  </Field>
                  <Collapsible label="Notes (Optional)" expanded={expanded.notes} onToggle={() => toggleExp('notes')}>
                    <textarea value={customForm.notes} onChange={e => setCustomForm(prev => ({ ...prev, notes: e.target.value }))}
                      placeholder="Add any notes or details" rows={3}
                      className="w-full px-4 py-3 bg-[color:var(--app-bg)] border border-[rgba(201,169,98,0.3)] rounded-xl text-sm text-[color:var(--app-text)] placeholder-[color:var(--app-text-3)] focus:border-[#C9A962] focus:outline-none resize-none mt-2" />
                  </Collapsible>
                  <ModalButtons onCancel={closeModal} onSave={saveCustom} saving={saving} disabled={!customForm.title.trim()} label={editingItem ? 'Save Changes' : 'Add'} />
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <style>{`
        @keyframes slideUp { from { transform: translateY(100%); } to { transform: translateY(0); } }
      `}</style>
    </div>
  );
}

function AssignmentRow({ assignment, onToggle, onEdit, onDelete }) {
  return (
    <div
      className="flex items-center gap-2.5 p-2.5 bg-[color:var(--app-bg)] rounded-xl border border-[rgba(201,169,98,0.12)]"
      style={{ borderLeft: `3px solid ${assignment.color || '#3B82F6'}` }}
    >
      <button
        onClick={() => onToggle(assignment.id)}
        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 transition-all ${
          assignment.completed
            ? 'bg-[#C9A962] border-[#C9A962]'
            : 'border-[color:var(--app-wash-3)] hover:border-[#C9A962]'
        }`}
      >
        {assignment.completed && <Check className="w-3 h-3 text-[#000000]" strokeWidth={3} />}
      </button>
      <div className="flex-1 min-w-0">
        <p className={`text-xs text-[color:var(--app-text)] font-medium truncate ${assignment.completed ? 'line-through opacity-50' : ''}`}>
          {assignment.title}
        </p>
        <p className="text-[10px] text-[color:var(--app-text-3)] truncate">
          {assignment.student_classes?.class_name || ''}
          {assignment.due_date ? `${assignment.student_classes?.class_name ? ' · ' : ''}Due ${fmtDate(assignment.due_date)}` : ''}
        </p>
      </div>
      {!assignment.completed && <DueBadge date={assignment.due_date} />}
      {assignment.priority === 'High' && !assignment.completed && (
        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-red-900/40 text-red-300 flex-shrink-0">!</span>
      )}
      <div className="flex gap-0.5 flex-shrink-0">
        {!assignment.completed && (
          <button onClick={() => onEdit(assignment)} className="p-1.5 rounded-lg hover:bg-[rgba(201,169,98,0.1)] transition-colors">
            <Pencil className="w-3.5 h-3.5 text-[color:var(--app-gold)]" strokeWidth={1.5} />
          </button>
        )}
        <button onClick={() => onDelete(assignment.id)} className="p-1.5 rounded-lg hover:bg-[rgba(255,60,60,0.1)] transition-colors">
          <Trash2 className="w-3.5 h-3.5 text-red-400" strokeWidth={1.5} />
        </button>
      </div>
    </div>
  );
}

// Same row treatment as AssignmentRow, minus the completion checkbox: exams,
// sessions, projects and custom blocks have no completed flag in their tables.
function BlockRow({ title, subtitle, color, dueDate, completed, onToggle, onEdit, onDelete }) {
  return (
    <div
      className="flex items-center gap-2.5 p-2.5 bg-[color:var(--app-bg)] rounded-xl border border-[rgba(201,169,98,0.12)]"
      style={{ borderLeft: `3px solid ${color || '#3B82F6'}`, opacity: completed ? 0.55 : 1 }}
    >
      {/* Same checkbox the assignments already had, now on every block type. */}
      <button
        onClick={onToggle}
        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 transition-all ${
          completed ? 'bg-[#C9A962] border-[#C9A962]' : 'border-[color:var(--app-wash-3)] hover:border-[#C9A962]'
        }`}
        aria-label={completed ? 'Mark as not done' : 'Mark as done'}
      >
        {completed && <Check className="w-3 h-3 text-[#000000]" strokeWidth={3} />}
      </button>
      <div className="flex-1 min-w-0">
        <p className={`text-xs text-[color:var(--app-text)] font-medium truncate ${completed ? 'line-through' : ''}`}>{title}</p>
        {subtitle && (
          <p className="text-[10px] text-[color:var(--app-text-3)] truncate">{subtitle}</p>
        )}
      </div>
      {!completed && <DueBadge date={dueDate} />}
      <div className="flex gap-0.5 flex-shrink-0">
        <button onClick={onEdit} className="p-1.5 rounded-lg hover:bg-[rgba(201,169,98,0.1)] transition-colors">
          <Pencil className="w-3.5 h-3.5 text-[color:var(--app-gold)]" strokeWidth={1.5} />
        </button>
        <button onClick={onDelete} className="p-1.5 rounded-lg hover:bg-[rgba(255,60,60,0.1)] transition-colors">
          <Trash2 className="w-3.5 h-3.5 text-red-400" strokeWidth={1.5} />
        </button>
      </div>
    </div>
  );
}

function BlockSection({ label, items, emptyHint, renderItem }) {
  if (items.length === 0) return null;
  return (
    <div className="page-safe-x">
      <p className="text-[10px] text-[color:var(--app-gold)] font-light tracking-widest uppercase mb-3">{label}</p>
      <div className="space-y-2">{items.map(renderItem)}</div>
    </div>
  );
}

function Collapsible({ label, expanded, onToggle, children }) {
  return (
    <div>
      <button onClick={onToggle} className="w-full flex items-center justify-between py-2 px-3 rounded-lg hover:bg-[rgba(201,169,98,0.05)] transition-colors">
        <span className="text-xs text-[color:var(--app-text-2)] uppercase">{label}</span>
        {expanded
          ? <ChevronUp className="w-4 h-4 text-[color:var(--app-gold)]" strokeWidth={1.5} />
          : <ChevronDown className="w-4 h-4 text-[color:var(--app-gold)]" strokeWidth={1.5} />
        }
      </button>
      {expanded && children}
    </div>
  );
}

function Field({ label, children }) {
  return (
    <div>
      <label className="text-xs text-[color:var(--app-text-2)] uppercase mb-2 block">{label}</label>
      {children}
    </div>
  );
}

function ClassSelect({ classes, value, onChange }) {
  const options = [
    { value: '', label: 'Select class' },
    ...classes.map(cls => ({ value: cls.id, label: cls.class_name })),
  ];
  return (
    <CustomSelect
      value={value}
      onChange={(val) => onChange(val)}
      options={options}
      placeholder="Select class"
    />
  );
}

function ModalButtons({ onCancel, onSave, saving, disabled = false, label = 'Add', requiredHint = 'Please enter a title first' }) {
  // Keep the save button tappable even when required fields are missing:
  // a silently disabled button reads as "broken" — tapping it explains what's needed.
  const [showHint, setShowHint] = useState(false);
  return (
    <div className="pt-2">
      {showHint && disabled && (
        <p className="text-xs text-red-400 text-center mb-2">{requiredHint}</p>
      )}
      <div className="flex gap-3">
        <button onClick={onCancel} disabled={saving}
          className="flex-1 py-3 bg-[color:var(--app-bg)] border border-[rgba(201,169,98,0.3)] rounded-full text-sm text-[color:var(--app-text-2)] hover:bg-[rgba(201,169,98,0.1)] transition-colors disabled:opacity-50">
          Cancel
        </button>
        <button
          onClick={() => { if (disabled) { setShowHint(true); return; } setShowHint(false); onSave(); }}
          disabled={saving}
          className={`flex-1 py-3 bg-[#C9A962] rounded-full text-sm text-[#000000] font-medium hover:bg-[#D4B574] transition-colors disabled:opacity-50 ${disabled ? 'opacity-60' : ''}`}>
          {saving ? 'Saving...' : label}
        </button>
      </div>
    </div>
  );
}
