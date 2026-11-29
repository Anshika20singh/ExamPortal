const mongoose = require('mongoose');
const Exam = require('../models/Exam');
const ExamAttempt = require('../models/ExamAttempt');
const Submission = require('../models/Submission');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/apiResponse');
const logger = require('../utils/logger');
const { assertValidObjectId, assertCanManageExam } = require('../utils/examHelpers');
const {
  isAttemptExpired,
  finalizeAttemptSubmission,
  autoSubmitExpiredAttempts,
} = require('../utils/submissionHelpers');

const normalizeResultStatus = (submission) =>
  submission.resultStatus || 'submitted';

const toSubmissionResponse = (submission) => {
  const result = submission.toObject();
  if (result.examSnapshot && result.exam && typeof result.exam === 'object') {
    Object.assign(result.exam, result.examSnapshot);
  }
  result.resultStatus = normalizeResultStatus(submission);
  result.answers = result.answers.map((answer) => {
    if (!answer.questionSnapshot) {
      return answer;
    }
    answer.question = {
      _id:
        answer.questionSnapshot.questionId ||
        answer.question?._id ||
        answer.question,
      questionText: answer.questionSnapshot.questionText,
      questionType: answer.questionSnapshot.questionType,
      options: answer.questionSnapshot.options,
      marks: answer.questionSnapshot.marks,
      negativeMarks: answer.questionSnapshot.negativeMarks,
    };
    return answer;
  });
  return result;
};

const toStudentResult = (submission) => {
  const result = toSubmissionResponse(submission);
  result.examTitle =
    submission.examSnapshot?.title ||
    submission.exam?.title ||
    'Exam no longer available';
  result.submissionTime = submission.submittedAt;
  delete result.reviewHistory;
  delete result.reviewRevision;
  delete result.evaluatedBy;
  delete result.publishedBy;
  return result;
};

const getSubmissionExam = async (submission, user) => {
  if (user.role === 'admin') {
    return null;
  }
  const examId = submission.exam?._id || submission.exam;
  const exam = await Exam.findById(examId);
  if (!exam) {
    throw new AppError('Associated exam not found', 404);
  }
  assertCanManageExam(exam, user);
  return exam;
};

const getReviewFilter = (submission, expectedStatus) => {
  const statusCondition =
    expectedStatus === 'submitted' &&
    (!submission.resultStatus || submission.resultStatus === 'submitted')
      ? {
          $or: [
            { resultStatus: 'submitted' },
            { resultStatus: { $exists: false } },
          ],
        }
      : { resultStatus: expectedStatus };
  const revision = Number.isInteger(submission.reviewRevision)
    ? submission.reviewRevision
    : 0;
  const revisionCondition =
    revision === 0
      ? {
          $or: [
            { reviewRevision: 0 },
            { reviewRevision: { $exists: false } },
          ],
        }
      : { reviewRevision: revision };

  return {
    $and: [
      { _id: submission._id },
      statusCondition,
      revisionCondition,
    ],
  };
};

/**
 * @desc    Submit an exam attempt for server-side grading
 * @route   POST /api/submissions or POST /api/submissions/submit
 * @access  Private (Student [own attempt])
 */
