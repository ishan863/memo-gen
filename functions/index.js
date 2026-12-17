const bcrypt = require('bcryptjs');
const functions = require('firebase-functions');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

initializeApp();
const db = getFirestore();
const auth = getAuth();
const geminiKey = functions.config().gemini && functions.config().gemini.api_key ? functions.config().gemini.api_key : '';
const adminPhone = functions.config().coolflex && functions.config().coolflex.admin_phone ? functions.config().coolflex.admin_phone : '';
const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const letterSystem = `Draft a one-page employee letter following the supplied BRYN Construction samples: company letterhead, reference number, centered document title, recipient and location, subject, salutation, concise body, and existing signoff. The final letter must always be in English. Translate Hindi or Odia incident descriptions faithfully. Return ONLY JSON with a subject string and paragraphs array (1 to 4 strings). Never invent facts, findings, witnesses, rules, dates, or clauses. Phrase incident details as allegations unless the input explicitly states an established finding. The official signoff and signature are rendered by the fixed template.`;

async function requireActiveUser(req) {
  const header = req.get('authorization') || '';
  const match = header.match(/^Bearer (.+)$/i);
  if (!match) throw Object.assign(new Error('Sign in to continue.'), { status: 401 });
  const decoded = await auth.verifyIdToken(match[1]);
  const profile = await db.collection('users').doc(decoded.uid).get();
  const data = profile.data() || {};
  if (!profile.exists || data.active !== true || !['admin', 'coordinator', 'safety_officer', 'user'].includes(data.role) || (data.phone && decoded.phone_number !== data.phone)) throw Object.assign(new Error('Your account is not active. Contact the administrator.'), { status: 403 });
  return decoded;
}

async function gemini(contents, instruction, config = {}) {
  const key = geminiKey;
  if (!key) throw Object.assign(new Error('Gemini is not configured on the server.'), { status: 503 });
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: instruction }] }, contents, generationConfig: { temperature: 0.2, maxOutputTokens: 1200, ...config } })
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(payload.error?.message || 'Gemini request failed.'), { status: 502 });
  const text = (payload.candidates?.[0]?.content?.parts || []).map(part => part.text || '').join('').trim();
  if (!text) throw Object.assign(new Error('Gemini returned an empty response.'), { status: 502 });
  return text;
}

function endpoint(handler, allowGet = false) {
  return functions.region('asia-south1').https.onRequest(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (req.method !== 'POST' && !(allowGet && req.method === 'GET')) return res.status(405).json({ error: 'Method not allowed.' });
    try {
      const user = await requireActiveUser(req);
      return await handler(req, res, user);
    } catch (error) {
      return res.status(error.status || 502).json({ error: error.message || 'Request failed.' });
    }
  });
}

function protectedEndpoint(handler, options = {}) {
  return functions.region('asia-south1').https.onRequest(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
    try { return await handler(req, res); }
    catch (error) { return res.status(error.status || 500).json({ error: error.message || 'Request failed.' }); }
  });
}

async function requireAdmin(req) {
  const decoded = await requireActiveUser(req);
  const profile = await db.collection('users').doc(decoded.uid).get();
  if (profile.data()?.role !== 'admin') throw Object.assign(new Error('Administrator access is required.'), { status: 403 });
  return decoded;
}

exports.login = functions.region('asia-south1').https.onRequest(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
  try {
    const data = req.body || {};
    const phone = String(data.phone || '').trim();
    const password = String(data.password || '');
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) return res.status(400).json({ error: 'Enter a valid registered mobile number.' });
    if (!password || password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    let authUser;
    try { authUser = await auth.getUserByPhoneNumber(phone); }
    catch (error) { if (error.code !== 'auth/user-not-found') throw error; return res.status(401).json({ error: 'Mobile number or password is incorrect.' }); }
    const profile = await db.collection('users').doc(authUser.uid).get();
    const profileData = profile.data() || {};
    if (!profile.exists || profileData.active !== true || !['admin', 'coordinator', 'safety_officer', 'user'].includes(profileData.role)) {
      return res.status(403).json({ error: 'Your account is not active. Contact the administrator.' });
    }
    const storedHash = profileData.passwordHash;
    if (!storedHash) return res.status(401).json({ error: 'Mobile number or password is incorrect.' });
    const match = await bcrypt.compare(password, storedHash);
    if (!match) return res.status(401).json({ error: 'Mobile number or password is incorrect.' });
    const token = await auth.createCustomToken(authUser.uid);
    return res.json({ token });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Sign in failed.' });
  }
});

