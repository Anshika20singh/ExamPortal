const Exam = require('../models/Exam');
const Question = require('../models/Question');
const ExamAttempt = require('../models/ExamAttempt');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/apiResponse');
const {
  assertValidObjectId,
  assertCanManageExam,
  getExamQuestionsMarksTotal,
  formatQuestionResponse,
} = require('../utils/examHelpers');
const { withExamMutationLock } = require('../utils/examMutationLock');

/**
 * Loads an exam by ID or throws 400/404.
 */
const findExamOrFail = async (examId) => {
  assertValidObjectId(examId, 'exam');
  const exam = await Exam.findById(examId);
  if (!exam) {
    throw new AppError('Exam not found', 404);
  }
  return exam;
};

/**
 * Ensures a question belongs to the route's :examId when accessed via nested exam routes.
 */
const assertScopedExamMatch = (question, scopedExamId) => {
  if (scopedExamId && question.exam.toString() !== scopedExamId) {
    throw new AppError('Question not found in the specified exam', 404);
  }
};

const formatAttemptQuestion = (snapshot, examId) => ({
  id: snapshot.question,
  exam: examId,
  questionText: snapshot.questionText,
  questionType: snapshot.questionType,
  options: snapshot.options,
  marks: snapshot.marks,
  negativeMarks: snapshot.negativeMarks,
});

const getActiveAttemptForStudent = async (exam, studentId) => {
  const attempt = await ExamAttempt.findOne({
    exam: exam._id,
    student: studentId,
    status: 'in_progress',
  });
  if (!attempt || new Date() >= attempt.expiresAt) {
    return null;
  }
  return attempt;
};

/**
 * @desc    Create a question for an exam
 * @route   POST /api/questions or POST /api/exams/:examId/questions
 * @access  Private (Teacher [own exam], Admin [all])
 */
