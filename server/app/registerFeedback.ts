import type { DatabaseSync } from 'node:sqlite';
import type { Application, Request, Response } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import {
  createFeedbackRouter,
  createSqliteFeedbackRepository,
  initializeFeedbackRepository,
} from '../modules/feedback/public.js';
import { getTrustedClientIp } from '../networkBoundary.js';

type RegisterFeedbackDependencies = {
  app: Application;
  getDatabase: () => DatabaseSync;
  setPrivateNoStore: (response: Response) => void;
  /** Runs the daily prune of old feedback rows (off where background jobs are off). */
  backgroundJobs: boolean;
};

/** A player sends feedback occasionally: 10 an hour from one address. The address is never stored. */
export function registerFeedbackRateLimit(app: Application): void {
  app.post('/api/v1/feedback', rateLimit({
    windowMs: 60 * 60_000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (request: Request) => ipKeyGenerator(getTrustedClientIp(request) || 'unknown'),
    message: { error: { code: 'RATE_LIMITED', message: 'Too many feedback submissions; try again later' } },
  }));
}

/** Player feedback from the Hearthpulse desktop app (docs/specs/feedback.md). */
export function registerFeedback(dependencies: RegisterFeedbackDependencies): void {
  initializeFeedbackRepository(dependencies.getDatabase);
  const repository = createSqliteFeedbackRepository(dependencies.getDatabase);
  dependencies.app.use('/api', createFeedbackRouter({ repository, setPrivateNoStore: dependencies.setPrivateNoStore }));
  if (dependencies.backgroundJobs) {
    const prune = () => {
      try {
        repository.prune(Date.now());
      } catch (error) {
        console.warn('[feedback] Prune failed:', (error as Error)?.message ?? error);
      }
    };
    setTimeout(prune, 60_000).unref();
    setInterval(prune, 24 * 60 * 60_000).unref();
  }
}
