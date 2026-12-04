import '@testing-library/jest-dom/vitest';

import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

// The client refuses to guess the backend's URL, so the tests give it one.
// Nothing in src/ holds a URL (S-125 criterion 8).
vi.stubEnv('VITE_BACKEND_URL', 'http://backend.test');

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
