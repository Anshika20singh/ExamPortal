process.env.JWT_ACCESS_SECRET = 'submission-results-test-access-secret';
process.env.JWT_REFRESH_SECRET = 'submission-results-test-refresh-secret';
process.env.NODE_ENV = 'test';

const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const mongoose = require('mongoose');
const app = require('../app');
const User = require('../models/User');
const Exam = require('../models/Exam');
const Question = require('../models/Question');
const ExamAttempt = require('../models/ExamAttempt');
const Submission = require('../models/Submission');
const { generateAccessToken } = require('../utils/jwt');
const { gradeAttemptAnswers } = require('../utils/submissionHelpers');

const users = new Map();
const exams = new Map();
const questions = new Map();
const attempts = new Map();
const submissions = new Map();

const originals = {
  userFindById: User.findById,
  examFindById: Exam.findById,
  questionFindById: Question.findById,
  attemptFind: ExamAttempt.find,
  attemptFindById: ExamAttempt.findById,
  attemptFindOneAndUpdate: ExamAttempt.findOneAndUpdate,
  attemptUpdateOne: ExamAttempt.updateOne,
  submissionAggregate: Submission.aggregate,
  submissionCountDocuments: Submission.countDocuments,
  submissionCreate: Submission.create,
  submissionFind: Submission.find,
  submissionFindById: Submission.findById,
  submissionFindOne: Submission.findOne,
  submissionFindOneAndUpdate: Submission.findOneAndUpdate,
  startSession: mongoose.startSession,
};

const idString = (id) => id.toString();
const sameId = (left, right) => idString(left) === idString(right);

const clone = (value, seen = new WeakMap()) => {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date || value instanceof mongoose.Types.ObjectId) {
    return value;
  }
  if (
    (value.$__ || value.isMongooseArray) &&
    typeof value.toObject === 'function'
  ) {
    return clone(value.toObject(), seen);
  }
  if (seen.has(value)) return seen.get(value);
  if (Array.isArray(value)) {
    const result = [];
    seen.set(value, result);
    for (const child of value) result.push(clone(child, seen));
    return result;
  }
  const result = {};
  seen.set(value, result);
  for (const [key, child] of Object.entries(value)) {
    if (typeof child !== 'function') result[key] = clone(child, seen);
  }
  return result;
};

const createQuery = (getValue) => {
  const populations = [];
  return {
    populate(path) {
      populations.push(path);
      return this;
    },
    sort() {
      return this;
    },
    skip() {
      return this;
    },
    limit() {
      return this;
    },
    select() {
      return this;
    },
    session() {
      return this;
    },
    then(resolve, reject) {
      return Promise.resolve()
        .then(() => getValue(populations))
        .then(resolve, reject);
    },
  };
};

const matchesValue = (actual, expected) => {
  if (actual === undefined || expected === undefined) {
    return actual === expected;
  }
  if (actual === null || expected === null) {
    return actual === expected;
  }
  if (expected && typeof expected === 'object' && !(expected instanceof Date)) {
    if ('$exists' in expected) return expected.$exists ? actual !== undefined : actual === undefined;
    if ('$lte' in expected) return actual !== undefined && actual <= expected.$lte;
    if ('$gt' in expected) return actual !== undefined && actual > expected.$gt;
    if ('$ne' in expected) return !sameId(actual, expected.$ne);
    if ('$in' in expected) return expected.$in.some((item) => sameId(actual, item));
  }
  if (actual instanceof Date && expected instanceof Date) {
    return actual.getTime() === expected.getTime();
  }
  if (typeof actual === 'object' && actual !== null && actual._id) {
    actual = actual._id;
  }
  return sameId(actual, expected);
};

const matchesFilter = (record, filter) => {
  for (const [key, expected] of Object.entries(filter || {})) {
    if (key === '$and') {
      if (!expected.every((clause) => matchesFilter(record, clause))) return false;
    } else if (key === '$or') {
      if (!expected.some((clause) => matchesFilter(record, clause))) return false;
    } else if (!matchesValue(record[key], expected)) {
      return false;
    }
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
    name: role,
  };
  users.set(idString(user._id), user);
  return user;
};

const makeExam = (owner, totalMarks = 10) => {
  const exam = {
    _id: new mongoose.Types.ObjectId(),
    title: 'Result exam',
    totalMarks,
    duration: 30,
    startTime: new Date(Date.now() - 60_000),
    endTime: new Date(Date.now() + 1_740_000),
    createdBy: owner._id,
  };
  exams.set(idString(exam._id), exam);
  return exam;
};

