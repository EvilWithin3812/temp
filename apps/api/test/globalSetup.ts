import { migrate } from '../src/db/migrate';
import { testEnv } from './env';

export default async function setup(): Promise<void> {
  await migrate(testEnv.databaseUrl);
}
