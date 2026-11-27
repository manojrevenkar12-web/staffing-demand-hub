import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';

const Business = z.object({
  cutoffHours: z.number().positive(),
  lateCancelBillableHours: z.number().nonnegative(),
  timesheetToleranceMinutes: z.number().nonnegative(),
  rateCards: z.record(z.string(), z.number().int().positive()),
  intake: z.object({ autoConfirmMinConfidence: z.number().min(0).max(1), manualEntryMinutes: z.number(), reviewMinutes: z.number() }),
  ops: z.object({ minutesPerCorrection: z.number(), minutesPerDispute: z.number(), timesheetResolutionMinutes: z.number() }),
});
export type Business = z.infer<typeof Business>;

/** The repository root, whether running from src (tests) or dist (build). */
export function repoRoot(start = __dirname): string {
  let dir = start;
  while (!existsSync(join(dir, 'config', 'business.json'))) {
    const up = dirname(dir);
    if (up === dir) throw new Error('config/business.json not found');
    dir = up;
  }
  return dir;
}

export function loadBusiness(path = join(repoRoot(), 'config', 'business.json')): Business {
  return Business.parse(JSON.parse(readFileSync(path, 'utf8')));
}