const makeQuestion = (exam, fields = {}) => {
  const question = {
    _id: new mongoose.Types.ObjectId(),
    exam: exam._id,
    questionText: 'Question prompt',
    questionType: 'MCQ',
    options: ['A', 'B'],
    correctAnswer: 'A',
    marks: 5,
    negativeMarks: 1,
    ...fields,
  };
  questions.set(idString(question._id), question);
  return question;
};

const makeAttempt = (student, exam, questionList, answers, expiresAt) => {
  const attempt = new ExamAttempt({
    _id: new mongoose.Types.ObjectId(),
    exam: exam._id,
    student: student._id,
    startedAt: new Date(Date.now() - 60_000),
    expiresAt,
    status: 'in_progress',
    answers,
    questionSnapshots: questionList.map((question) => ({
      question: question._id,
      questionText: question.questionText,
      questionType: question.questionType,
      options: question.options,
      correctAnswer: question.correctAnswer,
      marks: question.marks,
      negativeMarks: question.negativeMarks,
    })),
    examSnapshot: {
      title: exam.title,
      totalMarks: exam.totalMarks,
      duration: exam.duration,
      startTime: exam.startTime,
      endTime: exam.endTime,
    },
  });
  attempts.set(idString(attempt._id), attempt.toObject());
  return attempt;
};

const makeSubmissionDoc = (record, population = []) => {
  const result = clone(record);
  for (const path of population) {
    if (path === 'exam') {
      result.exam = clone(exams.get(idString(record.exam)) || record.exam);
    } else if (path === 'student') {
      result.student = clone(users.get(idString(record.student)) || record.student);
    } else if (path === 'answers.question') {
      result.answers = result.answers.map((answer) => ({
        ...answer,
        question: clone(
          questions.get(
            idString(answer.questionSnapshot?.questionId || answer.question)
          ) || answer.question
        ),
      }));
    }
  }
  result.toObject = () => clone(result);
  return result;
};

