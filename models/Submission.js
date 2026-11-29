const mongoose = require('mongoose');

const SUBMISSION_TYPES = ['manual', 'auto'];
const RESULT_STATUSES = ['submitted', 'evaluated', 'published'];

const reviewChangeSchema = new mongoose.Schema(
  {
    questionId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    previousMarks: {
      type: Number,
      required: true,
    },
    newMarks: {
      type: Number,
      required: true,
    },
    previousFeedback: {
      type: String,
      default: '',
    },
    newFeedback: {
      type: String,
      default: '',
    },
  },
  { _id: false }
);

const reviewHistorySchema = new mongoose.Schema(
  {
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    action: {
      type: String,
      enum: ['evaluated', 'published', 'admin_override'],
      required: true,
    },
    previousStatus: {
      type: String,
      enum: RESULT_STATUSES,
      required: true,
    },
    newStatus: {
      type: String,
      enum: RESULT_STATUSES,
      required: true,
    },
    previousObtainedMarks: {
      type: Number,
      required: true,
    },
    newObtainedMarks: {
      type: Number,
      required: true,
    },
    changes: {
      type: [reviewChangeSchema],
      default: [],
    },
    changedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const questionSnapshotSchema = new mongoose.Schema(
  {
    questionId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    questionText: {
      type: String,
      required: true,
    },
    questionType: {
      type: String,
      required: true,
    },
    options: {
      type: [String],
      required: true,
    },
    marks: {
      type: Number,
      required: true,
    },
    negativeMarks: {
      type: Number,
      required: true,
    },
  },
  { _id: false }
);

const examSnapshotSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    totalMarks: { type: Number, required: true },
    duration: { type: Number, required: true },
    startTime: { type: Date, required: true },
    endTime: { type: Date, required: true },
  },
  { _id: false }
);

const gradedAnswerSchema = new mongoose.Schema(
  {
    question: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Question',
      required: true,
    },
    selectedOption: {
      type: String,
      default: null,
    },
    correctAnswer: {
      type: String,
      required: true,
    },
    isCorrect: {
      type: Boolean,
      required: true,
    },
    marksAwarded: {
      type: Number,
      required: true,
    },
    autoMarksAwarded: {
      type: Number,
      default: undefined,
    },
    feedback: {
      type: String,
      trim: true,
      maxlength: [2000, 'Answer feedback cannot exceed 2000 characters'],
      default: '',
    },
    questionSnapshot: {
      type: questionSnapshotSchema,
      default: undefined,
    },
  },
  { _id: false }
);

const submissionSchema = new mongoose.Schema(
  {
    attempt: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ExamAttempt',
      required: [true, 'Attempt reference is required'],
      unique: true,
    },
    exam: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Exam',
      required: [true, 'Exam reference is required'],
      index: true,
    },
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Student reference is required'],
      index: true,
    },
    answers: {
      type: [gradedAnswerSchema],
      default: [],
    },
    totalQuestions: {
      type: Number,
      required: true,
      min: 0,
    },
    attemptedCount: {
      type: Number,
      required: true,
      min: 0,
    },
    correctCount: {
      type: Number,
      required: true,
      min: 0,
    },
    incorrectCount: {
      type: Number,
      required: true,
      min: 0,
    },
    unansweredCount: {
      type: Number,
      required: true,
      min: 0,
    },
    totalMarks: {
      type: Number,
      required: true,
      min: 0,
    },
    obtainedMarks: {
      type: Number,
      required: true,
    },
    percentage: {
      type: Number,
      required: true,
    },
    submissionType: {
      type: String,
      enum: {
        values: SUBMISSION_TYPES,
        message: 'Submission type must be manual or auto',
      },
      default: 'manual',
    },
    submittedAt: {
      type: Date,
      required: true,
    },
    examSnapshot: {
      type: examSnapshotSchema,
      default: undefined,
    },
    resultStatus: {
      type: String,
      enum: {
        values: RESULT_STATUSES,
        message: 'Result status must be submitted, evaluated, or published',
      },
      default: 'submitted',
      index: true,
    },
    evaluatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    evaluatedAt: {
      type: Date,
      default: null,
    },
    publishedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    publishedAt: {
      type: Date,
      default: null,
    },
    reviewRevision: {
      type: Number,
      default: 0,
      min: 0,
    },
    reviewHistory: {
      type: [reviewHistorySchema],
      default: [],
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (doc, ret) => {
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Prevent duplicate submissions for the same student and exam
submissionSchema.index({ exam: 1, student: 1 }, { unique: true });

const Submission = mongoose.model('Submission', submissionSchema);

module.exports = Submission;
module.exports.SUBMISSION_TYPES = SUBMISSION_TYPES;
module.exports.RESULT_STATUSES = RESULT_STATUSES;
