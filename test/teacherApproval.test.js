process.env.JWT_ACCESS_SECRET = 'teacher-approval-test-access-secret';
process.env.JWT_REFRESH_SECRET = 'teacher-approval-test-refresh-secret';
process.env.NODE_ENV = 'test';
process.env.AUTH_RATE_LIMIT_MAX = '100';

const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const mongoose = require('mongoose');
const User = require('../models/User');
const Exam = require('../models/Exam');
const app = require('../app');
const { generateAccessToken } = require('../utils/jwt');

const users = new Map();
const originalUserMethods = {
  create: User.create,
  find: User.find,
  findById: User.findById,
  findOne: User.findOne,
  findOneAndUpdate: User.findOneAndUpdate,
  updateOne: User.updateOne,
};
const originalExamCreate = Exam.create;

const makeUser = (fields) => {
  const user = {
    _id: fields._id || new mongoose.Types.ObjectId(),
    name: fields.name,
    email: fields.email,
    password: fields.password,
    role: fields.role || 'student',
    tokenVersion: fields.tokenVersion || 0,
    teacherApprovalStatus: fields.teacherApprovalStatus || 'none',
    approvalRequestedAt: fields.approvalRequestedAt || null,
    approvedBy: fields.approvedBy || null,
    approvedAt: fields.approvedAt || null,
    rejectionReason: fields.rejectionReason || null,
    isActive: fields.isActive !== false,
    refreshToken: fields.refreshToken || null,
    createdAt: new Date(),
    updatedAt: new Date(),
    async comparePassword(candidatePassword) {
      return candidatePassword === this.password;
    },
    async save() {
      users.set(this._id.toString(), this);
      return this;
    },
  };
  return user;
};

const matchesCondition = (actual, condition) => {
  if (condition && typeof condition === 'object') {
    if ('$exists' in condition) {
      return condition.$exists ? actual !== undefined : actual === undefined;
    }
    if ('$in' in condition) return condition.$in.includes(actual);
    if ('$lte' in condition) return actual !== undefined && actual <= condition.$lte;
  }
  if (actual && typeof actual.toString === 'function') {
    return actual.toString() === condition.toString();
  }
  return actual === condition;
};

const matchesFilter = (user, filter) => {
  if (filter.$and && !filter.$and.every((clause) => matchesFilter(user, clause))) {
    return false;
  }
  if (filter.$or && !filter.$or.some((clause) => matchesFilter(user, clause))) {
    return false;
  }
  return Object.entries(filter)
    .filter(([key]) => !key.startsWith('$'))
    .every(([key, condition]) => matchesCondition(user[key], condition));
};

const tokenFor = (user) => generateAccessToken(user);

const sendRequest = async (server, path, { method = 'GET', token, body } = {}) => {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: response.status,
    body: await response.json(),
  };
};

let server;
let admin;

before(async () => {
  User.create = async (fields) => {
    const user = makeUser(fields);
    users.set(user._id.toString(), user);
    return user;
  };
  User.findOne = ({ email }) => {
    const user = Array.from(users.values()).find(
      (candidate) => candidate.email === email
    ) || null;
    return {
      select() {
        return this;
      },
      then(resolve, reject) {
        return Promise.resolve(user).then(resolve, reject);
      },
    };
  };
  User.findById = (id) => {
    const user = users.get(id.toString()) || null;
    return {
      select() {
        return this;
      },
      then(resolve, reject) {
        return Promise.resolve(user).then(resolve, reject);
      },
    };
  };
  User.findOneAndUpdate = async (filter, update) => {
    const user = users.get(
      (filter._id || filter.$and?.[0]?._id).toString()
    );
    if (!user || !matchesFilter(user, filter)) return null;
    Object.assign(user, update.$set);
    for (const [field, amount] of Object.entries(update.$inc || {})) {
      user[field] = (user[field] || 0) + amount;
    }
    return user;
  };
  User.updateOne = async (filter, update) => {
    const user = users.get(filter._id.toString());
    if (!user) return { matchedCount: 0 };
    Object.assign(user, update.$set || {});
    for (const [field, amount] of Object.entries(update.$inc || {})) {
      user[field] = (user[field] || 0) + amount;
    }
    return { matchedCount: 1 };
  };
  User.find = (filter) => ({
    sort: async () =>
      Array.from(users.values()).filter((user) => matchesFilter(user, filter)),
  });
  Exam.create = async (fields) => ({
    _id: new mongoose.Types.ObjectId(),
    ...fields,
  });

  admin = makeUser({
    name: 'Test Admin',
    email: 'admin@example.test',
    password: 'admin-password',
    role: 'admin',
  });
  users.set(admin._id.toString(), admin);

  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
});

