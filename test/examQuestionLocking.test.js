process.env.JWT_ACCESS_SECRET = 'exam-lock-test-access-secret';
process.env.JWT_REFRESH_SECRET = 'exam-lock-test-refresh-secret';
process.env.NODE_ENV = 'test';

const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const mongoose = require('mongoose');
const User = require('../models/User');
const Exam = require('../models/Exam');
const Question = require('../models/Question');
const ExamAttempt = require('../models/ExamAttempt');
const Submission = require('../models/Submission');
const app = require('../app');
const { generateAccessToken } = require('../utils/jwt');
const { withExamMutationLock } = require('../utils/examMutationLock');

const users = new Map();
const exams = new Map();
const questions = new Map();
const attempts = new Map();
const submissions = new Map();

const originalMethods = {
  user: {
    findById: User.findById,
  },
  exam: {
    exists: Exam.exists,
    findById: Exam.findById,
    findOneAndUpdate: Exam.findOneAndUpdate,
    updateOne: Exam.updateOne,
  },
  question: {
    aggregate: Question.aggregate,
    countDocuments: Question.countDocuments,
    create: Question.create,
    find: Question.find,
    findById: Question.findById,
  },
  attempt: {
    create: ExamAttempt.create,
    exists: ExamAttempt.exists,
    findById: ExamAttempt.findById,
    findOne: ExamAttempt.findOne,
    findOneAndUpdate: ExamAttempt.findOneAndUpdate,
  },
  submission: {
    create: Submission.create,
    exists: Submission.exists,
  },
  startSession: mongoose.startSession,
};

const idString = (id) => id.toString();
const sameId = (left, right) => idString(left) === idString(right);

const createQuery = (getValue) => {
  const query = {
    select() {
      return this;
    },
    sort() {
      return this;
    },
    populate() {
      return this;
    },
    session() {
      return this;
    },
    then(resolve, reject) {
      return Promise.resolve().then(getValue).then(resolve, reject);
  }};
  return query;
};

const matchesLifecycleFilter = (exam, filter) => {
  if (!exam || (filter._id && !sameId(exam._id, filter._id))) return false;
  if (filter.status && exam.status !== filter.status) return false;
  if (filter.startTime && exam.startTime.getTime() !== filter.startTime.getTime()) {
    return false;
  }
  if (filter.endTime && exam.endTime.getTime() !== filter.endTime.getTime()) {
    return false;
  }
  if (
    filter.mutationLockToken &&
    exam.mutationLockToken !== filter.mutationLockToken
  ) {
    return false;
  }

  if (filter.$or) {
    const matchesBranch = filter.$or.some((branch) => {
      if (branch.mutationLockExpiresAt === null) {
        return exam.mutationLockExpiresAt === null;
      }
      if (branch.mutationLockExpiresAt?.$lte) {
        return (
          exam.mutationLockExpiresAt &&
          exam.mutationLockExpiresAt <= branch.mutationLockExpiresAt.$lte
        );
      }
      return false;
    });
    if (!matchesBranch) return false;
  }
  return true;
};

const makeUser = (
  role,
  email,
  teacherApprovalStatus = role === 'teacher' ? 'approved' : 'none'
) => {
  const user = {
    _id: new mongoose.Types.ObjectId(),
    role,
    teacherApprovalStatus,
    isActive: true,
    email,
  };
  users.set(idString(user._id), user);
  return user;
};

const makeExam = (owner, fields = {}) => {
  const exam = {
    _id: new mongoose.Types.ObjectId(),
    title: 'Locked exam',
    description: '',
    status: 'published',
    duration: 30,
    totalMarks: 10,
    startTime: new Date(Date.now() - 60_000),
    endTime: new Date(Date.now() + 3_540_000),
    createdBy: owner._id,
    attemptsStartedAt: null,
    mutationLockToken: null,
    mutationLockExpiresAt: null,
    ...fields,
    async save() {
      exams.set(idString(this._id), this);
      return this;
    },
    async deleteOne() {
      exams.delete(idString(this._id));
    },
  };
  exams.set(idString(exam._id), exam);
  return exam;
};

const makeQuestion = (exam, owner, fields = {}) => {
  const question = {
    _id: new mongoose.Types.ObjectId(),
    exam: exam._id,
    questionText: 'Original prompt',
    questionType: 'MCQ',
    options: ['A', 'B'],
    correctAnswer: 'A',
    marks: 5,
    negativeMarks: 0,
    createdBy: owner._id,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...fields,
    async save() {
      questions.set(idString(this._id), this);
      return this;
    },
    async deleteOne() {
      questions.delete(idString(this._id));
    },
  };
  questions.set(idString(question._id), question);
  return question;
};