const submitExam = async (req, res, next) => {
  try {
    const attemptId = (
      req.params.attemptId ||
      req.body.attemptId ||
      req.body.attempt
    ).trim();

    assertValidObjectId(attemptId, 'attempt');

    const attempt = await ExamAttempt.findById(attemptId);
    if (!attempt) {
      return next(new AppError('Exam attempt not found', 404));
    }

    if (attempt.student.toString() !== req.user._id.toString()) {
      return next(
        new AppError('You do not have permission to submit this attempt', 403)
      );
    }

    if (attempt.status !== 'in_progress') {
      return next(
        new AppError('This exam attempt has already been submitted', 409)
      );
    }

    const expired = isAttemptExpired(attempt);

    const { submission } = await finalizeAttemptSubmission({
      attemptId: attempt._id,
      isAuto: expired,
      allowAlreadySubmitted: false,
    });

    return sendSuccess(res, {
      statusCode: 201,
      message: expired
        ? 'Attempt time expired; previously saved answers were automatically submitted and graded'
        : 'Exam submitted and graded successfully',
      data: { submission },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Get all submissions belonging to the authenticated student
 * @route   GET /api/submissions/my
 * @access  Private (Student)
 */
const getMySubmissions = async (req, res, next) => {
  try {
    await autoSubmitExpiredAttempts({ student: req.user._id });

    const submissions = await Submission.find({ student: req.user._id })
      .populate('exam', 'title duration totalMarks startTime endTime')
      .sort({ submittedAt: -1 });
    const results = submissions.map(toStudentResult);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Submissions retrieved successfully',
      data: {
        count: results.length,
        submissions: results,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Get all student submissions for a specific exam
 * @route   GET /api/submissions/exam/:examId
 * @access  Private (Teacher [own exam], Admin [all])
 */
const getSubmissionsByExam = async (req, res, next) => {
  try {
    assertValidObjectId(req.params.examId, 'exam');

    const exam = await Exam.findById(req.params.examId);
    if (!exam) {
      return next(new AppError('Exam not found', 404));
    }

    assertCanManageExam(exam, req.user);

    await autoSubmitExpiredAttempts({ exam: exam._id });

    const submissions = await Submission.find({ exam: exam._id })
      .populate('student', 'name email')
      .populate('answers.question', 'questionText options marks negativeMarks')
      .sort({ obtainedMarks: -1, submittedAt: 1 });
    const submissionResults = submissions.map(toSubmissionResponse);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Exam submissions retrieved successfully',
      data: {
        count: submissionResults.length,
        submissions: submissionResults,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Get a single submission by ID
 * @route   GET /api/submissions/:id
 * @access  Private (Student [own], Teacher [own exam], Admin [all])
 */
const getSubmissionById = async (req, res, next) => {
  try {
    assertValidObjectId(req.params.id, 'submission');

    const submission = await Submission.findById(req.params.id)
      .populate('exam', 'title duration totalMarks createdBy')
      .populate('student', 'name email')
      .populate('answers.question', 'questionText options marks negativeMarks');

    if (!submission) {
      return next(new AppError('Submission not found', 404));
    }

    if (req.user.role === 'student') {
      const studentId = submission.student?._id || submission.student;
      if (!studentId || studentId.toString() !== req.user._id.toString()) {
        return next(
          new AppError('You do not have permission to view this submission', 403)
        );
      }
    } else if (req.user.role === 'teacher') {
      await getSubmissionExam(submission, req.user);
    } else if (req.user.role !== 'admin') {
      return next(
        new AppError('You do not have permission to view this submission', 403)
      );
    }

    const submissionResponse = toSubmissionResponse(submission);
    if (req.user.role === 'student') {
      submissionResponse.examTitle =
        submission.examSnapshot?.title ||
        submission.exam?.title ||
        'Exam no longer available';
      submissionResponse.submissionTime = submission.submittedAt;
      delete submissionResponse.reviewHistory;
      delete submissionResponse.reviewRevision;
      delete submissionResponse.evaluatedBy;
      delete submissionResponse.publishedBy;
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Submission retrieved successfully',
      data: { submission: submissionResponse },
    });
  } catch (error) {
    return next(error);
  }
};

const evaluateSubmission = async (req, res, next, isAdminOverride = false) => {
  try {
    assertValidObjectId(req.params.id, 'submission');
    const submission = await Submission.findById(req.params.id).populate(
      'answers.question',
      'marks negativeMarks'
    );
    if (!submission) {
      return next(new AppError('Submission not found', 404));
    }

    await getSubmissionExam(submission, req.user);
    const previousStatus = normalizeResultStatus(submission);
    if (isAdminOverride && previousStatus !== 'published') {
      return next(
        new AppError('Administrative override is only for published results', 409)
      );
    }
    if (!isAdminOverride && previousStatus === 'published') {
      return next(
        new AppError(
          'Published results are locked; an administrator override is required',
          409
        )
      );
    }
    if (!['submitted', 'evaluated', 'published'].includes(previousStatus)) {
      return next(new AppError('Submission cannot be evaluated in this state', 409));
    }

    const updatesByQuestion = new Map();
    for (const entry of req.body.answers) {
      const questionId = entry.questionId.trim();
      assertValidObjectId(questionId, 'question');
      updatesByQuestion.set(
        new mongoose.Types.ObjectId(questionId).toString(),
        entry
      );
    }

    const changeLog = [];
    const nextAnswers = submission.answers.map((answer) => {
      const questionRef = answer.question?._id || answer.question;
      const questionId =
        answer.questionSnapshot?.questionId?.toString() ||
        questionRef?.toString();
      const update = updatesByQuestion.get(questionId);
      const fallbackQuestion =
        answer.question && typeof answer.question === 'object'
          ? answer.question
          : null;
      const questionMarks =
        answer.questionSnapshot?.marks ?? fallbackQuestion?.marks;
      const negativeMarks =
        answer.questionSnapshot?.negativeMarks ??
        fallbackQuestion?.negativeMarks ??
        0;

      if (typeof questionMarks !== 'number') {
        throw new AppError(
          `Question limits are unavailable for answer ${questionId || ''}`,
          409
        );
      }

      let marksAwarded = answer.marksAwarded;
      let feedback = answer.feedback || '';
      if (update) {
        if (update.marksAwarded !== undefined) {
          const roundedMarks = Number(update.marksAwarded.toFixed(2));
          if (roundedMarks > questionMarks || roundedMarks < -negativeMarks) {
            throw new AppError(
              `Marks for question ${questionId} must be between ${-negativeMarks} and ${questionMarks}`,
              400
            );
          }
          marksAwarded = roundedMarks;
        }
        if (update.feedback !== undefined) {
          feedback = update.feedback.trim();
        }
        changeLog.push({
          questionId: questionRef,
          previousMarks: answer.marksAwarded,
          newMarks: marksAwarded,
          previousFeedback: answer.feedback || '',
          newFeedback: feedback,
        });
      }
      if (marksAwarded > questionMarks || marksAwarded < -negativeMarks) {
        throw new AppError(
          `Existing marks for question ${questionId} are outside the allowed range`,
          409
        );
      }

      return {
        question: questionRef,
        selectedOption: answer.selectedOption,
        correctAnswer: answer.correctAnswer,
        isCorrect: answer.isCorrect,
        marksAwarded,
        autoMarksAwarded:
          answer.autoMarksAwarded === undefined
            ? answer.marksAwarded
            : answer.autoMarksAwarded,
        feedback,
        questionSnapshot: answer.questionSnapshot,
      };
    });

    for (const questionId of updatesByQuestion.keys()) {
      if (
        !nextAnswers.some(
            (answer) =>
              (answer.question?._id || answer.question).toString() === questionId ||
            answer.questionSnapshot?.questionId?.toString() === questionId
        )
      ) {
        return next(
          new AppError(
            `Question ${questionId} is not part of this submission`,
            400
          )
        );
      }
    }

    const obtainedMarks = Number(
      nextAnswers
        .reduce((total, answer) => total + answer.marksAwarded, 0)
        .toFixed(2)
    );
    if (obtainedMarks > submission.totalMarks) {
      return next(
        new AppError('Obtained marks cannot exceed the exam total', 400)
      );
    }

    const now = new Date();
    const nextStatus = isAdminOverride ? 'published' : 'evaluated';
    const action = isAdminOverride ? 'admin_override' : 'evaluated';
    const updatedSubmission = await Submission.findOneAndUpdate(
      getReviewFilter(submission, previousStatus),
      {
        $set: {
          answers: nextAnswers,
          obtainedMarks,
          percentage:
            submission.totalMarks > 0
              ? Number(((obtainedMarks / submission.totalMarks) * 100).toFixed(2))
              : 0,
          resultStatus: nextStatus,
          evaluatedBy: req.user._id,
          evaluatedAt: now,
        },
        $inc: { reviewRevision: 1 },
        $push: {
          reviewHistory: {
            actor: req.user._id,
            action,
            previousStatus,
            newStatus: nextStatus,
            previousObtainedMarks: submission.obtainedMarks,
            newObtainedMarks: obtainedMarks,
            changes: changeLog,
            changedAt: now,
          },
        },
      },
      { returnDocument: 'after', runValidators: true }
    );

    if (!updatedSubmission) {
      return next(
        new AppError(
          'Submission changed concurrently; reload it before reviewing again',
          409
        )
      );
    }
    if (isAdminOverride) {
      logger.warn('admin_result_override');
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: isAdminOverride
        ? 'Published result updated by administrator override'
        : 'Submission evaluation saved successfully',
      data: { submission: updatedSubmission },
    });
  } catch (error) {
    return next(error);
  }
};

const reviewSubmission = (req, res, next) =>
  evaluateSubmission(req, res, next, false);

const overridePublishedSubmission = (req, res, next) =>
  evaluateSubmission(req, res, next, true);

const publishSubmission = async (req, res, next) => {
  try {
    assertValidObjectId(req.params.id, 'submission');
    const submission = await Submission.findById(req.params.id);
    if (!submission) {
      return next(new AppError('Submission not found', 404));
    }

    await getSubmissionExam(submission, req.user);
    const previousStatus = normalizeResultStatus(submission);
    if (previousStatus === 'published') {
      return next(new AppError('Result has already been published', 409));
    }
    if (!['submitted', 'evaluated'].includes(previousStatus)) {
      return next(new AppError('Submission cannot be published in this state', 409));
    }

    const now = new Date();
    const updatedSubmission = await Submission.findOneAndUpdate(
      getReviewFilter(submission, previousStatus),
      {
        $set: {
          resultStatus: 'published',
          publishedBy: req.user._id,
          publishedAt: now,
        },
        $inc: { reviewRevision: 1 },
        $push: {
          reviewHistory: {
            actor: req.user._id,
            action: 'published',
            previousStatus,
            newStatus: 'published',
            previousObtainedMarks: submission.obtainedMarks,
            newObtainedMarks: submission.obtainedMarks,
            changes: [],
            changedAt: now,
          },
        },
      },
      { returnDocument: 'after', runValidators: true }
    );

    if (!updatedSubmission) {
      return next(
        new AppError(
          'Submission changed concurrently; reload it before publishing',
          409
        )
      );
    }
    return sendSuccess(res, {
      statusCode: 200,
      message: 'Result published successfully',
      data: { submission: updatedSubmission },
    });
  } catch (error) {
    return next(error);
  }
};

const getAllSubmissions = async (req, res, next) => {
  try {
    const conditions = [];
    if (req.query.examId) {
      conditions.push({ exam: req.query.examId });
    }
    if (req.query.studentId) {
      conditions.push({ student: req.query.studentId });
    }
    if (req.query.resultStatus) {
      conditions.push(
        req.query.resultStatus === 'submitted'
          ? {
              $or: [
                { resultStatus: 'submitted' },
                { resultStatus: { $exists: false } },
              ],
            }
          : { resultStatus: req.query.resultStatus }
      );
    }

    const filter = conditions.length > 0 ? { $and: conditions } : {};
    const limit = Math.min(Number(req.query.limit) || 50, 100);
    const skip = Number(req.query.skip) || 0;
    const [submissions, total] = await Promise.all([
      Submission.find(filter)
        .populate('exam', 'title totalMarks')
        .populate('student', 'name email')
        .sort({ submittedAt: -1 })
        .skip(skip)
        .limit(limit),
      Submission.countDocuments(filter),
    ]);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Platform submissions retrieved successfully',
      data: {
        count: submissions.length,
        total,
        limit,
        skip,
        submissions: submissions.map(toSubmissionResponse),
      },
    });
  } catch (error) {
    return next(error);
  }
};

const getResultStatistics = async (req, res, next) => {
  try {
    const [statistics] = await Submission.aggregate([
      {
        $group: {
          _id: null,
          totalSubmissions: { $sum: 1 },
          averagePercentage: { $avg: '$percentage' },
          submitted: {
            $sum: {
              $cond: [
                {
                  $eq: [
                    { $ifNull: ['$resultStatus', 'submitted'] },
                    'submitted',
                  ],
                },
                1,
                0,
              ],
            },
          },
          evaluated: {
            $sum: {
              $cond: [
                { $eq: ['$resultStatus', 'evaluated'] },
                1,
                0,
              ],
            },
          },
          published: {
            $sum: {
              $cond: [
                { $eq: ['$resultStatus', 'published'] },
                1,
                0,
              ],
            },
          },
        },
      },
    ]);

    const result = statistics
      ? {
          totalSubmissions: statistics.totalSubmissions,
          averagePercentage: Number(
            (statistics.averagePercentage || 0).toFixed(2)
          ),
          submitted: statistics.submitted,
          evaluated: statistics.evaluated,
          published: statistics.published,
        }
      : {
          totalSubmissions: 0,
          averagePercentage: 0,
          submitted: 0,
          evaluated: 0,
          published: 0,
        };

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Platform result statistics retrieved successfully',
      data: { statistics: result },
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  submitExam,
  getMySubmissions,
  getSubmissionsByExam,
  getSubmissionById,
  reviewSubmission,
  publishSubmission,
  overridePublishedSubmission,
  getAllSubmissions,
  getResultStatistics,
};
