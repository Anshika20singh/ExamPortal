const Exam = require('../models/Exam');
const Question = require('../models/Question');
const ExamAttempt = require('../models/ExamAttempt');
const Submission = require('../models/Submission');
const AppError = require('./AppError');
const { runInTransaction } = require('./dbTransaction');
const wait = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

/**
 * Checks whether an exam attempt has passed its server-computed deadline.
 * @param {object} attempt
 * @param {Date} [now=new Date()]
 * @returns {boolean}
 */
const isAttemptExpired = (attempt, now = new Date()) =>
  now.getTime() >= new Date(attempt.expiresAt).getTime();

/**
 * Evaluates a student's saved answers against authoritative server-side Question documents.
 *
 * @param {object} exam
 * @param {Array<object>} questions - Questions loaded with `+correctAnswer`
 * @param {Array<{ question: object, selectedOption: string | null }>} savedAnswers
 * @returns {object}
 */
const gradeAttemptAnswers = (exam, questions, savedAnswers) => {
  const answerMap = new Map();
  for (const entry of savedAnswers || []) {
    answerMap.set(entry.question.toString(), entry.selectedOption ?? null);
  }

  let attemptedCount = 0;
  let correctCount = 0;
  let incorrectCount = 0;
  let unansweredCount = 0;
  let rawObtainedMarks = 0;

  const evaluatedAnswers = questions.map((question) => {
    const selectedOption = answerMap.has(question._id.toString())
      ? answerMap.get(question._id.toString())
      : null;

    let isCorrect = false;
    let marksAwarded = 0;

    if (selectedOption === null || selectedOption === '') {
      unansweredCount += 1;
    } else {
      attemptedCount += 1;
      if (selectedOption === question.correctAnswer) {
        isCorrect = true;
        marksAwarded = question.marks;
        correctCount += 1;
      } else {
        marksAwarded = -(question.negativeMarks || 0);
        incorrectCount += 1;
      }
    }

    rawObtainedMarks += marksAwarded;

    return {
      question: question._id,
      selectedOption,
      correctAnswer: question.correctAnswer,
      isCorrect,
      marksAwarded: Number(marksAwarded.toFixed(2)),
      autoMarksAwarded: Number(marksAwarded.toFixed(2)),
      feedback: '',
      questionSnapshot: {
        questionId: question._id,
        questionText: question.questionText,
        questionType: question.questionType,
        options: question.options,
        marks: question.marks,
        negativeMarks: question.negativeMarks || 0,
      },
    };
  });

  const obtainedMarks = Number(rawObtainedMarks.toFixed(2));
  const totalMarks = exam.totalMarks;
  if (obtainedMarks > totalMarks) {
    throw new AppError(
      'Graded marks exceed the exam total; submission requires administrator review',
      409
    );
  }
  const percentage =
    totalMarks > 0 ? Number(((obtainedMarks / totalMarks) * 100).toFixed(2)) : 0;

  return {
    answers: evaluatedAnswers,
    totalQuestions: questions.length,
    attemptedCount,
    correctCount,
    incorrectCount,
    unansweredCount,
    totalMarks,
    obtainedMarks,
    percentage,
  };
};

/**
 * Atomically finalizes an `in_progress` attempt, grades answers server-side,
 * and creates the Submission record inside a transaction when supported.
 *
 * Safe against concurrent submission / auto-submission requests.
 *
 * @param {object} options
 * @param {string|object} options.attemptId
 * @param {boolean} [options.isAuto=false]
 * @param {boolean} [options.allowAlreadySubmitted=false]
 * @returns {Promise<{ attempt: object, submission: object, alreadySubmitted: boolean }>}
 */