const matchesAttemptFilter = (attempt, filter) => {
  if (filter.exam && !sameId(attempt.exam, filter.exam)) return false;
  if (filter.student && !sameId(attempt.student, filter.student)) return false;
  if (filter.status && attempt.status !== filter.status) return false;
  if (filter['questionSnapshots.question']) {
    return attempt.questionSnapshots.some((snapshot) =>
      sameId(snapshot.question, filter['questionSnapshots.question'])
    );
  }
  return true;
};

const hasIncompleteSnapshot = (record, clauses, field) =>
  clauses.some((clause) => {
    if (
      field === 'answers.questionSnapshot' &&
      clause[field]?.$exists === false
    ) {
      return record.answers.some((answer) => !answer.questionSnapshot);
    }
    if (clause[field]?.$exists === false) return !record[field];
    if (clause[field]?.$size === 0) return record[field]?.length === 0;
    if (field === 'answers.questionSnapshot') {
      return record.answers.some((answer) => !answer.questionSnapshot);
    }
    return false;
  });

const makeSnapshotAnswer = (answer) => ({
  ...answer,
  questionSnapshot: { ...answer.questionSnapshot },
});

const makeAttempt = (fields) => {
  const attempt = {
    _id: new mongoose.Types.ObjectId(),
    ...fields,
    async save() {
      attempts.set(idString(this._id), this);
      return this;
    },
    toJSON() {
      return {
        ...this,
        questionSnapshots: this.questionSnapshots.map((snapshot) => {
          const safeSnapshot = { ...snapshot };
          delete safeSnapshot.correctAnswer;
          return safeSnapshot;
        }),
      };
    },
  };
  attempts.set(idString(attempt._id), attempt);
  return attempt;
};

const makeSubmission = (fields) => {
  const submission = {
    _id: new mongoose.Types.ObjectId(),
    ...fields,
    answers: fields.answers.map(makeSnapshotAnswer),
  };
  submissions.set(idString(submission._id), submission);
  return submission;
};

const sendRequest = async (server, path, { method = 'GET', token, body } = {}) => {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
};

let server;
let teacher;
let otherTeacher;
let student;
let admin;
let exam;
let firstQuestion;
let secondQuestion;

