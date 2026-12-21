import { Router, type Response } from 'express';
import { FEEDBACK_MAX_BYTES, readFeedback } from './report.js';
import type { FeedbackRepository } from './repository.js';

type FeedbackRouterDependencies = {
  repository: FeedbackRepository;
  setPrivateNoStore: (response: Response) => void;
  now?: () => number;
};

const apiError = (code: string, message: string) => ({ error: { code, message } });

/**
 * `POST /v1/feedback`: player feedback sent from the Hearthpulse desktop app. No sign-in and no cookie needed;
 * idempotent by client-generated UUID v4 (201 when stored, 200 on resend).
 */
export function createFeedbackRouter(dependencies: FeedbackRouterDependencies): Router {
  const router = Router();
  const now = dependencies.now ?? Date.now;

  router.post('/v1/feedback', (request, response) => {
    dependencies.setPrivateNoStore(response);
    const contentLength = Number(request.headers['content-length'] ?? 0);
    if ((Number.isFinite(contentLength) && contentLength > FEEDBACK_MAX_BYTES)
      || Buffer.byteLength(JSON.stringify(request.body ?? null), 'utf8') > FEEDBACK_MAX_BYTES) {
      return response.status(413).json(apiError('TOO_LARGE', 'Feedback is at most 64 KB'));
    }
    const feedback = readFeedback(request.body);
    if (!feedback) {
      return response.status(400).json(apiError('INVALID_FEEDBACK', 'Not a Hearthpulse feedback report'));
    }
    const stored = dependencies.repository.store(feedback, now());
    return response.status(stored ? 201 : 200).json({ data: { id: feedback.id } });
  });

  return router;
}
