export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startTrackerUserSync } = await import('./src/lib/tracker-user-sync');
    startTrackerUserSync();
  }
}