before(async () => {
  teacher = makeUser('teacher', 'teacher@example.test', 'pending');
  otherTeacher = makeUser('teacher', 'other-teacher@example.test', 'rejected');
  student = makeUser('student', 'student@example.test');
  admin = makeUser('admin', 'admin@example.test');
  exam = makeExam(teacher, { totalMarks: 10 });
  firstQuestion = makeQuestion(exam, teacher);
  secondQuestion = makeQuestion(exam, teacher, {
    questionText: 'Second prompt',
  });

  User.findById = (id) =>
    createQuery(() => users.get(idString(id)) || null);

  Exam.findById = (id) => createQuery(() => exams.get(idString(id)) || null);
  Exam.exists = async (filter) => exams.has(idString(filter._id)) || null;
  Exam.findOneAndUpdate = async (filter, update) => {
    const currentExam = exams.get(idString(filter._id));
    if (!matchesLifecycleFilter(currentExam, filter)) return null;
    Object.assign(currentExam, update.$set);
    return currentExam;
  };
  Exam.updateOne = async (filter, update) => {
    const currentExam = exams.get(idString(filter._id));
    if (
      !currentExam ||
      currentExam.mutationLockToken !== filter.mutationLockToken
    ) {
      return { matchedCount: 0 };
    }
    Object.assign(currentExam, update.$set);
    return { matchedCount: 1 };
  };

  Question.find = (filter) =>
    createQuery(() =>
      Array.from(questions.values()).filter(
        (question) =>
          !filter.exam || sameId(question.exam, filter.exam)
      )
    );
  Question.findById = (id) =>
    createQuery(() => questions.get(idString(id)) || null);
  Question.aggregate = async ([matchStage]) => {
    const match = matchStage.$match;
    const total = Array.from(questions.values())
      .filter((question) => sameId(question.exam, match.exam))
      .filter(
        (question) =>
          !match._id?.$ne || !sameId(question._id, match._id.$ne)
      )
      .reduce((sum, question) => sum + question.marks, 0);
    return total ? [{ total }] : [];
  };
  Question.countDocuments = async ({ exam: examId }) =>
    Array.from(questions.values()).filter((question) =>
      sameId(question.exam, examId)
    ).length;
  Question.create = async (fields) =>
    makeQuestion(
      exams.get(idString(fields.exam)) || exam,
      users.get(idString(fields.createdBy)) || teacher,
      fields
    );

  ExamAttempt.exists = async (filter) => {
    const matches = Array.from(attempts.values()).filter((attempt) =>
      filter.exam ? sameId(attempt.exam, filter.exam) : true
    );
    if (filter.$or) {
      return (
        matches.find((attempt) =>
          hasIncompleteSnapshot(attempt, filter.$or, 'questionSnapshots') ||
          filter.$or.some((clause) => clause.examSnapshot?.$exists === false) &&
            !attempt.examSnapshot
        ) || null
      );
    }
    return matches[0] || null;
  };
  ExamAttempt.findOne = async (filter) =>
    Array.from(attempts.values()).find((attempt) =>
      matchesAttemptFilter(attempt, filter)
    ) || null;
  ExamAttempt.create = async (fields) => makeAttempt(fields);
  ExamAttempt.findById = (id) =>
    createQuery(() => attempts.get(idString(id)) || null);
  ExamAttempt.findOneAndUpdate = (filter, update) =>
    createQuery(() => {
      const clauses = filter.$and || [filter];
      const idClause = clauses.find((clause) => clause._id);
      const attempt = attempts.get(idString(idClause?._id));
      if (!attempt) return null;
      for (const clause of clauses) {
        if (clause.status && attempt.status !== clause.status) return null;
        if (
          clause.expiresAt?.$gt &&
          attempt.expiresAt <= clause.expiresAt.$gt
        ) {
          return null;
        }
        if (clause.answerRevision !== undefined) {
          if (attempt.answerRevision !== clause.answerRevision) return null;
        }
        if (clause.$or?.some((condition) => condition.answerRevision !== undefined)) {
          const revisionMatches = clause.$or.some((condition) =>
            condition.answerRevision?.$exists === false
              ? attempt.answerRevision === undefined
              : attempt.answerRevision === condition.answerRevision
          );
          if (!revisionMatches) return null;
        }
      }
      Object.assign(attempt, update.$set);
      for (const [field, value] of Object.entries(update.$inc || {})) {
        attempt[field] = (attempt[field] || 0) + value;
      }
      return attempt;
    });

  Submission.exists = async (filter) => {
    const matching = Array.from(submissions.values()).filter((submission) =>
      sameId(submission.exam, filter.exam)
    );
    if (filter.$or) {
      return (
        matching.find((submission) =>
          hasIncompleteSnapshot(submission, filter.$or, 'examSnapshot') ||
          hasIncompleteSnapshot(submission, filter.$or, 'answers.questionSnapshot')
        ) || null
      );
    }
    return matching[0] || null;
  };
  Submission.create = async ([fields]) => [makeSubmission(fields)];
  mongoose.startSession = async () => ({
    withTransaction: async (operation) => operation(),
    endSession: async () => {},
  });

  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
});

after(async () => {
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  );
  User.findById = originalMethods.user.findById;
  Object.assign(Exam, originalMethods.exam);
  Object.assign(Question, originalMethods.question);
  Object.assign(ExamAttempt, originalMethods.attempt);
  Object.assign(Submission, originalMethods.submission);
  mongoose.startSession = originalMethods.startSession;
});