after(async () => {
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  );
  Object.assign(User, originalUserMethods);
  Exam.create = originalExamCreate;
});

test('legacy student teacher requests remain available and protect teacher permissions', async () => {
  const adminToken = tokenFor(admin);
  const examPayload = {
    title: 'Approval test exam',
    duration: 30,
    totalMarks: 10,
    startTime: new Date(Date.now() + 60_000).toISOString(),
    endTime: new Date(Date.now() + 3_660_000).toISOString(),
  };

  const adminRegistration = await sendRequest(server, '/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Attempted Admin',
      email: 'attempted-admin@example.test',
      password: 'strong-password',
      role: 'admin',
    },
  });
  assert.equal(adminRegistration.status, 400);

  const registration = await sendRequest(server, '/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Test Teacher Applicant',
      email: 'applicant@example.test',
      password: 'strong-password',
      role: 'student',
    },
  });
  assert.equal(registration.status, 201);
  assert.equal(registration.body.data.user.role, 'student');
  assert.equal(registration.body.data.user.teacherApprovalStatus, 'none');
  assert.equal('password' in registration.body.data.user, false);
  assert.equal('refreshToken' in registration.body.data.user, false);

  const applicant = users.get(registration.body.data.user.id.toString());
  const studentToken = registration.body.data.accessToken;

  const request = await sendRequest(server, '/api/auth/teacher-request', {
    method: 'POST',
    token: studentToken,
    body: {
      role: 'teacher',
      teacherApprovalStatus: 'approved',
    },
  });
  assert.equal(request.status, 201);
  assert.equal(request.body.data.user.role, 'student');
  assert.equal(request.body.data.user.teacherApprovalStatus, 'pending');

  const duplicateRequest = await sendRequest(server, '/api/auth/teacher-request', {
    method: 'POST',
    token: studentToken,
  });
  assert.equal(duplicateRequest.status, 409);

  const status = await sendRequest(server, '/api/auth/teacher-request', {
    token: studentToken,
  });
  assert.equal(status.status, 200);
  assert.equal(status.body.data.teacherApprovalStatus, 'pending');

  const pendingTeacherExamAttempt = await sendRequest(server, '/api/exams', {
    method: 'POST',
    token: studentToken,
    body: examPayload,
  });
  assert.equal(pendingTeacherExamAttempt.status, 403);

  const pendingRequests = await sendRequest(server, '/api/admin/teacher-requests', {
    token: adminToken,
  });
  assert.equal(pendingRequests.status, 200);
  assert.equal(pendingRequests.body.data.count, 1);
  assert.equal('password' in pendingRequests.body.data.requests[0], false);

  const unauthorizedApproval = await sendRequest(
    server,
    `/api/admin/teacher-requests/${applicant._id}/approve`,
    { method: 'PATCH', token: studentToken }
  );
  assert.equal(unauthorizedApproval.status, 403);

  const selfApproval = await sendRequest(
    server,
    `/api/admin/teacher-requests/${admin._id}/approve`,
    { method: 'PATCH', token: adminToken }
  );
  assert.equal(selfApproval.status, 403);

  const approval = await sendRequest(
    server,
    `/api/admin/teacher-requests/${applicant._id}/approve`,
    { method: 'PATCH', token: adminToken }
  );
  assert.equal(approval.status, 200);
  assert.equal(approval.body.data.request.role, 'teacher');
  assert.equal(approval.body.data.request.teacherApprovalStatus, 'approved');
  assert.equal(applicant.approvedBy.toString(), admin._id.toString());
  assert.equal(applicant.refreshToken, null);
  assert.equal('approvedBy' in approval.body.data.request, false);

  const staleSession = await sendRequest(server, '/api/exams', {
    token: studentToken,
  });
  assert.equal(staleSession.status, 401);

  const approvedTeacherExam = await sendRequest(server, '/api/exams', {
    method: 'POST',
    token: tokenFor(applicant),
    body: examPayload,
  });
  assert.equal(approvedTeacherExam.status, 201);

  const repeatedApproval = await sendRequest(
    server,
    `/api/admin/teacher-requests/${applicant._id}/approve`,
    { method: 'PATCH', token: adminToken }
  );
  assert.equal(repeatedApproval.status, 409);

  const rejectedRegistration = await sendRequest(server, '/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Rejected Applicant',
      email: 'rejected@example.test',
      password: 'strong-password',
      role: 'student',
    },
  });
  assert.equal(rejectedRegistration.status, 201);
  assert.equal(rejectedRegistration.body.data.user.role, 'student');
  const rejectedApplicant = users.get(
    rejectedRegistration.body.data.user.id.toString()
  );
  const rejectedApplicantToken = rejectedRegistration.body.data.accessToken;

  const secondRequest = await sendRequest(server, '/api/auth/teacher-request', {
    method: 'POST',
    token: rejectedApplicantToken,
  });
  assert.equal(secondRequest.status, 201);

  const rejection = await sendRequest(
    server,
    `/api/admin/teacher-requests/${rejectedApplicant._id}/reject`,
    {
      method: 'PATCH',
      token: adminToken,
      body: { reason: 'Please provide more experience details.' },
    }
  );
  assert.equal(rejection.status, 200);
  assert.equal(rejection.body.data.request.teacherApprovalStatus, 'rejected');
  assert.equal(
    rejection.body.data.request.rejectionReason,
    'Please provide more experience details.'
  );
  assert.equal(rejectedApplicant.role, 'student');

  const noReasonRegistration = await sendRequest(server, '/api/auth/register', {
    method: 'POST',
    body: {
      name: 'No Reason Applicant',
      email: 'no-reason@example.test',
      password: 'strong-password',
    },
  });
  assert.equal(noReasonRegistration.status, 201);
  const noReasonApplicant = users.get(
    noReasonRegistration.body.data.user.id.toString()
  );
  const noReasonToken = noReasonRegistration.body.data.accessToken;
  const noReasonRequest = await sendRequest(server, '/api/auth/teacher-request', {
    method: 'POST',
    token: noReasonToken,
  });
  assert.equal(noReasonRequest.status, 201);

  const optionalReasonRejection = await sendRequest(
    server,
    `/api/admin/teacher-requests/${noReasonApplicant._id}/reject`,
    { method: 'PATCH', token: adminToken }
  );
  assert.equal(optionalReasonRejection.status, 200);
  assert.equal(optionalReasonRejection.body.data.request.rejectionReason, null);

  const staleRejectedSession = await sendRequest(server, '/api/auth/me', {
    token: rejectedApplicantToken,
  });
  assert.equal(staleRejectedSession.status, 401);

  const rejectedTeacherExamAttempt = await sendRequest(server, '/api/exams', {
    method: 'POST',
    token: tokenFor(rejectedApplicant),
    body: examPayload,
  });
  assert.equal(rejectedTeacherExamAttempt.status, 403);

  const invalidRejectionFields = await sendRequest(
    server,
    `/api/admin/teacher-requests/${rejectedApplicant._id}/reject`,
    {
      method: 'PATCH',
      token: adminToken,
      body: { role: 'teacher', teacherApprovalStatus: 'approved' },
    }
  );
  assert.equal(invalidRejectionFields.status, 400);
});