const makeSubmissionRecord = (fields) => {
  const record = {
    _id: new mongoose.Types.ObjectId(),
    resultStatus: 'submitted',
    reviewRevision: 0,
    reviewHistory: [],
    ...clone(fields),
  };
  submissions.set(idString(record._id), record);
  return record;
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
let otherStudent;
let admin;
let pendingTeacher;
let rejectedTeacher;
let exam;
let rejectedExam;
let firstQuestion;
let secondQuestion;
let attempt;
let submission;
let studentToken;
let teacherToken;
let otherTeacherToken;
let otherStudentToken;
let adminToken;

before(async () => {
  teacher = makeUser('teacher', 'owner@example.test', 'pending');
  otherTeacher = makeUser('teacher', 'other-owner@example.test');
  student = makeUser('student', 'student@example.test');
  otherStudent = makeUser('student', 'other-student@example.test');
  admin = makeUser('admin', 'admin@example.test');
  pendingTeacher = {
    ...makeUser('teacher', 'pending-teacher@example.test'),
    teacherApprovalStatus: 'pending',
  };
  users.set(idString(pendingTeacher._id), pendingTeacher);
  rejectedTeacher = makeUser(
    'teacher',
    'rejected-teacher@example.test',
    'rejected'
  );
  exam = makeExam(teacher);
  rejectedExam = makeExam(rejectedTeacher);
  firstQuestion = makeQuestion(exam, { questionText: 'First prompt' });
  secondQuestion = makeQuestion(exam, {
    questionText: 'Second prompt',
    correctAnswer: 'B',
    negativeMarks: 0,
  });
  attempt = makeAttempt(
    student,
    exam,
    [firstQuestion, secondQuestion],
    [
      { question: firstQuestion._id, selectedOption: 'B', answeredAt: new Date() },
      { question: secondQuestion._id, selectedOption: 'B', answeredAt: new Date() },
    ],
    new Date(Date.now() + 60_000)
  );

  User.findById = (id) =>
    createQuery(() => users.get(idString(id)) || null);
  Exam.findById = (id) =>
    createQuery(() => exams.get(idString(id)) || null);
  Question.findById = (id) =>
    createQuery(() => questions.get(idString(id)) || null);

  ExamAttempt.findById = (id) =>
    createQuery(() => {
      const record = attempts.get(idString(id));
      return record ? ExamAttempt.hydrate(record) : null;
    });
  ExamAttempt.find = (filter) =>
    createQuery(() =>
      Array.from(attempts.values())
        .filter((record) => matchesFilter(record, filter))
        .map(({ _id }) => ({ _id }))
    );
  ExamAttempt.findOneAndUpdate = (filter, update) =>
    createQuery(() => {
      const idClause =
        filter._id || filter.$and?.find((clause) => clause._id)?._id;
      const record = attempts.get(idString(idClause));
      if (!record || !matchesFilter(record, filter)) return null;
      Object.assign(record, clone(update.$set || {}));
      for (const [field, value] of Object.entries(update.$inc || {})) {
        record[field] = (record[field] || 0) + value;
      }
      return ExamAttempt.hydrate(record);
    });
  ExamAttempt.updateOne = async (filter, update) => {
    const record = attempts.get(idString(filter._id));
    if (!record || record.status !== filter.status) return { matchedCount: 0 };
    Object.assign(record, clone(update.$set || {}));
    return { matchedCount: 1 };
  };

  Submission.findById = (id) =>
    createQuery((population) => {
      const record = submissions.get(idString(id));
      return record ? makeSubmissionDoc(record, population) : null;
    });
  Submission.find = (filter) =>
    createQuery((population) =>
      Array.from(submissions.values())
        .filter((record) => matchesFilter(record, filter))
        .map((record) => makeSubmissionDoc(record, population))
    );
  Submission.findOne = (filter) =>
    createQuery(() => {
      const record = Array.from(submissions.values()).find((item) =>
        matchesFilter(item, filter)
      );
      return record ? makeSubmissionDoc(record) : null;
    });
  Submission.countDocuments = async (filter) =>
    Array.from(submissions.values()).filter((record) =>
      matchesFilter(record, filter)
    ).length;
  Submission.findOneAndUpdate = (filter, update) => {
    const record = Array.from(submissions.values()).find((item) =>
      matchesFilter(item, filter)
    );
    if (!record) return createQuery(() => null);
    Object.assign(record, clone(update.$set || {}));
    for (const [field, value] of Object.entries(update.$inc || {})) {
      record[field] = (record[field] || 0) + value;
    }
    for (const [field, value] of Object.entries(update.$push || {})) {
      record[field] = [...(record[field] || []), clone(value)];
    }
    return createQuery(() => makeSubmissionDoc(record));
  };
  Submission.create = async ([fields]) => {
    const duplicate = Array.from(submissions.values()).some(
      (record) =>
        sameId(record.attempt, fields.attempt) ||
        (sameId(record.exam, fields.exam) &&
          sameId(record.student, fields.student))
    );
    if (duplicate) {
      const error = new Error('Duplicate submission');
      error.code = 11000;
      throw error;
    }
    return [makeSubmissionDoc(makeSubmissionRecord(fields))];
  };
  Submission.aggregate = async () => {
    const all = Array.from(submissions.values());
    const result = {
      totalSubmissions: all.length,
      averagePercentage: all.length
        ? Number(
            (
              all.reduce((sum, item) => sum + item.percentage, 0) / all.length
            ).toFixed(2)
          )
        : 0,
      submitted: all.filter((item) => !item.resultStatus || item.resultStatus === 'submitted').length,
      evaluated: all.filter((item) => item.resultStatus === 'evaluated').length,
      published: all.filter((item) => item.resultStatus === 'published').length,
    };
    return all.length ? [result] : [];
  };

  mongoose.startSession = async () => {
    const session = {};
    return {
      withTransaction: async (operation) => operation(session),
      endSession: async () => {},
    };
  };

  studentToken = generateAccessToken(student);
  teacherToken = generateAccessToken(teacher);
  otherTeacherToken = generateAccessToken(otherTeacher);
  otherStudentToken = generateAccessToken(otherStudent);
  adminToken = generateAccessToken(admin);

  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
});

after(async () => {
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  );
  User.findById = originals.userFindById;
  Exam.findById = originals.examFindById;
  Question.findById = originals.questionFindById;
  ExamAttempt.find = originals.attemptFind;
  ExamAttempt.findById = originals.attemptFindById;
  ExamAttempt.findOneAndUpdate = originals.attemptFindOneAndUpdate;
  ExamAttempt.updateOne = originals.attemptUpdateOne;
  Submission.aggregate = originals.submissionAggregate;
  Submission.countDocuments = originals.submissionCountDocuments;
  Submission.create = originals.submissionCreate;
  Submission.find = originals.submissionFind;
  Submission.findById = originals.submissionFindById;
  Submission.findOne = originals.submissionFindOne;
  Submission.findOneAndUpdate = originals.submissionFindOneAndUpdate;
  mongoose.startSession = originals.startSession;
});

