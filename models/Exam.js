const mongoose = require('mongoose');

const EXAM_STATUSES = ['draft', 'published', 'ongoing', 'completed', 'archived'];

const examSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Exam title is required'],
      trim: true,
      minlength: [3, 'Exam title must be at least 3 characters long'],
      maxlength: [150, 'Exam title cannot exceed 150 characters'],
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: [2000, 'Exam description cannot exceed 2000 characters'],
    },
    duration: {
      type: Number,
      required: [true, 'Exam duration (in minutes) is required'],
      min: [1, 'Exam duration must be at least 1 minute'],
      max: [1440, 'Exam duration cannot exceed 1440 minutes'],
    },
    totalMarks: {
      type: Number,
      required: [true, 'Total marks are required'],
      min: [1, 'Total marks must be at least 1'],
    },
    startTime: {
      type: Date,
      required: [true, 'Scheduled start date/time is required'],
    },
    endTime: {
      type: Date,
      required: [true, 'Scheduled end date/time is required'],
      validate: {
        validator: function validateEndTime(value) {
          if (!this.startTime || !value) return true;
          return value > this.startTime;
        },
        message: 'End time must be after start time',
      },
    },
    status: {
      type: String,
      enum: {
        values: EXAM_STATUSES,
        message: `Status must be one of: ${EXAM_STATUSES.join(', ')}`,
      },
      default: 'draft',
    },
    attemptsStartedAt: {
      type: Date,
      default: null,
    },
    mutationLockToken: {
      type: String,
      default: null,
      select: false,
    },
    mutationLockExpiresAt: {
      type: Date,
      default: null,
      select: false,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Creator reference is required'],
      index: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (doc, ret) => {
        delete ret.__v;
        delete ret.mutationLockToken;
        delete ret.mutationLockExpiresAt;
        return ret;
      },
    },
  }
);

const Exam = mongoose.model('Exam', examSchema);

module.exports = Exam;
module.exports.EXAM_STATUSES = EXAM_STATUSES;