const createQuestion = async (req, res, next) => {
  try {
    const examId = req.params.examId || req.body.exam || req.body.examId;
    const existingExam = await findExamOrFail(examId);
    assertCanManageExam(existingExam, req.user);
    const {
      questionText,
      questionType = 'MCQ',
      options,
      correctAnswer,
      marks,
      negativeMarks = 0,
    } = req.body;
    const override = req.query.override === 'true';
    const question = await withExamMutationLock({
      examId,
      user: req.user,
      override,
      operationName: 'question creation',
      operation: async (exam) => {
        assertCanManageExam(exam, req.user);
        if (['archived', 'completed'].includes(exam.status)) {
          throw new AppError('Cannot add questions to an archived or completed exam', 400);
        }

        const currentMarksTotal = await getExamQuestionsMarksTotal(
          Question,
          exam._id
        );
        if (currentMarksTotal + marks > exam.totalMarks) {
          throw new AppError(
            `Adding this question (${marks} marks) exceeds exam totalMarks (${exam.totalMarks}). Remaining marks budget: ${exam.totalMarks - currentMarksTotal}`,
            400
          );
        }

        return Question.create({
          exam: exam._id,
          questionText: questionText.trim(),
          questionType,
          options: options.map((opt) => opt.trim()),
          correctAnswer: correctAnswer.trim(),
          marks,
          negativeMarks,
          createdBy: req.user._id,
        });
      },
    });

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Question created successfully',
      data: {
        question: formatQuestionResponse(question, true),
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Get questions for a specific exam (or all managed exams for teacher/admin)
 * @route   GET /api/questions or GET /api/exams/:examId/questions
 * @access  Private (Student [published exam, no answers], Teacher [own], Admin [all])
 */
const getQuestions = async (req, res, next) => {
  try {
    const examId = req.params.examId || req.query.exam || req.query.examId;

    if (examId) {
      const exam = await findExamOrFail(examId);

      if (req.user.role === 'student') {
        const attempt = await getActiveAttemptForStudent(exam, req.user._id);
        if (attempt?.questionSnapshots?.length) {
          return sendSuccess(res, {
            statusCode: 200,
            message: 'Questions retrieved successfully',
            data: {
              count: attempt.questionSnapshots.length,
              questions: attempt.questionSnapshots.map((snapshot) =>
                formatAttemptQuestion(snapshot, exam._id)
              ),
            },
          });
        }

        if (!['published', 'ongoing'].includes(exam.status)) {
          return next(new AppError('Exam not found', 404));
        }
        if (!attempt) {
          return next(
            new AppError('Start an active exam attempt before viewing its questions', 403)
          );
        }

        const questions = await Question.find({ exam: exam._id }).sort({
          createdAt: 1,
        });

        return sendSuccess(res, {
          statusCode: 200,
          message: 'Questions retrieved successfully',
          data: {
            count: questions.length,
            questions: questions.map((q) => formatQuestionResponse(q, false)),
          },
        });
      }

      assertCanManageExam(exam, req.user);

      const questions = await Question.find({ exam: exam._id })
        .select('+correctAnswer')
        .sort({ createdAt: 1 });

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Questions retrieved successfully',
        data: {
          count: questions.length,
          questions: questions.map((q) => formatQuestionResponse(q, true)),
        },
      });
    }

    if (req.user.role === 'student') {
      return next(new AppError('Exam ID query parameter is required', 400));
    }

    const filter = {};
    if (req.user.role === 'teacher') {
      const ownExams = await Exam.find({ createdBy: req.user._id }).select('_id');
      filter.exam = { $in: ownExams.map((e) => e._id) };
    }

    const questions = await Question.find(filter)
      .select('+correctAnswer')
      .sort({ createdAt: -1 });

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Questions retrieved successfully',
      data: {
        count: questions.length,
        questions: questions.map((q) => formatQuestionResponse(q, true)),
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Get a single question by ID
 * @route   GET /api/questions/:id
 * @access  Private (Student [published exam, no answer], Teacher [own], Admin [all])
 */
const getQuestionById = async (req, res, next) => {
  try {
    assertValidObjectId(req.params.id, 'question');

    const isStudent = req.user.role === 'student';
    if (isStudent) {
      const activeAttempt = await ExamAttempt.findOne({
        student: req.user._id,
        status: 'in_progress',
        'questionSnapshots.question': req.params.id,
      });
      if (activeAttempt && new Date() < activeAttempt.expiresAt) {
        if (
          req.params.examId &&
          activeAttempt.exam.toString() !== req.params.examId
        ) {
          return next(new AppError('Question not found in the specified exam', 404));
        }
        const snapshot = activeAttempt.questionSnapshots.find(
          (item) => item.question.toString() === req.params.id
        );
        return sendSuccess(res, {
          statusCode: 200,
          message: 'Question retrieved successfully',
          data: {
            question: formatAttemptQuestion(snapshot, activeAttempt.exam),
          },
        });
      }
    }

    const query = Question.findById(req.params.id);
    if (!isStudent) {
      query.select('+correctAnswer');
    }

    const question = await query;
    if (!question) {
      return next(new AppError('Question not found', 404));
    }

    assertScopedExamMatch(question, req.params.examId);

    const exam = await Exam.findById(question.exam);
    if (!exam) {
      return next(new AppError('Associated exam not found', 404));
    }

    if (isStudent) {
      if (!['published', 'ongoing'].includes(exam.status)) {
        return next(new AppError('Question not found', 404));
      }

      const attempt = await getActiveAttemptForStudent(exam, req.user._id);
      if (!attempt) {
        return next(
          new AppError('Start an active exam attempt before viewing its questions', 403)
        );
      }

      const snapshot = attempt.questionSnapshots?.find(
        (item) => item.question.toString() === question._id.toString()
      );
      if (attempt.questionSnapshots?.length && !snapshot) {
        return next(new AppError('Question not found in this attempt', 404));
      }

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Question retrieved successfully',
        data: {
          question: snapshot
            ? formatAttemptQuestion(snapshot, exam._id)
            : formatQuestionResponse(question, false),
        },
      });
    }

    assertCanManageExam(exam, req.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Question retrieved successfully',
      data: {
        question: formatQuestionResponse(question, true),
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Update a question
 * @route   PUT/PATCH /api/questions/:id
 * @access  Private (Teacher [own exam], Admin [all])
 */
const updateQuestion = async (req, res, next) => {
  try {
    assertValidObjectId(req.params.id, 'question');
    const initialQuestion = await Question.findById(req.params.id);
    if (!initialQuestion) {
      return next(new AppError('Question not found', 404));
    }
    assertScopedExamMatch(initialQuestion, req.params.examId);
    const initialExam = await Exam.findById(initialQuestion.exam);
    if (!initialExam) {
      return next(new AppError('Associated exam not found', 404));
    }
    assertCanManageExam(initialExam, req.user);
    const override = req.query.override === 'true';
    const question = await withExamMutationLock({
      examId: initialQuestion.exam,
      user: req.user,
      override,
      operationName: 'question update',
      operation: async (exam) => {
        assertCanManageExam(exam, req.user);
        const lockedQuestion = await Question.findById(req.params.id).select(
          '+correctAnswer'
        );
        if (!lockedQuestion) {
          throw new AppError('Question not found', 404);
        }
        assertScopedExamMatch(lockedQuestion, req.params.examId);

        if (['archived', 'completed'].includes(exam.status)) {
          throw new AppError('Cannot modify questions of an archived or completed exam', 400);
        }

        if (req.body.questionText !== undefined) {
          lockedQuestion.questionText = req.body.questionText.trim();
        }
        if (req.body.questionType !== undefined) {
          lockedQuestion.questionType = req.body.questionType;
        }
        if (req.body.options !== undefined) {
          lockedQuestion.options = req.body.options.map((opt) => opt.trim());
        }
        if (req.body.correctAnswer !== undefined) {
          lockedQuestion.correctAnswer = req.body.correctAnswer.trim();
        }
        if (req.body.marks !== undefined) {
          lockedQuestion.marks = req.body.marks;
        }
        if (req.body.negativeMarks !== undefined) {
          lockedQuestion.negativeMarks = req.body.negativeMarks;
        }

        if (!lockedQuestion.options.includes(lockedQuestion.correctAnswer)) {
          throw new AppError(
            'Correct answer must match one of the question options',
            400
          );
        }
        if (lockedQuestion.negativeMarks > lockedQuestion.marks) {
          throw new AppError('Negative marks cannot exceed question marks', 400);
        }

        const otherMarks = await getExamQuestionsMarksTotal(
          Question,
          exam._id,
          lockedQuestion._id
        );
        if (otherMarks + lockedQuestion.marks > exam.totalMarks) {
          throw new AppError(
            `Updated marks (${lockedQuestion.marks}) would cause total question marks (${otherMarks + lockedQuestion.marks}) to exceed exam totalMarks (${exam.totalMarks})`,
            400
          );
        }

        await lockedQuestion.save();
        return lockedQuestion;
      },
    });

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Question updated successfully',
      data: {
        question: formatQuestionResponse(question, true),
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Delete a question
 * @route   DELETE /api/questions/:id
 * @access  Private (Teacher [own exam], Admin [all])
 */
const deleteQuestion = async (req, res, next) => {
  try {
    assertValidObjectId(req.params.id, 'question');
    const initialQuestion = await Question.findById(req.params.id);
    if (!initialQuestion) {
      return next(new AppError('Question not found', 404));
    }
    assertScopedExamMatch(initialQuestion, req.params.examId);
    const initialExam = await Exam.findById(initialQuestion.exam);
    if (!initialExam) {
      return next(new AppError('Associated exam not found', 404));
    }
    assertCanManageExam(initialExam, req.user);
    await withExamMutationLock({
      examId: initialQuestion.exam,
      user: req.user,
      override: req.query.override === 'true',
      operationName: 'question deletion',
      operation: async (exam) => {
        assertCanManageExam(exam, req.user);
        const question = await Question.findById(req.params.id);
        if (!question) {
          throw new AppError('Question not found', 404);
        }
        assertScopedExamMatch(question, req.params.examId);
        if (['archived', 'completed'].includes(exam.status)) {
          throw new AppError('Cannot delete questions from an archived or completed exam', 400);
        }

        if (exam.status === 'published' || exam.status === 'ongoing') {
          const count = await Question.countDocuments({ exam: exam._id });
          if (count <= 1) {
            throw new AppError(
              'Cannot delete the only question of a published exam. Unpublish or archive the exam first.',
              400
            );
          }
        }

        await question.deleteOne();
      },
    });

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Question deleted successfully',
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  createQuestion,
  getQuestions,
  getQuestionById,
  updateQuestion,
  deleteQuestion,
};
