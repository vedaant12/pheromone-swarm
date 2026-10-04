import { stopBackend } from './harness';

export default async function globalTeardown(): Promise<void> {
  await stopBackend();
}