test('submission, review, privacy, expiry, and concurrency flows', async () => {
  const safeAttempt = new ExamAttempt({
    exam: exam._id,
    student: student._id,
    startedAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
    questionSnapshots: [
      {
        question: firstQuestion._id,
        questionText: firstQuestion.questionText,
        questionType: 'MCQ',
        options: firstQuestion.options,
        correctAnswer: firstQuestion.correctAnswer,
        marks: firstQuestion.marks,
        negativeMarks: firstQuestion.negativeMarks,
      },
    ],
  }).toJSON();
  assert.equal('correctAnswer' in safeAttempt.questionSnapshots[0], false);
  const activeAttemptView = await sendRequest(
    server,
    `/api/attempts/${attempt._id}`,
    { token: studentToken }
  );
  assert.equal(activeAttemptView.status, 200);
  assert.equal(
    'correctAnswer' in activeAttemptView.body.data.attempt.questionSnapshots[0],
    false
  );
  firstQuestion.correctAnswer = 'B';
  firstQuestion.marks = 9;
  firstQuestion.questionText = 'Mutable live question';

  const pendingTeacherReview = await sendRequest(
    server,
    `/api/submissions/exam/${exam._id}`,
    { token: generateAccessToken(pendingTeacher) }
  );
  assert.equal(pendingTeacherReview.status, 403);

  const rejectedTeacherReview = await sendRequest(
    server,
    `/api/submissions/exam/${rejectedExam._id}`,
    { token: generateAccessToken(rejectedTeacher) }
  );
  assert.equal(rejectedTeacherReview.status, 200);

  const injectedScore = await sendRequest(server, '/api/submissions', {
    method: 'POST',
    token: studentToken,
    body: { attemptId: idString(attempt._id), obtainedMarks: 100 },
  });
  assert.equal(injectedScore.status, 400);

  const submitted = await sendRequest(server, '/api/submissions', {
    method: 'POST',
    token: studentToken,
    body: { attemptId: idString(attempt._id) },
  });
  assert.equal(submitted.status, 201);
  submission = Array.from(submissions.values()).find((record) =>
    sameId(record.attempt, attempt._id)
  );
  assert.equal(submission.obtainedMarks, 4);
  assert.equal(submission.percentage, 40);
  assert.equal(submission.resultStatus, 'submitted');
  assert.equal(submission.submissionType, 'manual');
  assert.equal(submission.answers[0].marksAwarded, -1);
  assert.equal(submission.answers[0].autoMarksAwarded, -1);
  assert.equal(attempt.status, 'in_progress');
  assert.equal(attempts.get(idString(attempt._id)).status, 'submitted');

  const repeatedSubmit = await sendRequest(server, '/api/submissions', {
    method: 'POST',
    token: studentToken,
    body: { attemptId: idString(attempt._id) },
  });
  assert.equal(repeatedSubmit.status, 409);
  assert.equal(submissions.size, 1);

  const myResults = await sendRequest(server, '/api/submissions/my', {
    token: studentToken,
  });
  assert.equal(myResults.status, 200);
  assert.equal(myResults.body.data.submissions[0].examTitle, exam.title);
  assert.equal(myResults.body.data.submissions[0].submissionTime, submission.submittedAt.toISOString());
  assert.equal(myResults.body.data.submissions[0].totalMarks, 10);
  assert.equal(myResults.body.data.submissions[0].obtainedMarks, 4);
  assert.equal(myResults.body.data.submissions[0].percentage, 40);
  assert.equal(myResults.body.data.submissions[0].resultStatus, 'submitted');

  const privateResult = await sendRequest(
    server,
    `/api/submissions/${submission._id}`,
    { token: otherStudentToken }
  );
  assert.equal(privateResult.status, 403);

  const ownerReviewList = await sendRequest(
    server,
    `/api/submissions/exam/${exam._id}`,
    { token: teacherToken }
  );
  assert.equal(ownerReviewList.status, 200);
  assert.equal(ownerReviewList.body.data.submissions.length, 1);
  assert.equal(
    ownerReviewList.body.data.submissions[0].answers[0].question.questionText,
    'First prompt'
  );
  const foreignReviewList = await sendRequest(
    server,
    `/api/submissions/exam/${exam._id}`,
    { token: otherTeacherToken }
  );
  assert.equal(foreignReviewList.status, 403);

  const unauthorizedReview = await sendRequest(
    server,
    `/api/submissions/${submission._id}/evaluation`,
    {
      method: 'PATCH',
      token: studentToken,
      body: {
        answers: [
          { questionId: idString(firstQuestion._id), marksAwarded: 2 },
        ],
      },
    }
  );
  assert.equal(unauthorizedReview.status, 403);

  const invalidMarks = await sendRequest(
    server,
    `/api/submissions/${submission._id}/evaluation`,
    {
      method: 'PATCH',
      token: teacherToken,
      body: {
        answers: [
          { questionId: idString(firstQuestion._id), marksAwarded: 6 },
        ],
      },
    }
  );
  assert.equal(invalidMarks.status, 400);

  const reviewed = await sendRequest(
    server,
    `/api/submissions/${submission._id}/evaluation`,
    {
      method: 'PATCH',
      token: teacherToken,
      body: {
        answers: [
          {
            questionId: idString(firstQuestion._id),
            marksAwarded: 2,
            feedback: 'Reviewed',
          },
        ],
      },
    }
  );
  assert.equal(reviewed.status, 200);
  assert.equal(reviewed.body.data.submission.obtainedMarks, 7);
  assert.equal(reviewed.body.data.submission.percentage, 70);
  assert.equal(reviewed.body.data.submission.resultStatus, 'evaluated');
  assert.equal(reviewed.body.data.submission.answers[0].feedback, 'Reviewed');

  const published = await sendRequest(
    server,
    `/api/submissions/${submission._id}/publish`,
    { method: 'PATCH', token: teacherToken }
  );
  assert.equal(published.status, 200);
  assert.equal(published.body.data.submission.resultStatus, 'published');

  const lockedReview = await sendRequest(
    server,
    `/api/submissions/${submission._id}/evaluation`,
    {
      method: 'PATCH',
      token: teacherToken,
      body: {
        answers: [
          { questionId: idString(firstQuestion._id), marksAwarded: 3 },
        ],
      },
    }
  );
  assert.equal(lockedReview.status, 409);

  const missingOverride = await sendRequest(
    server,
    `/api/admin/submissions/${submission._id}/override`,
    {
      method: 'PATCH',
      token: adminToken,
      body: {
        answers: [
          { questionId: idString(firstQuestion._id), marksAwarded: 3 },
        ],
      },
    }
  );
  assert.equal(missingOverride.status, 400);

  const overridden = await sendRequest(
    server,
    `/api/admin/submissions/${submission._id}/override?override=true`,
    {
      method: 'PATCH',
      token: adminToken,
      body: {
        answers: [
          {
            questionId: idString(firstQuestion._id),
            marksAwarded: 3,
            feedback: 'Admin correction',
          },
        ],
      },
    }
  );
  assert.equal(overridden.status, 200);
  assert.equal(overridden.body.data.submission.resultStatus, 'published');
  assert.equal(overridden.body.data.submission.obtainedMarks, 8);
  assert.equal(overridden.body.data.submission.reviewHistory.at(-1).action, 'admin_override');

  const adminList = await sendRequest(server, '/api/admin/submissions', {
    token: adminToken,
  });
  assert.equal(adminList.status, 200);
  assert.equal(adminList.body.data.total, 1);
  const adminStats = await sendRequest(server, '/api/admin/results/stats', {
    token: adminToken,
  });
  assert.equal(adminStats.status, 200);
  assert.equal(adminStats.body.data.statistics.published, 1);

  const deniedAdminList = await sendRequest(server, '/api/admin/submissions', {
    token: studentToken,
  });
  assert.equal(deniedAdminList.status, 403);

  const expiredExam = makeExam(teacher);
  const expiredQuestion = makeQuestion(expiredExam);
  const expiredAttempt = makeAttempt(
    otherStudent,
    expiredExam,
    [expiredQuestion],
    [{ question: expiredQuestion._id, selectedOption: 'A' }],
    new Date(Date.now() - 1_000)
  );
  const expiredResults = await sendRequest(server, '/api/submissions/my', {
    token: otherStudentToken,
  });
  assert.equal(expiredResults.status, 200);
  const expiredSubmission = Array.from(submissions.values()).find((record) =>
    sameId(record.attempt, expiredAttempt._id)
  );
  assert.ok(expiredSubmission);
  assert.equal(expiredSubmission.submissionType, 'auto');
  assert.equal(attempts.get(idString(expiredAttempt._id)).status, 'auto_submitted');

  const expiryRaceExam = makeExam(teacher);
  const expiryRaceQuestion = makeQuestion(expiryRaceExam);
  const expiryRaceAttempt = makeAttempt(
    otherStudent,
    expiryRaceExam,
    [expiryRaceQuestion],
    [{ question: expiryRaceQuestion._id, selectedOption: 'A' }],
    new Date(Date.now() - 1_000)
  );
  const [expiryManualResponse, expiryAutoResponse] = await Promise.all([
    sendRequest(server, '/api/submissions', {
      method: 'POST',
      token: otherStudentToken,
      body: { attemptId: idString(expiryRaceAttempt._id) },
    }),
    sendRequest(server, '/api/submissions/my', {
      token: otherStudentToken,
    }),
  ]);
  assert.ok([201, 409].includes(expiryManualResponse.status));
  assert.equal(expiryAutoResponse.status, 200);
  assert.equal(
    Array.from(submissions.values()).filter((record) =>
      sameId(record.attempt, expiryRaceAttempt._id)
    ).length,
    1
  );

  const concurrentExam = makeExam(teacher);
  const concurrentQuestions = [
    makeQuestion(concurrentExam),
    makeQuestion(concurrentExam, { correctAnswer: 'B', negativeMarks: 0 }),
  ];
  const concurrentAttempt = makeAttempt(
    otherStudent,
    concurrentExam,
    concurrentQuestions,
    [],
    new Date(Date.now() + 60_000)
  );
  const [firstSave, secondSave] = await Promise.all([
    sendRequest(server, `/api/attempts/${concurrentAttempt._id}/answers`, {
      method: 'PATCH',
      token: otherStudentToken,
      body: {
        questionId: idString(concurrentQuestions[0]._id),
        selectedOption: 'A',
      },
    }),
    sendRequest(server, `/api/attempts/${concurrentAttempt._id}/answers`, {
      method: 'PATCH',
      token: otherStudentToken,
      body: {
        questionId: idString(concurrentQuestions[1]._id),
        selectedOption: 'B',
      },
    }),
  ]);
  assert.equal(firstSave.status, 200);
  assert.equal(secondSave.status, 200);
  const savedAnswers = attempts.get(idString(concurrentAttempt._id)).answers;
  assert.equal(savedAnswers.length, 2);
  assert.equal(attempts.get(idString(concurrentAttempt._id)).answerRevision, 2);

  const concurrentSubmit = await Promise.all([
    sendRequest(server, '/api/submissions', {
      method: 'POST',
      token: otherStudentToken,
      body: { attemptId: idString(concurrentAttempt._id) },
    }),
    sendRequest(server, '/api/submissions', {
      method: 'POST',
      token: otherStudentToken,
      body: { attemptId: idString(concurrentAttempt._id) },
    }),
  ]);
  assert.deepEqual(
    concurrentSubmit.map((response) => response.status).sort(),
    [201, 409]
  );
  assert.equal(
    Array.from(submissions.values()).filter((record) =>
      sameId(record.attempt, concurrentAttempt._id)
    ).length,
    1
  );

  const afterFinalSubmit = await sendRequest(
    server,
    `/api/attempts/${concurrentAttempt._id}/answers`,
    {
      method: 'PATCH',
      token: otherStudentToken,
      body: {
        questionId: idString(concurrentQuestions[0]._id),
        selectedOption: 'B',
      },
    }
  );
  assert.equal(afterFinalSubmit.status, 409);
});

test('grading uses positive and negative marks and descriptive questions remain unsupported', () => {
  const result = gradeAttemptAnswers(
    { totalMarks: 10 },
    [
      { _id: firstQuestion._id, correctAnswer: 'A', marks: 5, negativeMarks: 1 },
      { _id: secondQuestion._id, correctAnswer: 'B', marks: 5, negativeMarks: 0 },
    ],
    [
      { question: firstQuestion._id, selectedOption: 'B' },
      { question: secondQuestion._id, selectedOption: 'B' },
    ]
  );
  assert.equal(result.obtainedMarks, 4);
  assert.equal(result.percentage, 40);
  assert.deepEqual(
    Question.schema.path('questionType').enumValues,
    ['MCQ']
  );
});