exports.bootstrapAdmin = protectedEndpoint(async (req, res) => {
  const header = req.get('authorization') || '', match = header.match(/^Bearer (.+)$/i);
  if (!match) return res.status(401).json({ error: 'Verify the registered admin phone first.' });
  const user = await auth.verifyIdToken(match[1]);
  if (!adminPhone || user.phone_number !== adminPhone) return res.status(403).json({ error: 'This phone is not the configured first administrator number.' });
  const profileRef = db.collection('users').doc(user.uid), markerRef = db.collection('system').doc('adminBootstrap');
  await db.runTransaction(async transaction => {
    const marker = await transaction.get(markerRef), existing = await transaction.get(profileRef);
    if (existing.exists && existing.data().role === 'admin') return;
    if (marker.exists) throw Object.assign(new Error('The first administrator is already configured.'), { status: 409 });
    transaction.set(profileRef, { name: user.name || 'Administrator', phone: user.phone_number, role: 'admin', active: true, createdAt: new Date().toISOString(), createdBy: 'bootstrap' });
    transaction.set(markerRef, { uid: user.uid, phone: user.phone_number, createdAt: new Date().toISOString() });
  });
  return res.json({ ok: true });
});

exports.manageUser = protectedEndpoint(async (req, res) => {
  const actor = await requireAdmin(req), data = req.body || {};
  const allowedRoles = ['user', 'coordinator', 'safety_officer'];
  const name = String(data.name || '').trim(), phone = String(data.phone || '').trim(), role = String(data.role || 'user');
  if (!name || !/^\+[1-9]\d{7,14}$/.test(phone) || !allowedRoles.includes(role)) return res.status(400).json({ error: 'Provide a name, a valid E.164 phone number, and an allowed staff role.' });
  let account;
  try { account = await auth.getUserByPhoneNumber(phone); }
  catch (error) { if (error.code !== 'auth/user-not-found') throw error; account = await auth.createUser({ phoneNumber: phone, displayName: name, disabled: false }); }
  const existingProfile = await db.collection('users').doc(account.uid).get();
  if (existingProfile.data()?.role === 'admin') return res.status(409).json({ error: 'The administrator profile cannot be changed through staff management.' });
  const active = data.active !== false;
  const passwordHash = data.password ? await bcrypt.hash(String(data.password), 10) : undefined;
  await auth.updateUser(account.uid, { displayName: name, disabled: !active });
  const ref = db.collection('users').doc(account.uid), previous = await ref.get();
  await ref.set({ name, phone, role, designation: String(data.designation || '').trim(), division: String(data.division || '').trim(), sections: Array.isArray(data.sections) ? data.sections.map(String).slice(0, 100) : [], active, ...(passwordHash ? { passwordHash } : {}), updatedAt: new Date().toISOString(), ...(previous.exists ? {} : { createdAt: new Date().toISOString() }) }, { merge: true });
  await db.collection('auditLogs').add({ actorId: actor.uid, actorName: actor.name || '', action: previous.exists ? (active ? 'updated-user' : 'deactivated-user') : 'created-user', recordId: account.uid, createdAt: new Date().toISOString() });
  return res.json({ ok: true, uid: account.uid, active });
});

exports.importEmployees = protectedEndpoint(async (req, res) => {
  const actor = await requireAdmin(req), rows = req.body?.employees;
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 1000) return res.status(400).json({ error: 'Upload between 1 and 1,000 employee rows.' });
  const seen = new Set(), clean = [];
  for (const row of rows) {
    const id = String(row.employeeCode || '').trim(), name = String(row.name || '').trim();
    if (!/^[A-Za-z0-9._/-]{1,64}$/.test(id) || !name || seen.has(id)) return res.status(400).json({ error: 'Employee codes must be present and unique.' });
    seen.add(id);
    const digits = String(row.phone || '').replace(/\D/g, ''), phone = digits.length === 10 ? `+91${digits}` : (digits.length === 12 && digits.startsWith('91') ? `+${digits}` : String(row.phone || '').trim());
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) return res.status(400).json({ error: `Invalid mobile number in employee code ${id}.` });
    clean.push({ id, data: { employeeCode: id, name, phone, designation: String(row.designation || '').trim(), pss: String(row.pss || '').trim(), section: String(row.section || '').trim(), updatedAt: new Date().toISOString(), updatedBy: actor.uid } });
  }
  for (let i = 0; i < clean.length; i += 400) {
    const batch = db.batch();
    for (const row of clean.slice(i, i + 400)) batch.set(db.collection('employees').doc(row.id), row.data, { merge: true });
    await batch.commit();
  }
  await db.collection('auditLogs').add({ actorId: actor.uid, actorName: actor.name || '', action: 'imported-employees', recordId: String(clean.length), createdAt: new Date().toISOString() });
  return res.json({ ok: true, imported: clean.length });
});