test('direct teacher registration and role-based login grant only teacher permissions', async () => {
  const examPayload = {
    title: 'Direct registration test exam',
    duration: 30,
    totalMarks: 10,
    startTime: new Date(Date.now() + 60_000).toISOString(),
    endTime: new Date(Date.now() + 3_660_000).toISOString(),
  };
  const registration = await sendRequest(server, '/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Direct Test Teacher',
      email: 'direct-teacher@example.test',
      password: 'strong-password',
      role: 'teacher',
    },
  });
  assert.equal(registration.status, 201);
  assert.equal(registration.body.data.user.role, 'teacher');
  assert.equal(registration.body.data.user.teacherApprovalStatus, 'none');
  assert.equal(registration.body.data.user.isActive, true);

  const login = await sendRequest(server, '/api/auth/login', {
    method: 'POST',
    body: {
      email: 'direct-teacher@example.test',
      password: 'strong-password',
    },
  });
  assert.equal(login.status, 200);
  assert.equal(login.body.data.user.role, 'teacher');

  const teacherExam = await sendRequest(server, '/api/exams', {
    method: 'POST',
    token: login.body.data.accessToken,
    body: examPayload,
  });
  assert.equal(teacherExam.status, 201);

  const teacherAdminAccess = await sendRequest(server, '/api/admin/teacher-requests', {
    token: login.body.data.accessToken,
  });
  assert.equal(teacherAdminAccess.status, 403);

  const studentRegistration = await sendRequest(server, '/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Direct Test Student',
      email: 'direct-student@example.test',
      password: 'strong-password',
      role: 'student',
    },
  });
  assert.equal(studentRegistration.status, 201);
  assert.equal(studentRegistration.body.data.user.role, 'student');

  const studentLogin = await sendRequest(server, '/api/auth/login', {
    method: 'POST',
    body: {
      email: 'direct-student@example.test',
      password: 'strong-password',
    },
  });
  assert.equal(studentLogin.status, 200);
  assert.equal(studentLogin.body.data.user.role, 'student');

  const studentTeacherAccess = await sendRequest(server, '/api/exams', {
    method: 'POST',
    token: studentLogin.body.data.accessToken,
    body: examPayload,
  });
  assert.equal(studentTeacherAccess.status, 403);

  const adminLogin = await sendRequest(server, '/api/auth/login', {
    method: 'POST',
    body: {
      email: 'admin@example.test',
      password: 'admin-password',
    },
  });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.body.data.user.role, 'admin');

  const adminDashboardData = await sendRequest(
    server,
    '/api/admin/teacher-requests',
    { token: adminLogin.body.data.accessToken }
  );
  assert.equal(adminDashboardData.status, 200);
});

