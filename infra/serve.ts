import { startLab } from './lab.ts';

const lab = await startLab();
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void lab.close().catch(() => {
      console.error('Lab shutdown failed');
      process.exitCode = 1;
    });
  });
}