test('attempt start locks question and grading data while snapshots preserve history', async () => {
  const teacherToken = generateAccessToken(teacher);
  const otherTeacherToken = generateAccessToken(otherTeacher);
  const studentToken = generateAccessToken(student);
  const adminToken = generateAccessToken(admin);

  const futureExam = makeExam(teacher, {
    startTime: new Date(Date.now() + 60_000),
    endTime: new Date(Date.now() + 3_660_000),
  });
  makeQuestion(futureExam, teacher);
  const earlyStart = await sendRequest(server, '/api/attempts/start', {
    method: 'POST',
    token: studentToken,
    body: { examId: idString(futureExam._id) },
  });
  assert.equal(earlyStart.status, 400);
  const endedExam = makeExam(teacher, {
    startTime: new Date(Date.now() - 3_600_000),
    endTime: new Date(Date.now() - 1_800_000),
  });
  makeQuestion(endedExam, teacher);
  const lateStart = await sendRequest(server, '/api/attempts/start', {
    method: 'POST',
    token: studentToken,
    body: { examId: idString(endedExam._id) },
  });
  assert.equal(lateStart.status, 400);
  assert.equal(endedExam.status, 'completed');

  const preAttemptEdit = await sendRequest(
    server,
    `/api/questions/${firstQuestion._id}`,
    {
      method: 'PATCH',
      token: teacherToken,
      body: { questionText: 'Edited before attempt' },
    }
  );
  assert.equal(preAttemptEdit.status, 200);
  assert.equal(firstQuestion.questionText, 'Edited before attempt');

  const draftExam = makeExam(teacher, { status: 'draft', totalMarks: 5 });
  const preAttemptQuestionAdd = await sendRequest(
    server,
    `/api/exams/${draftExam._id}/questions`,
    {
      method: 'POST',
      token: teacherToken,
      body: {
        questionText: 'Added before any attempts',
        options: ['A', 'B'],
        correctAnswer: 'A',
        marks: 5,
      },
    }
  );
  assert.equal(preAttemptQuestionAdd.status, 201);

  const rejectedTeacherExam = makeExam(otherTeacher, {
    status: 'draft',
    totalMarks: 5,
  });
  const rejectedTeacherQuestionAdd = await sendRequest(
    server,
    `/api/exams/${rejectedTeacherExam._id}/questions`,
    {
      method: 'POST',
      token: otherTeacherToken,
      body: {
        questionText: 'Added by a rejected-status teacher',
        options: ['A', 'B'],
        correctAnswer: 'A',
        marks: 5,
      },
    }
  );
  assert.equal(rejectedTeacherQuestionAdd.status, 201);

  const unauthorizedTeacherEdit = await sendRequest(
    server,
    `/api/exams/${exam._id}`,
    {
      method: 'PATCH',
      token: otherTeacherToken,
      body: { totalMarks: 15 },
    }
  );
  assert.equal(unauthorizedTeacherEdit.status, 403);

  const unauthorizedQuestionEdit = await sendRequest(
    server,
    `/api/questions/${firstQuestion._id}`,
    {
      method: 'PATCH',
      token: otherTeacherToken,
      body: { questionText: 'Other teacher edit' },
    }
  );
  assert.equal(unauthorizedQuestionEdit.status, 403);

  let releaseMutation;
  const pendingMutation = withExamMutationLock({
    examId: exam._id,
    user: teacher,
    operation: () =>
      new Promise((resolve) => {
        releaseMutation = resolve;
      }),
  });
  while (!releaseMutation) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  const concurrentStart = await sendRequest(server, '/api/attempts/start', {
    method: 'POST',
    token: studentToken,
    body: { examId: idString(exam._id) },
  });
  assert.equal(concurrentStart.status, 409);
  releaseMutation();
  await pendingMutation;

  const start = await sendRequest(server, '/api/attempts/start', {
    method: 'POST',
    token: studentToken,
    body: { examId: idString(exam._id) },
  });
  assert.equal(start.status, 201);
  assert.equal(start.body.data.attempt.questionSnapshots.length, 2);
  assert.equal(
    'correctAnswer' in start.body.data.attempt.questionSnapshots[0],
    false
  );
  assert.equal(exam.status, 'ongoing');
  const attemptId = start.body.data.attempt._id;
  const attempt = attempts.get(attemptId);
  assert.equal(attempt.questionSnapshots[0].questionText, 'Edited before attempt');

  const studentQuestions = await sendRequest(
    server,
    `/api/exams/${exam._id}/questions`,
    { token: studentToken }
  );
  assert.equal(studentQuestions.status, 200);
  assert.equal(studentQuestions.body.data.count, 2);
  assert.equal('correctAnswer' in studentQuestions.body.data.questions[0], false);

  const lockedQuestionEdit = await sendRequest(
    server,
    `/api/questions/${firstQuestion._id}`,
    {
      method: 'PATCH',
      token: teacherToken,
      body: { questionText: 'Changed after start' },
    }
  );
  assert.equal(lockedQuestionEdit.status, 409);

  const lockedQuestionDelete = await sendRequest(
    server,
    `/api/exams/${exam._id}/questions/${firstQuestion._id}`,
    { method: 'DELETE', token: teacherToken }
  );
  assert.equal(lockedQuestionDelete.status, 409);

  const lockedQuestionCreate = await sendRequest(
    server,
    `/api/exams/${exam._id}/questions`,
    {
      method: 'POST',
      token: teacherToken,
      body: {
        questionText: 'New question',
        options: ['A', 'B'],
        correctAnswer: 'A',
        marks: 1,
      },
    }
  );
  assert.equal(lockedQuestionCreate.status, 409);

  const lockedExamMarks = await sendRequest(
    server,
    `/api/exams/${exam._id}`,
    {
      method: 'PATCH',
      token: teacherToken,
      body: { totalMarks: 12 },
    }
  );
  assert.equal(lockedExamMarks.status, 409);

  const overrideQuestion = await sendRequest(
    server,
    `/api/questions/${firstQuestion._id}?override=true`,
    {
      method: 'PATCH',
      token: adminToken,
      body: {
        questionText: 'Admin revised text',
        correctAnswer: 'B',
        marks: 2,
      },
    }
  );
  assert.equal(overrideQuestion.status, 200);
  assert.equal(attempt.questionSnapshots[0].questionText, 'Edited before attempt');
  assert.equal(attempt.questionSnapshots[0].correctAnswer, 'A');

  const overrideExamMarks = await sendRequest(
    server,
    `/api/exams/${exam._id}?override=true`,
    {
      method: 'PATCH',
      token: adminToken,
      body: { totalMarks: 12 },
    }
  );
  assert.equal(overrideExamMarks.status, 200);

  const savedAnswer = await sendRequest(
    server,
    `/api/attempts/${attemptId}/answers`,
    {
      method: 'PUT',
      token: studentToken,
      body: {
        questionId: idString(firstQuestion._id),
        selectedOption: 'A',
      },
    }
  );
  assert.equal(savedAnswer.status, 200);

  const submitted = await sendRequest(server, '/api/submissions', {
    method: 'POST',
    token: studentToken,
    body: { attemptId: idString(attemptId) },
  });
  assert.equal(submitted.status, 201);
  const submission = submissions.get(
    idString(submitted.body.data.submission._id)
  );
  assert.equal(submission.obtainedMarks, 5);
  assert.equal(submission.totalMarks, 10);
  assert.equal(submission.examSnapshot.totalMarks, 10);
  assert.equal(
    submission.answers[0].questionSnapshot.questionText,
    'Edited before attempt'
  );
  assert.equal(submission.answers[0].questionSnapshot.marks, 5);
  assert.equal(submission.answers[0].correctAnswer, 'A');

  const legacyExam = makeExam(teacher);
  const legacyQuestion = makeQuestion(legacyExam, teacher);
  makeAttempt({
    exam: legacyExam._id,
    student: student._id,
    startedAt: new Date(Date.now() - 10_000),
    expiresAt: new Date(Date.now() + 60_000),
    status: 'submitted',
    answers: [],
  });
  const blockedLegacyOverride = await sendRequest(
    server,
    `/api/questions/${legacyQuestion._id}?override=true`,
    {
      method: 'PATCH',
      token: adminToken,
      body: { questionText: 'Cannot reconstruct old history' },
    }
  );
  assert.equal(blockedLegacyOverride.status, 409);

  const laterOverride = await sendRequest(
    server,
    `/api/questions/${secondQuestion._id}?override=true`,
    {
      method: 'PATCH',
      token: adminToken,
      body: { questionText: 'Changed historical live question' },
    }
  );
  assert.equal(laterOverride.status, 200);
  assert.equal(
    submission.answers[1].questionSnapshot.questionText,
    'Second prompt'
  );
  assert.equal(submission.totalMarks, 10);
});