const finalizeAttemptSubmission = async ({
  attemptId,
  isAuto = false,
  allowAlreadySubmitted = false,
}) => {
  const submittedAt = new Date();
  const nextStatus = isAuto ? 'auto_submitted' : 'submitted';
  const submissionType = isAuto ? 'auto' : 'manual';

  try {
    const result = await runInTransaction(async (session) => {
      const attemptQuery = ExamAttempt.findOneAndUpdate(
        { _id: attemptId, status: 'in_progress' },
        {
          $set: {
            status: nextStatus,
            submittedAt,
          },
        },
        { returnDocument: 'after', session }
      );

      const lockedAttempt = await attemptQuery;

      if (!lockedAttempt) {
        const existingAttempt = await ExamAttempt.findById(attemptId).session(session);
        if (!existingAttempt) {
          throw new AppError('Exam attempt not found', 404);
        }

        if (!allowAlreadySubmitted) {
          throw new AppError('This exam attempt has already been submitted', 409);
        }

        const existingSubmission = await Submission.findOne({
          attempt: existingAttempt._id,
        }).session(session);
        if (!existingSubmission) {
          return {
            attempt: existingAttempt,
            submission: null,
            alreadySubmitted: true,
            pendingSubmission: true,
          };
        }

        return {
          attempt: existingAttempt,
          submission: existingSubmission,
          alreadySubmitted: true,
        };
      }

      try {
        const exam = await Exam.findById(lockedAttempt.exam).session(session);
        if (!exam) {
          throw new AppError('Associated exam not found', 404);
        }

        const questions = lockedAttempt.questionSnapshots?.length
          ? lockedAttempt.questionSnapshots.map((snapshot) => ({
              _id: snapshot.question,
              questionText: snapshot.questionText,
              questionType: snapshot.questionType,
              options: snapshot.options,
              correctAnswer: snapshot.correctAnswer,
              marks: snapshot.marks,
              negativeMarks: snapshot.negativeMarks,
            }))
          : await Question.find({ exam: exam._id })
              .select('+correctAnswer')
              .sort({ createdAt: 1 })
              .session(session);

        const examSnapshot = lockedAttempt.examSnapshot || {
          title: exam.title,
          totalMarks: exam.totalMarks,
          duration: exam.duration,
          startTime: exam.startTime,
          endTime: exam.endTime,
        };
        const graded = gradeAttemptAnswers(
          { totalMarks: examSnapshot.totalMarks },
          questions,
          lockedAttempt.answers
        );

        const [submission] = await Submission.create(
          [
            {
              attempt: lockedAttempt._id,
              exam: exam._id,
              student: lockedAttempt.student,
              ...graded,
              examSnapshot,
              submissionType,
              submittedAt,
            },
          ],
          { session }
        );

        return {
          attempt: lockedAttempt,
          submission,
          alreadySubmitted: false,
        };
      } catch (error) {
        if (!session && error.code !== 11000) {
          await ExamAttempt.updateOne(
            { _id: lockedAttempt._id, status: nextStatus },
            { $set: { status: 'in_progress', submittedAt: null } }
          );
        }

        throw error;
      }
    });
    if (result.pendingSubmission) {
      for (let retry = 0; retry < 20; retry += 1) {
        const existingSubmission = await Submission.findOne({
          attempt: attemptId,
        });
        if (existingSubmission) {
          return {
            attempt: await ExamAttempt.findById(attemptId),
            submission: existingSubmission,
            alreadySubmitted: true,
          };
        }
        await wait(25);
      }
      throw new AppError(
        'Attempt finalization is still in progress; retry shortly',
        503
      );
    }
    return result;
  } catch (error) {
    if (error.code === 11000) {
      const existingSubmission = await Submission.findOne({ attempt: attemptId });
      if (existingSubmission) {
        if (!allowAlreadySubmitted) {
          throw new AppError('This exam attempt has already been submitted', 409);
        }
        return {
          attempt: await ExamAttempt.findById(attemptId),
          submission: existingSubmission,
          alreadySubmitted: true,
        };
      }
      await ExamAttempt.updateOne(
        { _id: attemptId, status: nextStatus },
        { $set: { status: 'in_progress', submittedAt: null } }
      );
      if (allowAlreadySubmitted && !existingSubmission) {
        throw new AppError(
          'Duplicate submission was reported but no submission record exists',
          500
        );
      }
      throw new AppError('This exam attempt has already been submitted', 409);
    }
    throw error;
  }
};

/**
 * Automatically submits any expired `in_progress` attempts matching a filter.
 * @param {object} filter
 */
const autoSubmitExpiredAttempts = async (filter) => {
  const expiredAttempts = await ExamAttempt.find({
    ...filter,
    status: 'in_progress',
    expiresAt: { $lte: new Date() },
  }).select('_id');

  for (const attempt of expiredAttempts) {
    await finalizeAttemptSubmission({
      attemptId: attempt._id,
      isAuto: true,
      allowAlreadySubmitted: true,
    });
  }
};

module.exports = {
  isAttemptExpired,
  gradeAttemptAnswers,
  finalizeAttemptSubmission,
  autoSubmitExpiredAttempts,
};
