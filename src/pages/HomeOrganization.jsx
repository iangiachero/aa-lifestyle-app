import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { Plus, ChevronLeft, ChevronRight, Home } from 'lucide-react';
import { motion } from 'framer-motion';
import CreateModal from './homeorganization/components/Create';
import ViewCategoryModal from './homeorganization/components/ViewCategoryModal';
import { homeOrgImages, homeOrgImagesById } from '../data/homeOrgImages';
import { seedHomeOrg } from '../lib/seedHomeOrg';
import { optimisticItems } from '../lib/optimisticItems';
import { DEFAULT_CATEGORY_IMAGE } from '../data/homeOrgImages';

const CATEGORY_META = {
  'daily-reset-adhd':          { name: 'Daily Reset (ADHD Quick Wins)',  color: '#F59E0B' },
  'weekly-cleaning':           { name: 'Weekly Cleaning',                color: '#3B82F6' },
  'monthly-deep-clean':        { name: 'Monthly Deep Clean',             color: '#EF4444' },
  'seasonal-reset':            { name: 'Seasonal Reset',                 color: '#10B981' },
  'kitchen-organization':      { name: 'Kitchen Organization',           color: '#F59E0B' },
  'pantry-organization':       { name: 'Pantry Organization',            color: '#8B5CF6' },
  'refrigerator-freezer':      { name: 'Refrigerator & Freezer',         color: '#06B6D4' },
  'bedroom-organization':      { name: 'Bedroom Organization',           color: '#EC4899' },
  'closet-organization':       { name: 'Closet Organization',            color: '#3B82F6' },
  'bathroom-organization':     { name: 'Bathroom Organization',          color: '#14B8A6' },
  'linen-closet':              { name: 'Linen Closet',                   color: '#A855F7' },
  'laundry-room':              { name: 'Laundry Room',                   color: '#0EA5E9' },
  'living-room-common-areas':  { name: 'Living Room / Common Areas',     color: '#F97316' },
  'entryway-mudroom':          { name: 'Entryway / Mudroom',             color: '#84CC16' },
  'home-office-desk':          { name: 'Home Office / Desk',             color: '#6366F1' },
  'storage-areas':             { name: 'Storage Areas',                  color: '#78716C' },
  'garage':                    { name: 'Garage',                         color: '#0D9488' },
  'under-bed-hidden-storage':  { name: 'Under-Bed / Hidden Storage',     color: '#E11D48' },
  'digital-home-organization': { name: 'Digital Home Organization',      color: '#6366F1' },
  'decluttering-donation-prep':{ name: 'Decluttering & Donation Prep',   color: '#10B981' },
  'moving-reset-checklist':    { name: 'Moving / Reset Checklist',       color: '#F59E0B' },
};

const CATEGORY_ORDER = Object.keys(CATEGORY_META);

// "All" is the curated set, "Mine" the user's own — mirroring Checklists, where
// the two never share a tab.
const HOME_ORG_TABS = ['All', 'Mine'];


// A missing image leaves a plain tile rather than a broken-image glyph.
function CategoryThumb({ section }) {
  const [failed, setFailed] = useState(false);
  const showImage = section.image_url && !failed;
  return (
    <div
      className="w-16 h-16 rounded-lg overflow-hidden flex-shrink-0 flex items-center justify-center"
      style={{ backgroundColor: 'var(--app-bg)', border: '1px solid rgba(201,169,98,0.15)' }}
    >
      {showImage && (
        <img src={section.image_url} alt={section.title} loading="lazy" decoding="async"
          className="w-full h-full object-cover" onError={() => setFailed(true)} />
      )}
    </div>
  );
}

