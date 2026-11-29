const Exam = require('../models/Exam');
const Question = require('../models/Question');
const ExamAttempt = require('../models/ExamAttempt');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/apiResponse');
const { assertValidObjectId, assertCanManageExam } = require('../utils/examHelpers');
const {
  withExamMutationLock,
  markExamAttemptStarted,
} = require('../utils/examMutationLock');
const {
  isAttemptExpired,
  finalizeAttemptSubmission,
  autoSubmitExpiredAttempts,
} = require('../utils/submissionHelpers');

const applyAttemptExamSnapshot = (attempt) => {
  if (
    attempt?.examSnapshot &&
    attempt.exam &&
    typeof attempt.exam === 'object' &&
    attempt.exam.title
  ) {
    Object.assign(attempt.exam, attempt.examSnapshot);
  }
  return attempt;
};

/**
 * @desc    Start a published exam attempt for the authenticated student
 * @route   POST /api/attempts/start
 * @access  Private (Student)
 */
const startAttempt = async (req, res, next) => {
  try {
    const examId = (req.body.examId || req.body.exam).trim();
    assertValidObjectId(examId, 'exam');

    const attempt = await withExamMutationLock({
      examId,
      user: req.user,
      operationType: 'attemptStart',
      operationName: 'attempt start',
      operation: async (exam, lockToken) => {
        const now = new Date();
        if (!['published', 'ongoing'].includes(exam.status)) {
          throw new AppError('Only published or ongoing exams can be started', 400);
        }
        if (now < exam.startTime) {
          throw new AppError(
            'Exam has not started yet according to its schedule',
            400
          );
        }
        if (now >= exam.endTime) {
          await Exam.updateOne(
            { _id: exam._id, mutationLockToken: lockToken },
            { $set: { status: 'completed' } }
          );
          throw new AppError('Exam schedule window has already ended', 400);
        }

        const existingAttempt = await ExamAttempt.findOne({
          exam: exam._id,
          student: req.user._id,
        });
        if (existingAttempt) {
          if (
            existingAttempt.status === 'in_progress' &&
            isAttemptExpired(existingAttempt, now)
          ) {
            await finalizeAttemptSubmission({
              attemptId: existingAttempt._id,
              isAuto: true,
              allowAlreadySubmitted: true,
            });
          }
          throw new AppError('You have already started an attempt for this exam', 409);
        }

        const questions = await Question.find({ exam: exam._id })
          .select('+correctAnswer')
          .sort({ createdAt: 1 });
        if (questions.length === 0) {
          throw new AppError('Cannot start an exam that has no questions', 400);
        }

        const durationDeadline = now.getTime() + exam.duration * 60 * 1000;
        const expiresAt = new Date(
          Math.min(durationDeadline, exam.endTime.getTime())
        );
        const questionSnapshots = questions.map((question) => ({
          question: question._id,
          questionText: question.questionText,
          questionType: question.questionType,
          options: question.options,
          correctAnswer: question.correctAnswer,
          marks: question.marks,
          negativeMarks: question.negativeMarks || 0,
        }));

        const attempt = await ExamAttempt.create({
          exam: exam._id,
          student: req.user._id,
          startedAt: now,
          expiresAt,
          status: 'in_progress',
          answers: [],
          questionSnapshots,
          examSnapshot: {
            title: exam.title,
            totalMarks: exam.totalMarks,
            duration: exam.duration,
            startTime: exam.startTime,
            endTime: exam.endTime,
          },
        });

        await markExamAttemptStarted({
          examId: exam._id,
          lockToken,
          startedAt: exam.attemptsStartedAt || now,
          status: exam.status === 'published' ? 'ongoing' : exam.status,
        });
        return attempt;
      },
    });

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Exam attempt started successfully',
      data: {
        attempt,
        remainingSeconds: Math.max(
          0,
          Math.floor((attempt.expiresAt.getTime() - Date.now()) / 1000)
        ),
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Save or update answers during an active exam attempt
 * @route   PUT/PATCH /api/attempts/:id/answers
 * @access  Private (Student [own attempt])
 */
const saveAnswers = async (req, res, next) => {
  try {
    assertValidObjectId(req.params.id, 'attempt');

    const incomingEntries = Array.isArray(req.body.answers)
      ? req.body.answers
      : [
          {
            questionId: req.body.questionId,
            selectedOption: req.body.selectedOption,
          },
        ];

    const normalizedEntries = incomingEntries.map((entry) => ({
      questionId: entry.questionId.trim(),
      selectedOption:
        entry.selectedOption === null || entry.selectedOption === undefined
          ? null
          : entry.selectedOption.trim(),
    }));

    for (const entry of normalizedEntries) {
      assertValidObjectId(entry.questionId, 'question');
    }

    const questionIds = normalizedEntries.map((entry) => entry.questionId);
    let updatedAttempt = null;
    for (let retry = 0; retry < 8 && !updatedAttempt; retry += 1) {
      const attempt = await ExamAttempt.findById(req.params.id);
      if (!attempt) {
        return next(new AppError('Exam attempt not found', 404));
      }

      if (attempt.student.toString() !== req.user._id.toString()) {
        return next(
          new AppError('You do not have permission to modify this attempt', 403)
        );
      }

      if (attempt.status !== 'in_progress') {
        return next(
          new AppError(
            'Cannot modify answers after the exam attempt has been submitted',
            409
          )
        );
      }

      const now = new Date();
      if (isAttemptExpired(attempt, now)) {
        await finalizeAttemptSubmission({
          attemptId: attempt._id,
          isAuto: true,
          allowAlreadySubmitted: true,
        });

        return next(
          new AppError(
            'Attempt time has expired. Your previously saved answers were automatically submitted.',
            400
          )
        );
      }

      let questionMap;
      if (attempt.questionSnapshots?.length) {
        questionMap = new Map(
          attempt.questionSnapshots.map((snapshot) => [
            snapshot.question.toString(),
            snapshot,
          ])
        );
      } else {
        const questions = await Question.find({
          _id: { $in: questionIds },
          exam: attempt.exam,
        });
        questionMap = new Map(questions.map((q) => [q._id.toString(), q]));
      }

      for (const entry of normalizedEntries) {
        const question = questionMap.get(entry.questionId);
        if (!question) {
          return next(
            new AppError(
              `Question ${entry.questionId} does not belong to this exam`,
              400
            )
          );
        }

        if (
          entry.selectedOption !== null &&
          !question.options.includes(entry.selectedOption)
        ) {
          return next(
            new AppError(
              `Selected option '${entry.selectedOption}' is not valid for question ${entry.questionId}`,
              400
            )
          );
        }
      }

      const answersByQuestion = new Map(
        attempt.answers.map((item) => [
          item.question.toString(),
          {
            question: item.question,
            selectedOption: item.selectedOption,
            answeredAt: item.answeredAt,
          },
        ])
      );

      for (const entry of normalizedEntries) {
        answersByQuestion.set(entry.questionId, {
          question: entry.questionId,
          selectedOption: entry.selectedOption,
          answeredAt: now,
        });
      }

      const answerRevision = Number.isInteger(attempt.answerRevision)
        ? attempt.answerRevision
        : 0;
      const revisionCondition =
        answerRevision === 0
          ? {
              $or: [
                { answerRevision: 0 },
                { answerRevision: { $exists: false } },
              ],
            }
          : { answerRevision };

      updatedAttempt = await ExamAttempt.findOneAndUpdate(
        {
          $and: [
            {
              _id: attempt._id,
              status: 'in_progress',
              expiresAt: { $gt: new Date() },
            },
            revisionCondition,
          ],
        },
        {
          $set: { answers: Array.from(answersByQuestion.values()) },
          $inc: { answerRevision: 1 },
        },
        { returnDocument: 'after' }
      );
    }

    if (!updatedAttempt) {
      return next(
        new AppError(
          'Attempt changed concurrently; reload it and retry saving answers',
          409
        )
      );
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Answers saved successfully',
      data: {
        attempt: updatedAttempt,
        remainingSeconds: Math.max(
          0,
          Math.floor((updatedAttempt.expiresAt.getTime() - Date.now()) / 1000)
        ),
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Get all attempts for the authenticated student
 * @route   GET /api/attempts/my
 * @access  Private (Student)
 */
const getMyAttempts = async (req, res, next) => {
  try {
    await autoSubmitExpiredAttempts({ student: req.user._id });

    const attempts = await ExamAttempt.find({ student: req.user._id })
      .populate('exam', 'title duration totalMarks startTime endTime status')
      .sort({ createdAt: -1 });
    attempts.forEach(applyAttemptExamSnapshot);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Attempts retrieved successfully',
      data: {
        count: attempts.length,
        attempts,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Get a single exam attempt by ID (auto-submits if expired)
 * @route   GET /api/attempts/:id
 * @access  Private (Student [own], Teacher [own exam], Admin [all])
 */
const getAttemptById = async (req, res, next) => {
  try {
    assertValidObjectId(req.params.id, 'attempt');

    let attempt = await ExamAttempt.findById(req.params.id).populate(
      'exam',
      'title duration totalMarks startTime endTime status createdBy'
    );

    if (!attempt) {
      return next(new AppError('Exam attempt not found', 404));
    }

    if (req.user.role === 'student') {
      if (attempt.student.toString() !== req.user._id.toString()) {
        return next(
          new AppError('You do not have permission to view this attempt', 403)
        );
      }
    } else {
      assertCanManageExam(attempt.exam, req.user);
    }

    if (attempt.status === 'in_progress' && isAttemptExpired(attempt)) {
      await finalizeAttemptSubmission({
        attemptId: attempt._id,
        isAuto: true,
        allowAlreadySubmitted: true,
      });

      attempt = await ExamAttempt.findById(req.params.id).populate(
        'exam',
        'title duration totalMarks startTime endTime status createdBy'
      );
    }
    applyAttemptExamSnapshot(attempt);

    const remainingSeconds =
      attempt.status === 'in_progress'
        ? Math.max(
            0,
            Math.floor((attempt.expiresAt.getTime() - Date.now()) / 1000)
          )
        : 0;

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Attempt retrieved successfully',
      data: {
        attempt,
        remainingSeconds,
      },
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  startAttempt,
  saveAnswers,
  getMyAttempts,
  getAttemptById,
};
