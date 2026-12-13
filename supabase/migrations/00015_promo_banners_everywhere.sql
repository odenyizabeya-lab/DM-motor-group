-- ============================================================================
-- MIGRATION 15 - Promotional banners on every page (targeting + video)
-- File: 00015_promo_banners_everywhere.sql
--
-- Run in the Supabase SQL editor (same as previous migrations). Idempotent.
-- Adds optional page targeting and an optional promotional video URL to
-- the existing banners table. Existing banners keep working ('all' pages).
-- ============================================================================

alter table public.banners add column if not exists pages text not null default 'all';
alter table public.banners add column if not exists video_url text not null default '';
