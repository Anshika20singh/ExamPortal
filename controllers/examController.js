const Exam = require('../models/Exam');
const { EXAM_STATUSES } = require('../models/Exam');
const Question = require('../models/Question');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/apiResponse');
const { UPDATABLE_EXAM_FIELDS } = require('../middlewares/validateExam');
const {
  assertValidObjectId,
  assertCanManageExam,
  assertValidExamWindow,
  getExamQuestionsMarksTotal,
  synchronizeExamLifecycle,
} = require('../utils/examHelpers');
const { withExamMutationLock } = require('../utils/examMutationLock');

/**
 * @desc    Create a new exam
 * @route   POST /api/exams
 * @access  Private (Teacher, Admin)
 */
const createExam = async (req, res, next) => {
  try {
    const {
      title,
      description,
      duration,
      totalMarks,
      startTime,
      endTime,
      status = 'draft',
    } = req.body;

    if (status === 'published') {
      return next(
        new AppError(
          'Cannot publish an exam without questions. Create it as draft and add questions first.',
          400
        )
      );
    }
    if (status === 'ongoing' || status === 'completed') {
      return next(
        new AppError('Ongoing and completed statuses are managed by the exam lifecycle', 400)
      );
    }

    const parsedStart = new Date(startTime);
    const parsedEnd = new Date(endTime);
    assertValidExamWindow({ startTime: parsedStart, endTime: parsedEnd, duration });

    const exam = await Exam.create({
      title: title.trim(),
      description: typeof description === 'string' ? description.trim() : '',
      duration,
      totalMarks,
      startTime: parsedStart,
      endTime: parsedEnd,
      status,
      createdBy: req.user._id,
    });

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Exam created successfully',
      data: { exam },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Get exams filtered by caller role
 * @route   GET /api/exams
 * @access  Private (Student, Teacher, Admin)
 */
const getAllExams = async (req, res, next) => {
  try {
    const filter = {};
    const { status } = req.query;

    if (status !== undefined) {
      if (!EXAM_STATUSES.includes(status)) {
        return next(
          new AppError(
            `Invalid status filter. Must be one of: ${EXAM_STATUSES.join(', ')}`,
            400
          )
        );
      }

      if (
        req.user.role === 'student' &&
        !['published', 'ongoing'].includes(status)
      ) {
        return next(
          new AppError('Students can only view published or ongoing exams', 403)
        );
      }
    }

    if (req.user.role === 'teacher') {
      filter.createdBy = req.user._id;
    }

    const exams = await Exam.find(filter)
      .populate('createdBy', 'name email role')
      .sort({ startTime: 1, createdAt: -1 });
    const currentExams = await Promise.all(
      exams.map((exam) => synchronizeExamLifecycle(exam))
    );
    const visibleExams = currentExams.filter((exam) => {
      if (
        req.user.role === 'student' &&
        !['published', 'ongoing'].includes(exam.status)
      ) {
        return false;
      }
      return status === undefined || exam.status === status;
    });

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Exams retrieved successfully',
      data: {
        count: visibleExams.length,
        exams: visibleExams,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Get single exam details by ID
 * @route   GET /api/exams/:id
 * @access  Private (Student [published only], Teacher [own], Admin [all])
 */
const getExamById = async (req, res, next) => {
  try {
    assertValidObjectId(req.params.id, 'exam');

    let exam = await Exam.findById(req.params.id).populate(
      'createdBy',
      'name email role'
    );
    if (!exam) {
      return next(new AppError('Exam not found', 404));
    }
    exam = await synchronizeExamLifecycle(exam);

    if (req.user.role === 'student') {
      if (!['published', 'ongoing'].includes(exam.status)) {
        return next(new AppError('Exam not found', 404));
      }
    } else {
      assertCanManageExam(exam, req.user);
    }

    const questionCount = await Question.countDocuments({ exam: exam._id });

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Exam retrieved successfully',
      data: {
        exam,
        questionCount,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Update an existing exam
 * @route   PUT/PATCH /api/exams/:id
 * @access  Private (Teacher [own], Admin [all])
 */
const updateExam = async (req, res, next) => {
  try {
    assertValidObjectId(req.params.id, 'exam');
    const existingExam = await Exam.findById(req.params.id);
    if (!existingExam) {
      return next(new AppError('Exam not found', 404));
    }
    assertCanManageExam(existingExam, req.user);
    const override = req.query.override === 'true';
    const exam = await withExamMutationLock({
      examId: req.params.id,
      user: req.user,
      override,
      operationName: 'exam update',
      operation: async (lockedExam) => {
        assertCanManageExam(lockedExam, req.user);
        const previousStatus = lockedExam.status;
        const requestedStatus = req.body.status;
        const statusTransitions = {
          draft: ['draft', 'published', 'archived'],
          published: ['draft', 'published', 'completed', 'archived'],
          ongoing: ['ongoing', 'completed', 'archived'],
          completed: ['completed', 'archived'],
          archived: ['archived', 'draft', 'published'],
        };
        if (
          requestedStatus &&
          !statusTransitions[previousStatus]?.includes(requestedStatus)
        ) {
          throw new AppError(
            `Cannot transition exam from ${previousStatus} to ${requestedStatus}`,
            409
          );
        }

        for (const field of UPDATABLE_EXAM_FIELDS) {
          if (req.body[field] === undefined) continue;

          if (field === 'title' || field === 'description') {
            lockedExam[field] = req.body[field].trim();
          } else if (field === 'startTime' || field === 'endTime') {
            lockedExam[field] = new Date(req.body[field]);
          } else {
            lockedExam[field] = req.body[field];
          }
        }

        if (requestedStatus === 'completed' && new Date() < lockedExam.endTime) {
          throw new AppError(
            'An exam cannot be completed before its scheduled end time',
            400
          );
        }
        if (req.body.status === 'ongoing') {
          throw new AppError('Ongoing status is managed by the exam lifecycle', 400);
        }

        assertValidExamWindow({
          startTime: lockedExam.startTime,
          endTime: lockedExam.endTime,
          duration: lockedExam.duration,
        });

        const allocatedMarks = await getExamQuestionsMarksTotal(
          Question,
          lockedExam._id
        );
        if (lockedExam.totalMarks < allocatedMarks) {
          throw new AppError(
            `Exam totalMarks (${lockedExam.totalMarks}) cannot be less than existing question marks (${allocatedMarks})`,
            400
          );
        }

        if (lockedExam.status === 'published') {
          const questionCount = await Question.countDocuments({
            exam: lockedExam._id,
          });
          if (questionCount === 0) {
            throw new AppError('Cannot publish an exam that has no questions', 400);
          }
        }

        await lockedExam.save();
        return lockedExam;
      },
    });

    return sendSuccess(res, {
      statusCode: 200,
      message: override
        ? 'Exam updated successfully with explicit admin override'
        : 'Exam updated successfully',
      data: { exam, overrideApplied: override },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Delete an exam and all its associated questions
 * @route   DELETE /api/exams/:id
 * @access  Private (Teacher [own], Admin [all])
 */
const deleteExam = async (req, res, next) => {
  try {
    assertValidObjectId(req.params.id, 'exam');
    const existingExam = await Exam.findById(req.params.id);
    if (!existingExam) {
      return next(new AppError('Exam not found', 404));
    }
    assertCanManageExam(existingExam, req.user);
    await withExamMutationLock({
      examId: req.params.id,
      user: req.user,
      override: req.query.override === 'true',
      operationName: 'exam deletion',
      allowAdminOverride: false,
      operation: async (exam) => {
        assertCanManageExam(exam, req.user);
        await Question.deleteMany({ exam: exam._id });
        await exam.deleteOne();
      },
    });

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Exam and associated questions deleted successfully',
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  createExam,
  getAllExams,
  getExamById,
  updateExam,
  deleteExam,
};
