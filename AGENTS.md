# AGENTS.md

This file provides guidance to Codex (claude.ai/code) when working with code in this repository.

## Project Overview

Saju-Prototype (사주 분석 - 운명 조율) is a React-based web application for traditional Korean Saju (사주/四柱) fortune reading analysis. It combines Four Pillars of Destiny calculations with OpenAI-powered interpretation and product recommendations based on elemental imbalances.

## Development Commands

```bash
npm install          # Install dependencies
npm run dev          # Start dev server (http://localhost:5173)
npm run build        # Production build to dist/
npm run preview      # Preview production build locally
```

## Environment Variables

Required in `.env` (see `.env.example` for template):
- `VITE_OPENAI_API_KEY` - Required for AI fortune interpretation
- `VITE_SUPABASE_URL` - Required for product database (Supabase Project URL)
- `VITE_SUPABASE_ANON_KEY` - Required for product database (Supabase anon public key)

### Setting up Supabase

1. Create a Supabase project at [supabase.com/dashboard](https://supabase.com/dashboard)
2. Go to **Settings > API** and copy:
   - **Project URL**: `https://your-project-id.supabase.co`
   - **anon public key**: Long string starting with `eyJhbGc...`
3. Create `.env` file in project root:
   ```env
   VITE_OPENAI_API_KEY=your_openai_key
   VITE_SUPABASE_URL=https://your-project-id.supabase.co
   VITE_SUPABASE_ANON_KEY=your_anon_key_here
   ```
4. Run SQL migration: `supabase/migrations/001_create_saju_products_table.sql` in Supabase SQL Editor
5. Migrate JSON products to Supabase: `node scripts/migrate-products-to-supabase.js`

## Architecture

### Data Flow
```
User Input (date, time, gender)
    ↓
sajuCalculations.js → Four Pillars + Five Elements analysis
    ↓
openai.js → GPT interpretation with age-context prompt
    ↓
App.jsx → Parse response (【Section】pattern) → Display
    ↓
ProductRecommendation.jsx → Show items for weak elements
```

### Key Modules

**src/utils/sajuCalculations.js** - Core Saju calculation logic:
- `getYearGanJi()`, `getMonthGanJi()`, `getDayGanJi()`, `getTimeGanJi()` - Four pillars
- `analyzeElements()` - Five elements (오행) distribution
- `calculateDaeun()` - 10-year fortune cycles
- Uses Feb 4 as Lichun (입춘) boundary for year calculation

**src/utils/openai.js** - OpenAI GPT-5 API integration with Korean Saju expert system prompt

**src/data/constants.js** - Saju constants:
- `CHEONGAN` (천간/10 heavenly stems): 갑을병정무기경신임계
- `JIJI` (지지/12 earthly branches): 자축인묘진사오미신유술해
- Element mappings for stems and branches

**src/data/ageGroups.js** - Age-specific fortune categories and prompt items (child/teen/adult/middle/senior)

**src/data/productService.js** - Product recommendations by element with Supabase integration:
  - Uses `saju_products` table when Supabase is configured
  - Falls back to JSON files when Supabase is not available
  - All database objects use `saju_` prefix (e.g., `saju_products` table)

**src/App.jsx** - Single-component app with three views (home/loading/report) controlled by `view` state

### Five Elements (오행)
- 목(wood), 화(fire), 토(earth), 금(metal), 수(water)
- Weak elements (<15%) trigger product recommendations
- Each element has associated colors, directions, and items in `elementInfo.js`

## Conventions

- AI response parsing uses `【Title】content` regex pattern
- Time input uses 12 two-hour intervals (자시, 축시, etc.) plus "모름" (unknown)
- Korean-English mixed naming: functions in English, domain terms in Korean comments
- Tailwind CSS via CDN with dark stone/amber theme
- Graceful fallback when Supabase isn't configured (dummy product data)
