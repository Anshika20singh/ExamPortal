const AppError = require('../utils/AppError');

const FORBIDDEN_SCORE_FIELDS = [
  'score',
  'obtainedMarks',
  'totalMarks',
  'percentage',
  'marks',
  'marksAwarded',
  'isCorrect',
  'correctCount',
  'incorrectCount',
  'unansweredCount',
  'totalQuestions',
  'attemptedCount',
  'resultStatus',
  'status',
  'submissionType',
  'answers',
  'student',
  'exam',
  'submittedAt',
  'feedback',
  'reviewHistory',
  'evaluatedBy',
  'publishedBy',
];

/**
 * Validates submission requests and rejects any client-supplied score/marks fields.
 */
const validateSubmitExam = (req, res, next) => {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    for (const field of FORBIDDEN_SCORE_FIELDS) {
      if (req.body[field] !== undefined) {
        return next(
          new AppError(
            'Marks and scores are calculated by the server and cannot be supplied by the client',
            400
          )
        );
      }
    }
  }

  const attemptId =
    req.params.attemptId ||
    (req.body && (req.body.attemptId || req.body.attempt));

  if (typeof attemptId !== 'string' || attemptId.trim().length === 0) {
    return next(
      new AppError('Validation failed', 400, [
        { field: 'attemptId', message: 'Attempt ID is required' },
      ])
    );
  }

  return next();
};

module.exports = {
  validateSubmitExam,
};
