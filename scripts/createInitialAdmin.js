'use strict';

require('dotenv').config({ quiet: true });

const crypto = require('node:crypto');
const readline = require('node:readline');
const { createInterface } = require('node:readline/promises');
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const User = require('../models/User');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BOOTSTRAP_LOCK_ID = 'examportal-initial-admin';
const BOOTSTRAP_LOCK_COLLECTION = 'examportal_bootstrap_locks';

class BootstrapError extends Error {}

const promptForAccountDetails = async () => {
  const interfaceInstance = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    const name = (await interfaceInstance.question('Admin name: ')).trim();
    const email = (await interfaceInstance.question('Admin email: '))
      .trim()
      .toLowerCase();

    return { name, email };
  } finally {
    interfaceInstance.close();
  }
};

const promptForHiddenPassword = (prompt) =>
  new Promise((resolve, reject) => {
    const input = process.stdin;
    const output = process.stdout;

    if (!input.isTTY || typeof input.setRawMode !== 'function') {
      reject(
        new BootstrapError(
          'Password entry requires an interactive terminal. Do not pass passwords as command-line arguments or environment variables.'
        )
      );
      return;
    }

    const previousRawMode = input.isRaw;
    let settled = false;
    let rawModeEnabled = false;

    const cleanup = () => {
      input.off('keypress', onKeypress);
      input.off('end', onEnd);
      let restored = true;
      if (rawModeEnabled) {
        try {
          input.setRawMode(previousRawMode);
        } catch {
          restored = false;
        }
        rawModeEnabled = false;
      }
      input.pause();
      return restored;
    };

    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      const restored = cleanup();
      output.write('\n');
      if (!restored) {
        reject(
          new BootstrapError(
            'Could not restore terminal mode after password entry.'
          )
        );
      } else if (error) reject(error);
      else resolve(value);
    };

    let value = '';
    const onKeypress = (character, key = {}) => {
      if (key.ctrl && key.name === 'c') {
        finish(new BootstrapError('Password entry canceled.'));
        return;
      }

      if (key.name === 'return' || key.name === 'enter') {
        finish(null, value);
        return;
      }

      if (key.name === 'backspace' || key.name === 'delete') {
        value = Array.from(value).slice(0, -1).join('');
        return;
      }

      if (character && !key.ctrl && !key.meta && key.name !== 'escape') {
        value += character;
      }
    };
    const onEnd = () =>
      finish(new BootstrapError('Password input ended unexpectedly.'));

    try {
      output.write(prompt);
      readline.emitKeypressEvents(input);
      input.setRawMode(true);
      rawModeEnabled = true;
      input.resume();
      input.on('keypress', onKeypress);
      input.once('end', onEnd);
    } catch {
      const restored = cleanup();
      reject(
        new BootstrapError(
          restored
            ? 'Could not start secure password input.'
            : 'Could not start secure password input or restore terminal mode.'
        )
      );
    }
  });

const validateCredentials = ({ name, email, password, confirmation }) => {
  if (name.length < 2 || name.length > 100) {
    throw new BootstrapError('Name must be between 2 and 100 characters.');
  }
  if (!EMAIL_REGEX.test(email)) {
    throw new BootstrapError('Enter a valid email address.');
  }
  if (typeof password !== 'string' || password.length < 8) {
    throw new BootstrapError('Password must be at least 8 characters long.');
  }
  if (password.length > 128) {
    throw new BootstrapError('Password cannot exceed 128 characters.');
  }
  if (Buffer.byteLength(password, 'utf8') > 72) {
    throw new BootstrapError('Password cannot exceed 72 UTF-8 bytes.');
  }
  if (password !== confirmation) {
    throw new BootstrapError('Passwords do not match.');
  }
};

const main = async () => {
  let password = '';
  let confirmation = '';
  let lockOwner = '';
  let lockAcquired = false;
  const lockCollection = () =>
    mongoose.connection.collection(BOOTSTRAP_LOCK_COLLECTION);

  try {
    const { name, email } = await promptForAccountDetails();
    password = await promptForHiddenPassword('Password (input hidden): ');
    confirmation = await promptForHiddenPassword('Confirm password (input hidden): ');
    validateCredentials({ name, email, password, confirmation });

    const confirmationInterface = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    let confirmationPhrase;
    try {
      confirmationPhrase = await confirmationInterface.question(
        'Type CREATE ADMIN to continue: '
      );
    } finally {
      confirmationInterface.close();
    }
    if (confirmationPhrase !== 'CREATE ADMIN') {
      throw new BootstrapError('Confirmation did not match; no account was created.');
    }

    await connectDB();

    if (await User.exists({ role: 'admin' })) {
      throw new BootstrapError(
        'An admin account already exists; no user was changed.'
      );
    }
    if (await User.exists({ email })) {
      throw new BootstrapError(
        'An account with that email already exists; no user was changed.'
      );
    }

    lockOwner = crypto.randomUUID();
    try {
      await lockCollection().insertOne({
        _id: BOOTSTRAP_LOCK_ID,
        owner: lockOwner,
        createdAt: new Date(),
      });
      lockAcquired = true;
    } catch (error) {
      if (error.code === 11000) {
        throw new BootstrapError(
          'The initial-admin bootstrap lock already exists. Inspect the database before retrying.'
        );
      }
      throw new BootstrapError(
        'Could not acquire the initial-admin bootstrap lock.'
      );
    }

    if (await User.exists({ role: 'admin' })) {
      throw new BootstrapError(
        'An admin account appeared during setup; no user was changed.'
      );
    }

    const user = new User({
      name,
      email,
      password,
      role: 'admin',
      teacherApprovalStatus: 'none',
    });
    await user.save();
    console.log('Initial admin account created successfully.');
  } catch (error) {
    if (lockAcquired) {
      try {
        const adminExists = await User.exists({ role: 'admin' });
        if (!adminExists) {
          await lockCollection().deleteOne({
            _id: BOOTSTRAP_LOCK_ID,
            owner: lockOwner,
          });
        }
      } catch {
        console.error(
          'Bootstrap lock cleanup could not be verified; the lock was left in place for manual inspection.'
        );
      }
    }

    if (error instanceof BootstrapError) {
      console.error(error.message);
    } else if (error.code === 11000 && error.keyPattern?.email) {
      console.error('An account with that email already exists; no user was changed.');
    } else {
      console.error(
        'Admin creation failed. Check database availability; no credentials or connection details were displayed.'
      );
    }
    process.exitCode = 1;
  } finally {
    password = '';
    confirmation = '';
    try {
      await mongoose.disconnect();
    } catch {
      console.error('MongoDB could not be disconnected cleanly.');
      process.exitCode = 1;
    }
  }
};

void main();
