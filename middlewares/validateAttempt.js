const AppError = require('../utils/AppError');

const FORBIDDEN_ANSWER_FIELDS = [
  'marks',
  'marksAwarded',
  'isCorrect',
  'score',
  'obtainedMarks',
  'correctAnswer',
];

const ensureJsonObject = (req, next) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    next(new AppError('Request body must be a JSON object', 400));
    return false;
  }
  return true;
};

/**
 * Validates payload for starting an exam attempt.
 */
const validateStartAttempt = (req, res, next) => {
  if (!ensureJsonObject(req, next)) return;

  const examId = req.body.examId || req.body.exam;
  if (typeof examId !== 'string' || examId.trim().length === 0) {
    return next(
      new AppError('Validation failed', 400, [
        { field: 'examId', message: 'Exam ID is required' },
      ])
    );
  }

  return next();
};

/**
 * Validates payload for saving answers during an active exam attempt.
 * Supports either `{ questionId, selectedOption }` or `{ answers: [...] }`.
 */
const validateSaveAnswers = (req, res, next) => {
  if (!ensureJsonObject(req, next)) return;

  for (const field of FORBIDDEN_ANSWER_FIELDS) {
    if (req.body[field] !== undefined) {
      return next(
        new AppError(
          `Field '${field}' cannot be supplied by the client`,
          400
        )
      );
    }
  }

  let entries;
  if (req.body.answers !== undefined) {
    if (!Array.isArray(req.body.answers) || req.body.answers.length === 0) {
      return next(
        new AppError('Validation failed', 400, [
          {
            field: 'answers',
            message: 'Answers must be a non-empty array of answer entries',
          },
        ])
      );
    }
    entries = req.body.answers;
  } else {
    entries = [
      {
        questionId: req.body.questionId,
        selectedOption: req.body.selectedOption,
      },
    ];
  }

  const errors = [];
  const seenQuestionIds = new Set();

  entries.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push({
        field: `answers[${index}]`,
        message: 'Each answer entry must be an object',
      });
      return;
    }

    for (const field of FORBIDDEN_ANSWER_FIELDS) {
      if (entry[field] !== undefined) {
        errors.push({
          field: `answers[${index}].${field}`,
          message: `Field '${field}' cannot be supplied by the client`,
        });
      }
    }

    if (typeof entry.questionId !== 'string' || entry.questionId.trim().length === 0) {
      errors.push({
        field: `answers[${index}].questionId`,
        message: 'Question ID is required',
      });
    } else if (seenQuestionIds.has(entry.questionId.trim())) {
      errors.push({
        field: `answers[${index}].questionId`,
        message: 'Duplicate questionId in the same request is not allowed',
      });
    } else {
      seenQuestionIds.add(entry.questionId.trim());
    }

    if (
      entry.selectedOption !== null &&
      entry.selectedOption !== undefined &&
      (typeof entry.selectedOption !== 'string' ||
        entry.selectedOption.trim().length === 0)
    ) {
      errors.push({
        field: `answers[${index}].selectedOption`,
        message: 'Selected option must be a non-empty string or null',
      });
    }
  });

  if (errors.length > 0) {
    return next(new AppError('Validation failed', 400, errors));
  }

  return next();
};

module.exports = {
  validateStartAttempt,
  validateSaveAnswers,
};
