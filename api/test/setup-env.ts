import { useTestEnvironment } from './test-env';

// Runs before every e2e test file (jest "setupFiles").
useTestEnvironment();
// Keep shared counters out of unrelated suites. The rate-limit suite opts in.
process.env.THROTTLE_ENABLED = 'false';
process.env.CACHE_ENABLED = 'true';
process.env.WAITING_ROOM_ENABLED = 'false';
