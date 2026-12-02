import { defineConfig } from '@playwright/test';

// Synthetic local matrix only. Hosted/operator and physical-device gates are
// recorded separately; do not silently include local-Supabase setup suites.
export default defineConfig({
  testDir: './e2e', workers: 1,
  testMatch: [
    'warm-up-awake', 'warm-up-chooser', 'warm-up-timer', 'warm-up-slow-practice', 'warm-up-technical', 'warm-up-public', 'warm-up-student',
    'catalog', 'public-practice', 'public-score', 'notation-descriptor', 'fingerings', 'student-fingerings',
    'teacher-fingerings', 'score-pages', 'notation-pilot', 'onboarding', 'teacher', 'teacher-notes',
  ].map(name => `**/${name}.spec.js`),
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' },
});