test('existing pending and rejected teachers retain access through login and token refresh', async () => {
  const examPayload = {
    title: 'Legacy teacher exam',
    duration: 30,
    totalMarks: 10,
    startTime: new Date(Date.now() + 60_000).toISOString(),
    endTime: new Date(Date.now() + 3_660_000).toISOString(),
  };

  for (const approvalStatus of ['pending', 'rejected']) {
    const teacher = makeUser({
      name: `${approvalStatus} Teacher`,
      email: `${approvalStatus}-teacher@example.test`,
      password: 'strong-password',
      role: 'teacher',
      teacherApprovalStatus: approvalStatus,
    });
    users.set(teacher._id.toString(), teacher);

    const login = await sendRequest(server, '/api/auth/login', {
      method: 'POST',
      body: {
        email: teacher.email,
        password: 'strong-password',
      },
    });
    assert.equal(login.status, 200);
    assert.equal(login.body.data.user.role, 'teacher');
    assert.equal(login.body.data.user.teacherApprovalStatus, approvalStatus);

    const refresh = await sendRequest(server, '/api/auth/refresh-token', {
      method: 'POST',
      body: { refreshToken: login.body.data.refreshToken },
    });
    assert.equal(refresh.status, 200);
    assert.equal(refresh.body.data.user.role, 'teacher');
    assert.equal(refresh.body.data.user.teacherApprovalStatus, approvalStatus);

    const exam = await sendRequest(server, '/api/exams', {
      method: 'POST',
      token: refresh.body.data.accessToken,
      body: examPayload,
    });
    assert.equal(exam.status, 201);

    const adminAccess = await sendRequest(server, '/api/admin/teacher-requests', {
      token: refresh.body.data.accessToken,
    });
    assert.equal(adminAccess.status, 403);
  }
});

test('refresh-token rotation is single-use under concurrent requests', async () => {
  const registration = await sendRequest(server, '/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Refresh Race Student',
      email: 'refresh-race@example.test',
      password: 'strong-password',
    },
  });
  const refreshToken = registration.body.data.refreshToken;
  const responses = await Promise.all([
    sendRequest(server, '/api/auth/refresh-token', {
      method: 'POST',
      body: { refreshToken },
    }),
    sendRequest(server, '/api/auth/refresh-token', {
      method: 'POST',
      body: { refreshToken },
    }),
  ]);

  assert.deepEqual(
    responses.map((response) => response.status).sort(),
    [200, 401]
  );
});

test('logout invalidates previously issued access tokens', async () => {
  const registration = await sendRequest(server, '/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Logout Student',
      email: 'logout@example.test',
      password: 'strong-password',
    },
  });
  const accessToken = registration.body.data.accessToken;

  const logout = await sendRequest(server, '/api/auth/logout', {
    method: 'POST',
    token: accessToken,
  });
  assert.equal(logout.status, 200);

  const staleSession = await sendRequest(server, '/api/auth/me', {
    token: accessToken,
  });
  assert.equal(staleSession.status, 401);
});