test('snapshot schemas validate and do not expose correct answers in attempts', async () => {
  const attempt = new ExamAttempt({
    exam: exam._id,
    student: student._id,
    startedAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
    questionSnapshots: [
      {
        question: firstQuestion._id,
        questionText: firstQuestion.questionText,
        questionType: 'MCQ',
        options: ['A', 'B'],
        correctAnswer: 'A',
        marks: 5,
        negativeMarks: 0,
      },
    ],
    examSnapshot: {
      title: exam.title,
      totalMarks: exam.totalMarks,
      duration: exam.duration,
      startTime: exam.startTime,
      endTime: exam.endTime,
    },
  });
  await attempt.validate();
  assert.equal(
    'correctAnswer' in attempt.toJSON().questionSnapshots[0],
    false
  );

  const submission = new Submission({
    attempt: new mongoose.Types.ObjectId(),
    exam: exam._id,
    student: student._id,
    answers: [
      {
        question: firstQuestion._id,
        selectedOption: 'A',
        correctAnswer: 'A',
        isCorrect: true,
        marksAwarded: 5,
        questionSnapshot: {
          questionId: firstQuestion._id,
          questionText: firstQuestion.questionText,
          questionType: 'MCQ',
          options: ['A', 'B'],
          marks: 5,
          negativeMarks: 0,
        },
      },
    ],
    totalQuestions: 1,
    attemptedCount: 1,
    correctCount: 1,
    incorrectCount: 0,
    unansweredCount: 0,
    totalMarks: 5,
    obtainedMarks: 5,
    percentage: 100,
    submittedAt: new Date(),
    examSnapshot: {
      title: exam.title,
      totalMarks: 10,
      duration: exam.duration,
      startTime: exam.startTime,
      endTime: exam.endTime,
    },
  });
  await submission.validate();
});