exports.apiHealth = endpoint(async (_req, res) => res.json({ ok: true, geminiConfigured: Boolean(geminiKey), model }), true);

exports.generateDraft = endpoint(async (req, res) => {
  const data = req.body || {};
  if (!['Suspension Letter', 'Memo', 'Warning Letter'].includes(data.documentType)) return res.status(400).json({ error: 'This document type needs an approved reference template.' });
  if (!data.employee?.name || !String(data.incident || '').trim()) return res.status(400).json({ error: 'Enter the employee name and incident details first.' });
  if (!['11kV', '33kV'].includes(data.employee.voltage) || (data.employee.voltage === '11kV' && !data.employee.section) || (data.employee.voltage === '33kV' && !data.employee.pss)) return res.status(400).json({ error: 'Select the voltage and provide the matching Section (11kV) or PSS (33kV) location.' });
  const input = { documentType: data.documentType, employee: data.employee, reason: data.reason || '', incidentDate: data.incidentDate || '', effectiveDate: data.effectiveDate || '', duration: data.duration || '', incident: String(data.incident).trim(), inputLanguage: data.language || 'English', outputLanguage: 'English' };
  const raw = await gemini([{ role: 'user', parts: [{ text: `Prepare only the English subject and body for this draft. Use no other fields.\n${JSON.stringify(input)}` }] }], letterSystem, { responseMimeType: 'application/json' });
  let draft;
  try { draft = JSON.parse(raw); } catch { return res.status(502).json({ error: 'Gemini returned an invalid draft. Please retry.' }); }
  if (typeof draft.subject !== 'string' || !Array.isArray(draft.paragraphs) || draft.paragraphs.length < 1 || draft.paragraphs.length > 4 || draft.paragraphs.some(p => typeof p !== 'string')) return res.status(502).json({ error: 'Gemini returned a draft in an unexpected format.' });
  if (/[\u0900-\u097f\u0b00-\u0b7f]/u.test([draft.subject, ...draft.paragraphs].join(' '))) return res.status(502).json({ error: 'The draft was not returned in English. Please retry.' });
  return res.json({ draft, model });
});

exports.transcribeAudio = endpoint(async (req, res) => {
  const mime = (req.get('content-type') || '').split(';')[0].toLowerCase();
  const supported = ['audio/webm', 'audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/flac', 'audio/aac'];
  const audio = req.rawBody || Buffer.alloc(0);
  if (!supported.includes(mime)) return res.status(415).json({ error: 'Use a supported audio file such as WebM, MP4, WAV, MP3 or OGG.' });
  if (audio.length < 1000 || audio.length > 18 * 1024 * 1024) return res.status(413).json({ error: 'Audio must be between 1 KB and 18 MB.' });
  const requestedLanguage = String(req.get('x-speech-language') || 'auto');
  const language = ['English', 'Hindi', 'Odia'].includes(requestedLanguage) ? requestedLanguage : 'auto';
  const prompt = `Transcribe the audio exactly in its spoken language. The speaker may use ${language === 'auto' ? 'English, Hindi or Odia' : language}. Preserve Odia script when spoken. Return only the transcript with no translation or commentary.`;
  const transcript = await gemini([{ role: 'user', parts: [{ inlineData: { mimeType: mime, data: audio.toString('base64') } }, { text: prompt }] }], 'You are a faithful speech transcription service. Do not translate or add facts.', { maxOutputTokens: 1600 });
  return res.json({ transcript, model });
});
