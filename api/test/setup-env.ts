import { useTestEnvironment } from './test-env';

// Runs before every e2e test file (jest "setupFiles").
useTestEnvironment();
process.env.WAITING_ROOM_ENABLED = 'false';