export default function HomeOrganization() {
  const navigate = useNavigate();
  const [showCreate, setShowCreate] = useState(false);
  const [createDefaultSection, setCreateDefaultSection] = useState('daily-reset-adhd');
  const [viewingCategoryId, setViewingCategoryId] = useState(null);
  // Same two-tab split the Checklists page uses: the curated set never mixes
  // with the user's own categories.
  const [activeTab, setActiveTab] = useState('All');
  const queryClient = useQueryClient();

  const seeded = useRef(false);

  const { data: orgTasks = [], isSuccess: tasksLoaded } = useQuery({
    queryKey: ['organizationTasks'],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return [];
      const { data, error } = await supabase
        .from('organization_tasks')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return data || [];
    },
  });

  // User-created categories. Returns [] if the table hasn't been migrated yet,
  // so the curated section keeps working instead of the page erroring out.
  const { data: customCategories = [] } = useQuery({
    queryKey: ['homeOrgCategories'],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return [];
      const { data, error } = await supabase
        .from('home_org_categories')
        .select('*')
        .eq('user_id', user.id)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true });
      if (error?.code === 'PGRST205' || error?.code === '42P01') {
        console.warn('[HomeOrganization] home_org_categories unavailable:', error.message);
        return [];
      }
      if (error) throw error;
      return data || [];
    },
    retry: false,
  });

  useEffect(() => {
    // Only after a real answer: a list that failed to load looks empty as well.
    if (seeded.current || !tasksLoaded) return;
    const uniqueSections = new Set(orgTasks.map(t => t.section));
    if (uniqueSections.size < 10 && orgTasks.length < 100) {
      seeded.current = true;
      (async () => {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          await seedHomeOrg(user.id);
          queryClient.invalidateQueries({ queryKey: ['organizationTasks'] });
        }
      })();
    }
  }, [orgTasks, tasksLoaded, queryClient]);

  const createTaskMutation = useMutation({
    mutationFn: async (taskData) => {
      const { data: { user } } = await supabase.auth.getUser();
      const { data, error } = await supabase
        .from('organization_tasks')
        .insert({ ...taskData, user_id: user.id })
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['organizationTasks'] }),
    // Offline it would wait without a word, with the field already empty.
    networkMode: 'always',
    // 23505: titles are unique inside a section.
    onError: (e, { title }) => window.alert(e?.code === '23505'
      ? `"${title}" is already in the section.`
      : `Could not add "${title}". Please check your connection and try again.`),
  });

  const [taskChanges] = useState(() => optimisticItems(queryClient, ['organizationTasks']));

  const updateTaskMutation = useMutation({
    mutationFn: async ({ id, updates }) => {
      const { data, error } = await supabase
        .from('organization_tasks')
        .update({ ...updates, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onMutate: ({ id, updates }) => taskChanges.show(id, updates),
    onSuccess: (task) => taskChanges.done(task.id, task),
    onError: (e, { id, updates }) => {
      taskChanges.done(id);
      window.alert(e?.code === '23505'
        ? `"${updates.title}" is already in the section.`
        : 'Could not save the change. Please check your connection and try again.');
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['organizationTasks'] }),
  });

  const deleteTaskMutation = useMutation({
    mutationFn: async (id) => {
      const { error } = await supabase
        .from('organization_tasks')
        .delete()
        .eq('id', id);
      if (error) throw error;
      return id;
    },
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ['organizationTasks'] });
      const previous = queryClient.getQueryData(['organizationTasks']);
      queryClient.setQueryData(['organizationTasks'], (old = []) => old.filter(t => t.id !== id));
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(['organizationTasks'], ctx.previous);
      window.alert('Could not delete the item. Please check your connection and try again.');
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['organizationTasks'] }),
  });

  /* ── custom categories ── */

  const createCategoryMutation = useMutation({
    mutationFn: async ({ name, image_url, color_tag, items }) => {
      const { data: { user } } = await supabase.auth.getUser();
      const base = { user_id: user.id, name, color_tag, sort_order: customCategories.length };

      let { data: category, error } = await supabase
        .from('home_org_categories')
        .insert({ ...base, image_url })
        .select()
        .single();
      // Same guard MealPlanning uses for custom recipes: if image_url hasn't been
      // migrated yet, save the category without the photo rather than failing.
      if (error && (error.code === 'PGRST204' || /image_url/.test(error.message || ''))) {
        ({ data: category, error } = await supabase
          .from('home_org_categories').insert(base).select().single());
      }
      if (error) throw error;

      // The category id doubles as the tasks' section slug.
      // Without repeats: titles are unique per section, and one repeat refused them all.
      const rows = [...new Set((items || []).filter(Boolean))].map(title => ({
        user_id: user.id, title, color_tag, section: category.id, sub_tasks: [], is_curated: false,
      }));
      if (rows.length) {
        const { error: itemsError } = await supabase.from('organization_tasks').insert(rows);
        if (itemsError) throw itemsError;
      }
      return category;
    },
    // Settled, not success: the category exists even if adding its items failed.
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['homeOrgCategories'] });
      queryClient.invalidateQueries({ queryKey: ['organizationTasks'] });
    },
    onSuccess: (category) => {
      // Switch to "Mine" too: closing the new category from the curated tab
      // would otherwise leave it out of sight and read as nothing happening.
      setActiveTab('Mine');
      // Jump straight into the new category so it's obvious it was created.
      if (category?.id) setViewingCategoryId(category.id);
    },
    onError: (e) => {
      // Distinguish "table not migrated yet" (PGRST205) from "table exists but
      // RLS policies were never applied" (42501) — they need different fixes.
      const code = e?.code || '';
      if (code === 'PGRST205' || /schema cache/i.test(e?.message || '')) {
        window.alert('Custom categories need the home_org_categories table. Run the latest Supabase migration, then try again.');
      } else if (code === '42501' || /row-level security/i.test(e?.message || '')) {
        window.alert('The home_org_categories table exists but its row-level security policies are missing. Run the policy statements from the latest migration, then try again.');
      } else {
        window.alert(`Could not create the category: ${e?.message || 'unknown error'}`);
      }
    },
  });

  const updateCategoryMutation = useMutation({
    mutationFn: async ({ id, updates }) => {
      const { error } = await supabase
        .from('home_org_categories')
        .update({ ...updates, updated_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw error;
    },
    onMutate: async ({ id, updates }) => {
      await queryClient.cancelQueries({ queryKey: ['homeOrgCategories'] });
      const previous = queryClient.getQueryData(['homeOrgCategories']);
      queryClient.setQueryData(['homeOrgCategories'], (old = []) =>
        old.map(c => c.id === id ? { ...c, ...updates } : c));
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(['homeOrgCategories'], ctx.previous);
      window.alert('Could not save the change. Please check your connection and try again.');
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['homeOrgCategories'] }),
  });

  const deleteCategoryMutation = useMutation({
    mutationFn: async (id) => {
      // Tasks reference the category by slug, not by FK, so clear them first.
      const { error: tasksError } = await supabase
        .from('organization_tasks').delete().eq('section', id);
      if (tasksError) throw tasksError;
      const { error } = await supabase.from('home_org_categories').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      setViewingCategoryId(null);
      queryClient.invalidateQueries({ queryKey: ['homeOrgCategories'] });
      queryClient.invalidateQueries({ queryKey: ['organizationTasks'] });
    },
    onError: () => window.alert('Could not delete the category. Please check your connection and try again.'),
  });

  const handleCreate = ({ icon, title, section, sub_tasks, color_tag }) => {
    createTaskMutation.mutate({ icon, title, section, sub_tasks, color_tag, is_curated: false }, {
      // Open the section it went into: from the page nothing seemed to happen.
      onSuccess: () => setViewingCategoryId(section),
    });
  };

  const handleToggleComplete = (task) => {
    updateTaskMutation.mutate({
      id: task.id,
      updates: {
        completed: !task.completed,
        last_completed: !task.completed ? new Date().toISOString().split('T')[0] : task.last_completed,
      },
    });
  };

  const handleDelete = (task) => {
    if (window.confirm(`Delete "${task.title}"?`)) deleteTaskMutation.mutate(task.id);
  };

  const tasksBySection = useMemo(() => {
    return orgTasks.reduce((acc, task) => {
      const key = task.section;
      if (!acc[key]) acc[key] = [];
      const meta = CATEGORY_META[key];
      if (meta && task.title === meta.name) return acc;
      acc[key].push(task);
      return acc;
    }, {});
  }, [orgTasks]);

  const customIds = useMemo(() => new Set(customCategories.map(c => c.id)), [customCategories]);

  // Only the 21 curated bars, then the user's own categories underneath — the
  // section reads as curated-by-default, the way Checklists does.
  //
  // Sections from an older version of the app ('daily', 'kitchen', 'living', …)
  // used to be listed too. They rendered as extra bars named after their slug
  // and sat next to the real ones — "Kitchen" beside "Kitchen Organization" —
  // which read as duplicates. They are hidden here rather than deleted, so the
  // rows stay in the database and nothing is lost.
  const curatedSections = useMemo(() => {
    const withTasks = new Set(Object.keys(tasksBySection));
    const ordered = CATEGORY_ORDER.filter(id => withTasks.has(id));
    return ordered.map(sectionId => {
      const meta = CATEGORY_META[sectionId];
      return {
        id: sectionId,
        title: meta.name,
        color_tag: meta.color,
        image_url: homeOrgImagesById[sectionId] || homeOrgImages[meta.name] || null,
        isCustom: false,
      };
    });
  }, [tasksBySection]);

  // The icon picker was dropped in favour of photos: a user's own image if they
  // uploaded one, the shared default artwork otherwise.
  const customSections = useMemo(() => customCategories.map(cat => ({
    id: cat.id,
    title: cat.name,
    color_tag: cat.color_tag || '#C9A962',
    image_url: cat.image_url || DEFAULT_CATEGORY_IMAGE,
    isCustom: true,
  })), [customCategories]);

  const visibleSections = useMemo(
    () => (activeTab === 'Mine' ? customSections : curatedSections),
    [activeTab, curatedSections, customSections]
  );

  const viewingCategory = useMemo(
    () => [...curatedSections, ...customSections].find(s => s.id === viewingCategoryId) || null,
    [curatedSections, customSections, viewingCategoryId]
  );

  const renderCard = (section, idx) => {
    const sectionTasks = tasksBySection[section.id] || [];
    const completed = sectionTasks.filter(t => t.completed).length;
    const total = sectionTasks.length;

    return (
      <motion.div
        key={section.id}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: Math.min(idx, 12) * 0.03 }}
        onClick={() => setViewingCategoryId(section.id)}
        className="flex items-center gap-4 p-4 rounded-xl cursor-pointer hover:opacity-90 active:scale-[0.99] transition-all duration-200"
        style={{ backgroundColor: 'var(--app-bg)', border: '1px solid rgba(201,169,98,0.2)' }}
      >
        <CategoryThumb section={section} />

        <div className="flex-1 min-w-0">
          <h3
            className="text-[color:var(--app-gold)] font-light text-base leading-snug mb-1 truncate"
            style={{ fontFamily: 'Cormorant Garamond, serif' }}
          >
            {section.title}
          </h3>
          <p className="text-[color:var(--app-wash-3)] text-sm">{completed}/{total} completed</p>
        </div>

        <ChevronRight className="w-5 h-5 text-[color:var(--app-gold)] opacity-40 flex-shrink-0" />
      </motion.div>
    );
  };

  return (
    <div className="w-full min-h-screen bg-[color:var(--app-bg)] overflow-hidden">
      <div className="min-h-screen" style={{ paddingBottom: 'calc(8rem + env(safe-area-inset-bottom, 0px))' }}>
        <div className="relative border-b-2 border-[rgba(201,169,98,0.25)] page-safe-x py-6">
          <button
            onClick={() => navigate(-1)}
            className="absolute left-4 top-1/2 -translate-y-1/2 hover:opacity-70 transition-opacity"
          >
            <ChevronLeft className="w-6 h-6 text-[color:var(--app-gold)]" strokeWidth={1.5} />
          </button>
          <div className="w-full text-center">
            <h1 className="text-3xl text-[color:var(--app-gold)] font-light tracking-wide">Home Organization</h1>
          </div>
        </div>

        {/* Category filter tabs — same control as the Checklists page */}
        <div className="border-b border-[rgba(201,169,98,0.15)]">
          <div className="flex gap-1 px-4 py-3 overflow-x-auto scrollbar-hide"
            style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}>
            {HOME_ORG_TABS.map(tab => {
              const isActive = activeTab === tab;
              return (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className={`flex-shrink-0 px-4 py-1.5 rounded-full text-xs font-light transition-all duration-200 ${
                    isActive
                      ? 'text-[#000000] shadow-sm'
                      : 'text-[color:var(--app-text-2)] hover:text-[color:var(--app-text)] bg-[var(--app-wash-soft)] hover:bg-[color:var(--app-wash)]'
                  }`}
                  style={isActive ? { backgroundColor: '#C9A962' } : {}}
                >
                  {tab}
                </button>
              );
            })}
          </div>
        </div>

        <div className="px-4 pt-4 pb-24">
          {curatedSections.length === 0 && customSections.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-24 text-center">
              <Home className="w-16 h-16 text-[color:var(--app-gold)] opacity-30 mb-4" strokeWidth={1} />
              <p className="text-[color:var(--app-text-2)] font-light text-base mb-1">Setting up your home organization...</p>
              <p className="text-[color:var(--app-text-3)] text-sm font-light">Your 21 categories are being loaded</p>
            </div>
          ) : visibleSections.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-24 text-center">
              <Home className="w-16 h-16 text-[color:var(--app-gold)] opacity-30 mb-4" strokeWidth={1} />
              <p className="text-[color:var(--app-text-2)] font-light text-base mb-1">No categories of your own yet</p>
              <p className="text-[color:var(--app-text-3)] text-sm font-light">Tap the + button to create a category</p>
            </div>
          ) : (
            <div className="space-y-3">
              {visibleSections.map(renderCard)}
            </div>
          )}
        </div>
      </div>

      <button
        onClick={() => { setCreateDefaultSection('daily-reset-adhd'); setShowCreate(true); }}
        className="fixed right-6 w-14 h-14 bg-gradient-to-br from-[#D4B978] to-[#C9A962] rounded-full shadow-[0_0_12px_rgba(201,169,98,0.3),0_4px_10px_rgba(0,0,0,0.25)] hover:shadow-[0_0_16px_rgba(201,169,98,0.4),0_4px_12px_rgba(0,0,0,0.3)] flex items-center justify-center transition-all hover:scale-105 z-[35]"
        style={{ bottom: 'calc(7.5rem + env(safe-area-inset-bottom, 0px))' }}
      >
        <Plus className="w-6 h-6 text-white" strokeWidth={2} />
      </button>

      <CreateModal
        visible={showCreate}
        onClose={() => setShowCreate(false)}
        onAdd={handleCreate}
        onAddCategory={(payload) => createCategoryMutation.mutate(payload)}
        defaultSection={createDefaultSection}
        customCategories={customCategories}
      />

      <ViewCategoryModal
        visible={!!viewingCategory}
        onClose={() => setViewingCategoryId(null)}
        section={viewingCategory}
        tasks={viewingCategory ? (tasksBySection[viewingCategory.id] || []) : []}
        onToggleComplete={handleToggleComplete}
        onDelete={handleDelete}
        onRenameTask={(task, title) => updateTaskMutation.mutate({ id: task.id, updates: { title } })}
        onRenameCategory={(id, name) => updateCategoryMutation.mutate({ id, updates: { name } })}
        onChangeCategoryImage={(id, image_url) => updateCategoryMutation.mutate({ id, updates: { image_url } })}
        onDeleteCategory={(id) => deleteCategoryMutation.mutate(id)}
        // The promise lets the sheet keep the text if saving fails.
        onCreateTask={({ title, color_tag, section }) => createTaskMutation.mutateAsync({
          title,
          section,
          sub_tasks: [],
          color_tag,
          is_curated: false,
        })}
      />
    </div>
  );
}
