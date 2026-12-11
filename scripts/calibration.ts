import { constants } from 'node:fs';
import { open } from 'node:fs/promises';

import {
  adjudicationPacket,
  calibrate,
  prepareCalibration,
  reviewerPacket,
} from '../evals/calibration.ts';

const maxInputBytes = 4 * 1024 * 1024;

async function readInput(path: string): Promise<unknown> {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > maxInputBytes) throw new Error('calibration-input-size');
    const buffer = Buffer.alloc(maxInputBytes + 1);
    let count = 0;
    while (count < buffer.length) {
      const { bytesRead } = await file.read(buffer, count, buffer.length - count, count);
      if (bytesRead === 0) break;
      count += bytesRead;
    }
    if (count > maxInputBytes || count !== stat.size) throw new Error('calibration-input-size');
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, count)));
  } finally {
    await file.close();
  }
}

try {
  const [command, path, reviewer, ...extra] = process.argv.slice(2);
  if (!path || extra.length) throw new Error('calibration-usage');
  const input = await readInput(path);
  let result: unknown;
  if (command === 'prepare' && reviewer === undefined) result = prepareCalibration(input);
  else if (command === 'packet' && (reviewer === '1' || reviewer === '2'))
    result = reviewerPacket(input, reviewer === '1' ? 1 : 2);
  else if (command === 'adjudicate' && reviewer === undefined) result = adjudicationPacket(input);
  else if (command === 'report' && reviewer === undefined) result = calibrate(input);
  else throw new Error('calibration-usage');
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  // A Zod or system error can contain private paths or values; never echo it.
  const code =
    error instanceof Error && /^calibration-[a-z-]+$/u.test(error.message)
      ? error.message
      : 'calibration-invalid-input';
  console.error(code);
  process.exitCode = 1;
}
