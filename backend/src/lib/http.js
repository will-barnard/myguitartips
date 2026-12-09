import express from 'express';
import { badRequest } from './errors.js';

// Express 4 doesn't catch rejected promises; wrap every async handler.
export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// JSON body parser, mounted per route — never globally, so the Stripe
// webhook (phase 2) can read its raw body. 1 MB covers a long chapter.
export const json = express.json({ limit: '1mb' });

export function int(v, name, { min = -Infinity, max = Infinity, optional = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (optional) return null;
    throw badRequest(`${name} is required`);
  }
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw badRequest(`${name} must be a whole number between ${min} and ${max}`);
  return n;
}

export function str(v, name, { max = 500, optional = false } = {}) {
  if (v === undefined || v === null || String(v).trim() === '') {
    if (optional) return null;
    throw badRequest(`${name} is required`);
  }
  const s = String(v).trim();
  if (s.length > max) throw badRequest(`${name} is too long (max ${max})`);
  return s;
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function uuid(v, name, { optional = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (optional) return null;
    throw badRequest(`${name} is required`);
  }
  if (!UUID_RE.test(String(v))) throw badRequest(`${name} is not a valid id`);
  return String(v).toLowerCase();
}

export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export function email(v, name = 'Email') {
  const s = String(v || '').trim().toLowerCase();
  if (!EMAIL_RE.test(s) || s.length > 254) throw badRequest(`${name} must be a valid email address`);
  return s;
}

export const slugify = (s) =>
  String(s).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 80);
