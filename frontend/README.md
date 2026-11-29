# ExamPortal – Online Examination System

ExamPortal is a web-based examination management system designed to simplify online examinations for students, teachers, and administrators.

## Key Features

### Student
- Secure registration and login
- Browse available examinations
- View examination instructions
- Attempt timed MCQ examinations
- Navigate questions and save answers
- Submit examinations
- View examination results

### Teacher
- Teacher registration and login
- Create and manage examinations
- Add and manage MCQ questions
- Publish examinations
- Review student submissions
- Evaluate and publish results

### Admin
- Admin dashboard
- Monitor examinations and submissions
- Access administrative controls
- Manage platform activities

## Technology Stack

**Frontend**
- React.js
- Vite
- CSS

**Backend**
- Node.js
- Express.js
- MongoDB
- Mongoose
- JWT Authentication
- bcrypt

## Project Structure

```text
ExamPortal/
├── config/
├── controllers/
├── frontend/
├── middlewares/
├── models/
├── routes/
├── scripts/
├── test/
├── utils/
├── app.js
├── server.js
├── package.json
└── README.md
```

## Installation and Setup

### Prerequisites
- Node.js (20.19.0 or newer)
- MongoDB
- npm

### 1. Clone Repository

```bash
git clone https://github.com/Anshika20singh/ExamPortal.git
cd ExamPortal
```

### 2. Backend Setup

```bash
npm install
```

Create a `.env` file using `.env.example` as a reference and configure the required environment variables.

Start the backend:

```bash
npm run dev
```

### 3. Frontend Setup

Open another terminal:

```bash
cd frontend
npm install
npm run dev
```

Open the local URL displayed by Vite.

## Run Tests

From the project root:

```bash
npm test
```

## Security
- JWT-based authentication
- Password hashing
- Role-based access control
- Request validation
- Rate limiting
- Protected examination workflows

## Author

**Anshika Singh**

GitHub: [Anshika20singh](https://github.com/Anshika20singh)

---

Developed as an academic capstone project.
