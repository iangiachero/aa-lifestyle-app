-- The assignment form has a colour picker, but no migration ever added the
-- column. The app now saves the assignment without its colour when the column is
-- missing; with it, the colour is kept too. Safe to run more than once.
ALTER TABLE student_assignments ADD COLUMN IF NOT EXISTS color text;
