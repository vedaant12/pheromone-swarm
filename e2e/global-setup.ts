import { resetState, startBackend } from './harness';

export default async function globalSetup(): Promise<void> {
  resetState();
  await startBackend();
}
