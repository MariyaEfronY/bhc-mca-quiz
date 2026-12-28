import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { createInterface } from 'node:readline';
import { stdin, stdout } from 'node:process';
import Account from '../models/Account';
import { loadEnvConfig } from '@next/env';

loadEnvConfig(process.cwd());

function ask(label: string): Promise<string> {
  const rl = createInterface({ input: stdin, output: stdout });
  return new Promise(resolve => rl.question(label, value => { rl.close(); resolve(value.trim()); }));
}

function askHidden(label: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!stdin.isTTY) return reject(new Error('Run this command in an interactive terminal.'));
    stdout.write(label);
    let value = '';
    const onData = (chunk: Buffer) => {
      for (const char of chunk.toString('utf8')) {
        if (char === '\n' || char === '\r') {
          stdin.off('data', onData); stdin.setRawMode(false); stdout.write('\n'); resolve(value); return;
        }
        if (char === '\u0003') { stdin.off('data', onData); stdin.setRawMode(false); reject(new Error('Cancelled')); return; }
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1); else value += char;
      }
    };
    stdin.setRawMode(true); stdin.resume(); stdin.on('data', onData);
  });
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is missing. Configure .env.local first.');
  console.log('\nQuizFlow — Create initial Super Admin\n');
  const name = await ask('Full name: ');
  const email = (await ask('Email: ')).toLowerCase();
  const password = await askHidden('Password (minimum 12 characters): ');
  const confirm = await askHidden('Confirm password: ');
  if (!name || !/^\S+@\S+\.\S+$/.test(email)) throw new Error('Enter a valid name and email.');
  if (password.length < 12) throw new Error('Password must contain at least 12 characters.');
  if (password !== confirm) throw new Error('Passwords do not match.');

  await mongoose.connect(uri);
  const existing = await Account.findOne({ email });
  if (existing) throw new Error('An account with this email already exists.');
  const count = await Account.countDocuments({ role: 'SUPER_ADMIN' });
  if (count > 0) throw new Error('A Super Admin already exists. Use the Super Admin dashboard to manage accounts.');
  const account = await Account.create({ name, email, passwordHash: await bcrypt.hash(password, 12), role: 'SUPER_ADMIN', status: 'ACTIVE' });
  console.log(`\nSuper Admin created successfully.\nAccount ID: ${account.id}\nLogin: ${process.env.APP_URL || 'http://localhost:3000'}/login\n`);
}

main().catch(error => { console.error(`\nFailed: ${error instanceof Error ? error.message : error}`); process.exitCode = 1; }).finally(async () => { if (mongoose.connection.readyState) await mongoose.disconnect(); });
