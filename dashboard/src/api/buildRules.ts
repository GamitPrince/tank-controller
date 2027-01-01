// What a finished build may not contain (S-204). vite.config.ts asks before it builds.

/**
 * Refuses a build with a fixed token. Vite copies every VITE_ setting into the
 * files, so everybody who opens the page could read the token and use it.
 */
export function assertBuildable(env: Partial<Record<string, string>>): void {
  if (env.VITE_API_TOKEN?.trim() || env.VITE_API_MODE?.trim() === 'http') {
    throw new Error(
      'VITE_API_TOKEN and VITE_API_MODE=http are for the development server only. ' +
        'Remove them from .env.local, or set them empty, before you build.',
    );
  }
}
