const mongoose = require('mongoose');

const ATTEMPT_STATUSES = ['in_progress', 'submitted', 'auto_submitted'];

const answerEntrySchema = new mongoose.Schema(
  {
    question: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Question',
      required: [true, 'Question reference is required'],
    },
    selectedOption: {
      type: String,
      trim: true,
      default: null,
    },
    answeredAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const questionSnapshotSchema = new mongoose.Schema(
  {
    question: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Question',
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
    correctAnswer: {
      type: String,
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

const examAttemptSchema = new mongoose.Schema(
  {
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
    startedAt: {
      type: Date,
      required: [true, 'Attempt start time is required'],
    },
    expiresAt: {
      type: Date,
      required: [true, 'Attempt expiration time is required'],
    },
    submittedAt: {
      type: Date,
      default: null,
    },
    status: {
      type: String,
      enum: {
        values: ATTEMPT_STATUSES,
        message: 'Status must be in_progress, submitted, or auto_submitted',
      },
      default: 'in_progress',
    },
    answers: {
      type: [answerEntrySchema],
      default: [],
    },
    answerRevision: {
      type: Number,
      default: 0,
      min: 0,
    },
    questionSnapshots: {
      type: [questionSnapshotSchema],
      default: undefined,
    },
    examSnapshot: {
      type: examSnapshotSchema,
      default: undefined,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (doc, ret) => {
        delete ret.__v;
        if (Array.isArray(ret.questionSnapshots)) {
          ret.questionSnapshots.forEach((snapshot) => {
            delete snapshot.correctAnswer;
          });
        }
        return ret;
      },
    },
  }
);

// Prevent duplicate attempts by the same student for the same exam
examAttemptSchema.index({ exam: 1, student: 1 }, { unique: true });

const ExamAttempt = mongoose.model('ExamAttempt', examAttemptSchema);

module.exports = ExamAttempt;
module.exports.ATTEMPT_STATUSES = ATTEMPT_STATUSES;
