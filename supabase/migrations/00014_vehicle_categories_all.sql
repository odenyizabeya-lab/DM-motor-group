-- ============================================================================
-- MIGRATION 14 - Expand vehicle categories to cover every vehicle type
-- File: 00014_vehicle_categories_all.sql
--
-- Run in the Supabase SQL editor (same as previous migrations). Idempotent.
--
-- The admin dashboard now supports motorcycles, heavy-duty trucks,
-- trailers, vans/minibuses, buses/coaches, commercial vehicles, classic &
-- vintage vehicles and other vehicle types in addition to the original
-- car categories. The old vehicles_category_check constraint only allowed
-- the original list, so inserts with the new categories fail with:
--   "new row for relation vehicles violates check constraint
--    vehicles_category_check"
-- This migration widens the allowed list. Existing rows are untouched.
-- ============================================================================

alter table public.vehicles drop constraint if exists vehicles_category_check;
alter table public.vehicles add constraint vehicles_category_check
  check (category in (
    'sedan', 'suv', 'sports', 'luxury', 'electric', 'truck', 'family', 'commercial',
    'motorcycle', 'heavy-truck', 'trailer', 'van', 'bus', 'classic', 'other'
  ));
