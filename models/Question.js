const mongoose = require('mongoose');

const QUESTION_TYPES = ['MCQ'];

const questionSchema = new mongoose.Schema(
  {
    exam: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Exam',
      required: [true, 'Exam reference is required'],
      index: true,
    },
    questionText: {
      type: String,
      required: [true, 'Question text is required'],
      trim: true,
      minlength: [3, 'Question text must be at least 3 characters long'],
      maxlength: [2000, 'Question text cannot exceed 2000 characters'],
    },
    questionType: {
      type: String,
      enum: {
        values: QUESTION_TYPES,
        message: 'Question type must be MCQ',
      },
      default: 'MCQ',
    },
    options: {
      type: [String],
      required: [true, 'Options are required for MCQ questions'],
      validate: [
        {
          validator: (arr) => Array.isArray(arr) && arr.length >= 2 && arr.length <= 6,
          message: 'MCQ questions must have between 2 and 6 options',
        },
        {
          validator: (arr) => {
            if (!Array.isArray(arr)) return false;
            const trimmed = arr.map((opt) => (typeof opt === 'string' ? opt.trim() : ''));
            return trimmed.every((opt) => opt.length > 0) && new Set(trimmed).size === trimmed.length;
          },
          message: 'All options must be unique non-empty strings',
        },
      ],
    },
    correctAnswer: {
      type: String,
      required: [true, 'Correct answer is required'],
      trim: true,
      select: false,
      validate: {
        validator: function validateCorrectAnswer(value) {
          if (!Array.isArray(this.options)) return false;
          const trimmedOptions = this.options.map((opt) =>
            typeof opt === 'string' ? opt.trim() : opt
          );
          return trimmedOptions.includes(value);
        },
        message: 'Correct answer must match one of the provided options',
      },
    },
    marks: {
      type: Number,
      required: [true, 'Marks are required'],
      min: [0.5, 'Marks must be at least 0.5'],
    },
    negativeMarks: {
      type: Number,
      default: 0,
      min: [0, 'Negative marks cannot be less than 0'],
      validate: {
        validator: function validateNegativeMarks(value) {
          if (typeof this.marks !== 'number') return true;
          return value <= this.marks;
        },
        message: 'Negative marks cannot exceed question marks',
      },
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Creator reference is required'],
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

const Question = mongoose.model('Question', questionSchema);

module.exports = Question;
module.exports.QUESTION_TYPES = QUESTION_TYPES;
