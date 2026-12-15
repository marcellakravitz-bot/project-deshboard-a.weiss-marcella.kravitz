-- =============================================================================
--  סיכומי פגישה / ריג'קטים — 15.12.2026 · rejects build 25
--  Sub-lists (תתי-רשימות), optional: e.g. a list "סיכום תיעוד מצב קיים" holding
--  "קומה 6", "קומה 7", each with its own rows by area / room.
--  [{ "id": "s-…", "name": "קומה 6" }] in their order; each row in "rows" says
--  which one it belongs to in its own "sub" field ("" — the general part).
--  A list with none ("[]") works exactly as before. Safe to run more than once.
-- =============================================================================
alter table public.rejects_lists add column if not exists subs jsonb not null default '[]'::jsonb;
