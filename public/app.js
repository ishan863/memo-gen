import { firebaseConfig } from './firebase-config.js';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { getFirestore, collection, doc, getDoc, getDocs, runTransaction, setDoc, updateDoc, addDoc } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
const app=document.querySelector('#app');
const firebaseApp=initializeApp(firebaseConfig),auth=getAuth(firebaseApp),db=getFirestore(firebaseApp);
const state={records:[],employees:[],users:[]},knownRecords=new Map(),knownEmployees=new Map();
let page='dashboard',selectedLanguage='Auto',mediaRecorder=null,audioChunks=[],recordingStream=null,recordTimer=null,activeDraft=null,toastTimer,authReady=false,authUser=null,userProfile=null,authError='',geminiApiKey=localStorage.getItem('coolflex_gemini_key')||localStorage.getItem('geminiApiKey')||'';
const GEMINI_MODELS=['gemini-3.5-flash-lite','gemini-flash-lite-latest','gemini-3.1-flash-lite','gemini-3.5-flash','gemini-flash-latest'];
let availableGeminiModels=[];
let geminiModel=localStorage.getItem('coolflex_gemini_model')||GEMINI_MODELS[0];
let liveTranscript='',liveBaseValue=null,liveRecognition=null,incidentAnalysis=null;
const letterSystem=`You draft official English letters for BRYN CONSTRUCTION CO., a Government electrical contractor in India. You receive JSON with documentType, employee (name, designation, voltage, section, pss), location, reason, incident, incidentDate, effectiveDate, duration, priorIncidents, preferredSubject and inputLanguage.

Follow the exact style of the supplied BRYN letters:
1. Write only in professional Indian English. Translate Hindi or Odia input into English. Never return Hindi or Odia script.
2. Return ONLY valid JSON, with no markdown fences and no extra text: {"subject":"...","paragraphs":["...","..."],"cleanedReason":"..."}.
3. subject: a polished official subject line, without the word "Subject" and never just the document type. Use an en dash (–) where the reference letters use one.
   - Suspension Letter: "Memo for Suspension – <short reason>".
   - Warning Letter: "Warning for <violation> – <short detail>" or, for a safety violation, "Memo for Safety Violation – <short detail>".
   - Show Cause Notice: "Show Cause Notice for <violation>".
   - Memo: "<short issue>", for example "Irregular Attendance, and Unauthorized Absence".
   - Termination Letter: "Termination of Contractual Engagement – <short reason>".
4. cleanedReason: correct only the spelling, grammar and capitalisation of the supplied reason. Do not change names, numbers, dates or meaning. Keep it under 14 words.
5. paragraphs: 2 to 5 body paragraphs, each 2 to 4 sentences, suitable for one A4 page. Follow the reference length: Suspension Letter 4 paragraphs, Warning Letter 4, Memo 4, Show Cause Notice 3, Termination Letter 3. Start directly with the body. Do not write "To", "Dear...", the employee name as a salutation, "Yours faithfully", signature, date, address, reference number, or letterhead. The app adds those.
6. Use ONLY facts supplied. Never invent names, dates, amounts, penalties, sections, PSS names, witnesses, rules or clauses. If a fact is missing, write generally and do not invent it.
7. Write dates as DD.MM.YYYY, for example 13.11.2026.
8. Address the employee as "you". Refer to the employee by name only in the supplied heading, not repeatedly in the body.
9. Warning Letter: describe the violation, state that it is a serious violation, and warn that repetition will lead to stricter disciplinary action. Include a penalty only when the input supplies it.
10. Suspension Letter: state that the employee is suspended, include duration as "<number> (<Words>) days" and the effective date when supplied, and require written acknowledgement. Follow the reference wording about review after suspension and not reporting for duty unless directed.
11. Show Cause Notice: ask the employee to submit a written explanation for the violation. Do not use suspension, termination or penalty language.
12. Memo: record the observation or instruction; do not use suspension or termination language. It may warn of disciplinary action for repetition.
13. Termination Letter: state that the contractual engagement is terminated with effect from the effective date (or with immediate effect if no date is supplied), summarise the grounds briefly, and mention clearance of dues and company property without inventing amounts.
14. Never mention AI, Gemini, or that the letter was generated. Keep paragraph text plain: no bullet characters, no markdown, no line breaks.
15. Employee location: use only the exact supplied location. For a 33kV employee use only the supplied PSS name and never mention any section. For an 11kV employee use only the supplied section name. Never invent or add any other section, PSS, substation, office, district or place name.
16. Use only the dates supplied in the facts. Never invent a date.
17. If priorIncidents are supplied, you may say that this is a repeated violation, but mention only the supplied references, dates and document types. Never invent a prior incident.
18. If preferredSubject is supplied and non-empty, use it exactly as the subject, correcting only spelling and capitalisation. Do not replace it with a different subject.`;
const incidentAnalyst=`You are a senior HR and industrial-relations analyst for BRYN CONSTRUCTION CO., a Government electrical contractor in India.

You receive JSON with documentType, employee, location, reason, incident and priorIncidents.

Return ONLY valid JSON, with no markdown fences and no extra text:
{"summary":"...","category":"...","riskLevel":"Low|Medium|High","repeated":true,"repeatNote":"...","missingDetails":["..."],"questions":["..."],"suggestedSubject":"...","cleanedReason":"...","cleanedIncident":"..."}

Rules:
1. Use only the supplied facts. Never invent names, dates, times, places, witnesses, penalties, rules or clauses.
2. summary: 2 to 3 clear English sentences (maximum 70 words) describing what happened and why it matters.
3. category: exactly one of Safety violation, Alcohol or substance violation, Unauthorized absence, Irregular attendance, Insubordination, Negligence of duty, Misconduct, Performance, Other.
4. riskLevel: Low, Medium or High based on the stated facts only.
5. repeated: true only when priorIncidents contains a similar kind of violation for the same employee. repeatNote: one short sentence naming only supplied prior references and dates. Otherwise leave it empty.
6. missingDetails: the important facts that are absent, maximum 4. questions: short, specific questions the officer should answer, maximum 4. If nothing important is missing, return empty arrays.
7. suggestedSubject: follow the BRYN pattern for the document type. Suspension Letter: "Memo for Suspension – <short reason>". Warning Letter: "Warning for <violation> – <short detail>" (or "Memo for Safety Violation – <short detail>"). Show Cause Notice: "Show Cause Notice for <violation>". Memo: a short issue line. Termination Letter: "Termination of Contractual Engagement – <short reason>". Do not write the word "Subject".
8. cleanedReason: correct only spelling, grammar and capitalisation; keep names, numbers, dates and meaning unchanged; maximum 14 words.
9. cleanedIncident: an English version of the supplied explanation with spelling, punctuation and sentence boundaries corrected. Translate Hindi or Odia into English. Do not add, remove or change any fact. If the explanation is already clean, return it unchanged.
10. Never mention AI, Gemini, or that a machine produced this analysis.
11. Location: for a 33kV employee use only employee.pss and never mention a section as a location. For an 11kV employee use only employee.section and never mention a PSS as a location. The supplied designation "PSS Operator" may be repeated as a designation, but never use it as the location. Never add any other section, PSS, substation, office, district or place name.`;

const titles={dashboard:'Overview',records:'Letters & memos',issue:'New issue',employees:'Employees',reports:'Reports',users:'Users & access',templates:'Templates',settings:'Settings'};
const roleLabels={admin:'Administrator',coordinator:'Coordinator',safety_officer:'Safety Officer',user:'User'};
const DOC_TYPES=['Suspension Letter','Show Cause Notice','Memo','Warning Letter','Termination Letter'];
const DOC_TYPE_LABELS={'Suspension Letter':'Suspension letter','Show Cause Notice':'Show cause notice','Memo':'Memo','Warning Letter':'Warning letter','Termination Letter':'Termination letter'};
function letterTitle(type){if(type==='Show Cause Notice')return'SHOW CAUSE NOTICE';if(type==='Memo')return'MEMO';if(type==='Warning Letter')return'Warning Letter';if(type==='Suspension Letter')return'Suspension Letter';if(type==='Termination Letter')return'Termination Letter';return String(type||'').toUpperCase()}
function normalizeDateText(value){
  const months={january:'01',february:'02',march:'03',april:'04',may:'05',june:'06',july:'07',august:'08',september:'09',october:'10',november:'11',december:'12'};
  return String(value||'')
    .replace(/\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})\b/gi,(_,day,month,year)=>`${String(day).padStart(2,'0')}.${months[month.toLowerCase()]}.${year}`)
    .replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g,(_,year,month,day)=>`${day}.${month}.${year}`)
    .replace(/\b(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})\b/g,(_,day,month,year)=>`${String(day).padStart(2,'0')}.${String(month).padStart(2,'0')}.${year}`);
}
function textSimilarity(a,b){
  const ignore=new Set(['the','and','for','with','was','were','you','your','this','that','from','have','has','not','are','but','his','her','their','during','employee','company','site','work','worksite','letter','memo','notice','duty']);
  const words=value=>new Set(String(value||'').toLowerCase().replace(/[^a-z0-9\u0900-\u097f\u0b00-\u0b7f\s]/g,' ').split(/\s+/).filter(word=>word.length>2&&!ignore.has(word)));
  const left=words(a),right=words(b);
  if(!left.size||!right.size)return 0;
  let common=0;
  left.forEach(word=>{if(right.has(word))common++});
  return common/Math.max(left.size,right.size);
}
function priorIncidentsFor(employeeName,reason,incident,employee=null){
  const name=String(employeeName||'').trim().toLowerCase().replace(/\s+/g,' ');
  if(!name)return[];
  const currentLocation=employee?employeeLocation(employee).toLowerCase():'';
  return state.records
    .filter(record=>{
      if(String(record.employee?.name||'').trim().toLowerCase().replace(/\s+/g,' ')!==name)return false;
      const priorLocation=employeeLocation(record.employee||{}).toLowerCase();
      return !currentLocation||!priorLocation||priorLocation===currentLocation;
    })
    .map(record=>({...record,score:Math.max(textSimilarity(reason,`${record.reason||''} ${record.incident||''}`),textSimilarity(incident,`${record.reason||''} ${record.incident||''}`))}))
    .filter(record=>record.score>=0.22)
    .sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')))
    .slice(0,5);
}
function parseAiJson(raw){
  const text=String(raw||'').trim().replace(/^```[a-z]*\s*/i,'').replace(/```\s*$/,'').trim();
  const start=text.indexOf('{'),end=text.lastIndexOf('}');
  if(start<0||end<=start)throw new Error('AI did not return a usable response. Please try again.');
  return JSON.parse(text.slice(start,end+1));
}
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function save(){
 if(!authUser||userProfile?.active!==true)throw new Error('Sign in with an active division account first.');
 const writes=[];
 for(const employee of state.employees){if(!employee.id)employee.id=crypto.randomUUID();const {id,...data}=employee,signature=JSON.stringify(data);if(knownEmployees.get(id)!==signature)writes.push(setDoc(doc(db,'employees',id),data).then(()=>knownEmployees.set(id,signature)))}
 for(const record of state.records){if(!record.id)record.id=crypto.randomUUID();const {id,...data}=record,signature=JSON.stringify(data);if(knownRecords.get(id)!==signature)writes.push(setDoc(doc(db,'letters',id),data).then(()=>knownRecords.set(id,signature)))}
 await Promise.all(writes);
}
async function loadWorkspace(){
 const [letters,employees]=await Promise.all([getDocs(collection(db,'letters')),getDocs(collection(db,'employees'))]);
 state.records=letters.docs.map(item=>({id:item.id,...item.data()})).sort((a,b)=>String(a.createdAt||'').localeCompare(String(b.createdAt||'')));
 state.employees=employees.docs.map(item=>({id:item.id,...item.data()}));
 state.users=userProfile?.role==='admin'?(await getDocs(collection(db,'users'))).docs.map(item=>({id:item.id,...item.data()})):[];
 knownRecords.clear();knownEmployees.clear();
 for(const item of state.records){const {id,...data}=item;knownRecords.set(id,JSON.stringify(data))}
 for(const item of state.employees){const {id,...data}=item;knownEmployees.set(id,JSON.stringify(data))}
}
async function authHeaders(extra={}){if(!authUser)throw new Error('Sign in to use Gemini.');return{...extra,Authorization:`Bearer ${await authUser.getIdToken()}`}}
async function writeAudit(action,recordId=''){try{await addDoc(collection(db,'auditLogs'),{actorId:authUser.uid,actorName:userProfile.name||authUser.displayName||'',action,recordId,createdAt:new Date().toISOString()})}catch{toast('The record saved, but the audit entry could not be written.')}}
const toast=message=>{const el=document.querySelector('#toast');el.textContent=message;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),3200)};
const prettyDate=value=>{if(!value)return'—';const date=new Date(String(value).length===10?`${value}T00:00:00`:value);return Number.isNaN(date.valueOf())?'—':new Intl.DateTimeFormat('en-IN',{day:'2-digit',month:'short',year:'numeric'}).format(date)};
const badge=status=>`<span class="badge ${status==='Draft'?'draft':status==='Review'?'review':''}">${escapeHtml(status)}</span>`;
const pageHeader=(eyebrow,title,description,button='')=>`<div class="page-header"><div><div class="eyebrow">${eyebrow}</div><h1>${title}</h1><p>${description}</p></div>${button}</div>`;
function setPage(next){page=next;document.querySelector('#crumbPage').textContent=titles[next];document.querySelectorAll('.nav-item').forEach(n=>n.classList.toggle('active',n.dataset.page===next));document.querySelector('#sidebar').classList.remove('open');render()}
document.querySelectorAll('[data-page]').forEach(button=>button.addEventListener('click',()=>setPage(button.dataset.page)));
document.querySelector('#menuToggle').addEventListener('click',()=>document.querySelector('#sidebar').classList.toggle('open'));
document.addEventListener('click',event=>{const side=document.querySelector('#sidebar');if(innerWidth<=760&&side.classList.contains('open')&&!side.contains(event.target)&&!event.target.closest('#menuToggle'))side.classList.remove('open')});

function render(){
 if(!authReady){app.innerHTML='<div class="auth-screen"><section class="auth-card"><div class="brand-mark">C</div><h1>COOLFLEX</h1><p>Connecting to the secure division workspace…</p></section></div>';return}
 if(!authUser){renderLogin();return}
 if(!userProfile?.active){renderAccessPending();return}
 document.querySelector('#signOutButton').hidden=false;
 const name=userProfile.name||authUser.displayName||authUser.phoneNumber||'Division user',initials=name.split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase();
 document.querySelector('#userName').textContent=name;document.querySelector('#userRole').textContent=roleLabels[userProfile.role]||userProfile.designation||'Authorized user';
 document.querySelector('#sideAvatar').textContent=initials;document.querySelector('#userAvatar').textContent=initials;
 document.querySelector('[data-page="users"]').hidden=userProfile.role!=='admin';
 if(!['admin','coordinator','safety_officer'].includes(userProfile.role))document.querySelector('[data-page="reports"]').hidden=true;else document.querySelector('[data-page="reports"]').hidden=false;
 if(page==='users'&&userProfile.role!=='admin')page='dashboard';
 if(page==='dashboard')renderDashboard();else if(page==='records')renderRecords();else if(page==='issue')renderIssue();else if(page==='employees')renderEmployees();else if(page==='reports')renderReports();else if(page==='users')renderUsers();else if(page==='templates')renderTemplates();else renderSettings();
}
function renderLogin(){document.querySelector('#signOutButton').hidden=true;app.innerHTML=`<div class="auth-screen"><section class="auth-card"><div class="brand-mark">C</div><div class="eyebrow">COOLFLEX · DIVISION LETTER SYSTEM</div><h1>Sign in to your division account</h1><p>Use your registered mobile number and password.</p><form id="loginForm"><div class="field"><label for="loginPhone">Registered mobile number</label><input id="loginPhone" type="tel" inputmode="tel" autocomplete="username" value="+91" placeholder="+91 98765 43210" required/></div><div class="field"><label for="loginPassword">Password</label><input id="loginPassword" type="password" autocomplete="current-password" minlength="8" required/></div><button class="button primary auth-button" type="submit" id="loginButton">Sign in</button></form><div id="authError" class="auth-error">${escapeHtml(authError)}</div><small>Access is limited to accounts provisioned by the administrator.</small></section></div>`;document.querySelector('#loginForm').addEventListener('submit',signInWithPhonePassword)}
function normalizePhone(value){const digits=String(value||'').replace(/\D/g,'');if(digits.length===10)return`+91${digits}`;if(digits.length===11&&digits.startsWith('0'))return`+91${digits.slice(1)}`;if(digits.length===12&&digits.startsWith('91'))return`+${digits}`;if(String(value).trim().startsWith('+')&&digits.length>=10&&digits.length<=15)return`+${digits}`;throw new Error('Enter a valid registered mobile number with country code.')}
async function signInWithPhonePassword(event){event.preventDefault();const button=document.querySelector('#loginButton');button.disabled=true;button.textContent='Signing in…';authError='';try{const phone=normalizePhone(document.querySelector('#loginPhone').value);const password=document.querySelector('#loginPassword').value;if(password.length<8)throw new Error('Password must be at least 8 characters.');await signInWithEmailAndPassword(auth,phone+'@coolflex.internal',password)}catch(error){authError=error.message||'Mobile number or password is incorrect.';document.querySelector('#authError').textContent=authError}finally{button.disabled=false;button.textContent='Sign in'}}
function renderAccessPending(){document.querySelector('#signOutButton').hidden=false;app.innerHTML=`<div class="auth-screen"><section class="auth-card"><div class="brand-mark">C</div><div class="eyebrow">ACCOUNT ACCESS</div><h1>Access is inactive</h1><p>This account is not active in the COOLFLEX workspace. Ask the division administrator to check your access.</p><button class="button secondary auth-button" id="pendingSignOut">Sign out</button></section></div>`;document.querySelector('#pendingSignOut').addEventListener('click',()=>signOut(auth))}
document.querySelector('#signOutButton').addEventListener('click',()=>signOut(auth));
onAuthStateChanged(auth,async user=>{authReady=false;authUser=user;userProfile=null;authError='';state.records=[];state.employees=[];state.users=[];knownRecords.clear();knownEmployees.clear();if(user){try{const profile=await getDoc(doc(db,'users',user.uid));userProfile=profile.exists()?profile.data():null;if(userProfile?.active===true)await loadWorkspace()}catch(error){authError=error.message||'Could not load your secure profile.';userProfile=null}}authReady=true;render()});
function renderDashboard(){
 const total=state.records.length,susp=state.records.filter(r=>r.documentType==='Suspension Letter').length,memos=state.records.filter(r=>r.documentType==='Memo'||r.documentType==='Warning Letter'||r.documentType==='Show Cause Notice').length,term=state.records.filter(r=>r.documentType==='Termination Letter').length,drafts=state.records.filter(r=>r.status==='Draft').length;
 const recent=[...state.records].slice(-5).reverse();
 app.innerHTML=`${pageHeader('Division workspace',`Good morning, ${escapeHtml((userProfile.name||'').split(/\s+/)[0]||'')}`,'Manage official letters and review recent activity.',`<button class="button primary" data-action="new">＋ Create new letter</button>`)}${geminiSetupBanner()}
 <section class="grid kpi-grid"><div class="card kpi-card"><div class="kpi-top">Total letters<span class="kpi-icon">▤</span></div><div class="kpi-value">${total}</div><div class="kpi-note">Saved in this workspace</div></div><div class="card kpi-card"><div class="kpi-top">Suspension letters<span class="kpi-icon">◷</span></div><div class="kpi-value">${susp}</div><div class="kpi-note">Saved in this workspace</div></div><div class="card kpi-card"><div class="kpi-top">Memos & notices<span class="kpi-icon">▧</span></div><div class="kpi-value">${memos}</div><div class="kpi-note">Memos, warnings and show-cause notices</div></div><div class="card kpi-card"><div class="kpi-top">Termination letters<span class="kpi-icon">✂</span></div><div class="kpi-value">${term}</div><div class="kpi-note">Termination notices</div></div><div class="card kpi-card"><div class="kpi-top">Pending drafts<span class="kpi-icon">✎</span></div><div class="kpi-value">${drafts}</div><div class="kpi-note">Review before issue</div></div></section>
 <section class="grid dashboard-grid"><div class="card panel"><div class="panel-head"><div><h2>Recent letters</h2><p>Your latest documents</p></div><button class="text-link" data-action="records">View all →</button></div>${recent.length?`<div class="table-wrap"><table class="table"><thead><tr><th>Reference</th><th>Employee</th><th>Document</th><th>Date</th><th>Status</th></tr></thead><tbody>${recent.map(r=>`<tr><td class="ref">${escapeHtml(r.ref)}</td><td class="strong">${escapeHtml(r.employee.name)}</td><td>${escapeHtml(r.documentType)}</td><td>${prettyDate(r.createdAt)}</td><td>${badge(r.status)}</td></tr>`).join('')}</tbody></table></div>`:`<div class="empty-state"><div class="empty-mark">▤</div><strong>No letters created yet</strong>Create a draft when you have the approved employee and incident details.</div>`}</div>
 <div class="dashboard-right"><div class="card panel"><div class="panel-head"><div><h2>Quick actions</h2><p>Start a common task</p></div></div><div class="action-list"><button class="action-tile" data-action="new"><span class="tile-icon">＋</span>Create a new letter</button><button class="action-tile" data-action="employees"><span class="tile-icon">♙</span>Add or import employees</button><button class="action-tile" data-action="export"><span class="tile-icon">⇩</span>Export letter register</button></div><div class="callout"><strong>Official format retained</strong><p>The preview follows the supplied BRYN letter examples, with the signature kept at the bottom.</p><small>Every letter is drafted in English. Odia explanation is voice-only.</small></div></div></div></section>`;
}

function renderRecords(){
 const rows=[...state.records].reverse();
 app.innerHTML=`${pageHeader('Records','Letters & memos','Search drafts and issued documents created in this browser.',`<div class="toolbar"><button class="button secondary" data-action="export">⇩ Export CSV</button><button class="button primary" data-action="new">＋ New issue</button></div>`)}<div class="card"><div class="filterbar"><input id="recordSearch" placeholder="Search reference, employee or section"/><select id="recordType"><option value="">All document types</option><option>Suspension Letter</option><option>Show Cause Notice</option><option>Memo</option><option>Warning Letter</option><option>Termination Letter</option></select><select id="recordStatus"><option value="">All statuses</option><option>Draft</option><option>Final</option></select></div><div id="recordTable">${recordTable(rows)}</div></div>`;
 for(const id of ['recordSearch','recordType','recordStatus'])document.getElementById(id).addEventListener('input',filterRecords);
}
function recordTable(rows){if(!rows.length)return `<div class="empty-state"><div class="empty-mark">▤</div><strong>No matching letters</strong>Try a different search or create your first draft.</div>`;return `<div class="table-wrap"><table class="table"><thead><tr><th>Reference</th><th>Employee</th><th>Location</th><th>Document</th><th>Date</th><th>Status</th><th>Action</th></tr></thead><tbody>${rows.map((r,i)=>`<tr><td class="ref">${escapeHtml(r.ref)}</td><td class="strong">${escapeHtml(r.employee.name)}</td><td>${escapeHtml(employeeLocation(r.employee)||'—')}</td><td>${escapeHtml(r.documentType)}</td><td>${prettyDate(r.createdAt)}</td><td>${badge(r.status)}</td><td><button class="text-link" data-open-record="${escapeHtml(r.id)}">Open</button></td></tr>`).join('')}</tbody></table></div>`}
function filterRecords(){const q=document.querySelector('#recordSearch').value.toLowerCase(),type=document.querySelector('#recordType').value,status=document.querySelector('#recordStatus').value;const filtered=[...state.records].reverse().filter(r=>(!q||`${r.ref} ${r.employee.name} ${r.employee.section||''} ${r.employee.pss||''}`.toLowerCase().includes(q))&&(!type||r.documentType===type)&&(!status||r.status===status));document.querySelector('#recordTable').innerHTML=recordTable(filtered)}

function renderIssue(){
 activeDraft=null;incidentAnalysis=null;
 app.innerHTML=`${pageHeader('New issue','Create a letter draft','Enter verified details, explain the incident in your language, then review the English draft.')}${geminiSetupBanner()}
 <div class="form-layout"><section class="card form-card"><form id="issueForm"><h2 class="form-section-title">Document and employee</h2><div class="row"><div class="field"><label for="docType">Document type</label><select id="docType" required>${DOC_TYPES.map(type=>`<option value="${escapeHtml(type)}">${escapeHtml(DOC_TYPE_LABELS[type]||type)}</option>`).join('')}</select></div><div class="field"><label for="reason">Reason or subject</label><input id="reason" placeholder="e.g. Irregular attendance" required/><input type="hidden" id="preferredSubject"/></div></div>
 <div class="row"><div class="field"><label for="employeeName">Employee name</label><input id="employeeName" list="employeeOptions" autocomplete="off" placeholder="Search or enter employee name" required/><datalist id="employeeOptions">${state.employees.map(e=>`<option value="${escapeHtml(e.name)}">`).join('')}</datalist></div><div class="field"><label for="designation">Designation <span class="optional">(optional)</span></label><input id="designation" placeholder="Designation"/></div></div>
 <div id="repeatHint" class="repeat-hint" hidden></div>
 <div class="row"><div class="field"><label for="voltage">Voltage level</label><select id="voltage" required><option value="">Select voltage</option><option value="11kV">11kV</option><option value="33kV">33kV</option></select></div><div class="field"><label for="section">Section name <span class="optional">(for 11kV)</span></label><input id="section" placeholder="Section name"/></div></div>
 <div class="row"><div class="field"><label for="pss">PSS name <span class="optional">(for 33kV)</span></label><input id="pss" placeholder="PSS name"/></div><div class="field"><label for="incidentDate">Incident date <span class="optional">(optional)</span></label><input id="incidentDate" type="date"/></div></div>
 <div id="suspensionFields"><div class="row"><div class="field"><label for="duration">Suspension duration</label><input id="duration" placeholder="e.g. 3 days"/></div><div class="field"><label for="effectiveDate">Effective from</label><input id="effectiveDate" type="date"/></div></div></div>
 <h2 class="form-section-title">Incident explanation</h2><div class="field"><div class="label-row"><label>Input language</label><span class="field-hint">The final letter is always in English.</span></div><div class="language-pills"><label class="language-pill"><input type="radio" name="language" value="Auto" checked/><span>Auto-detect</span></label><label class="language-pill"><input type="radio" name="language" value="English"/><span>English</span></label><label class="language-pill"><input type="radio" name="language" value="Hindi"/><span>हिंदी</span></label><label class="language-pill"><input type="radio" name="language" value="Odia"/><span>Odia · voice only</span></label></div></div>
 <div class="voice-card"><button type="button" class="mic-button" id="micButton" aria-label="Start recording">●</button><div class="voice-copy"><strong id="micTitle">Record an explanation</strong><span id="micHelp">Speak in English, Hindi, or Odia. Odia can only be entered by voice.</span><span id="recordingStatus" class="recording-status"></span></div><button type="button" class="upload-audio" id="uploadAudio">Upload audio</button></div>
 <div class="field"><label for="incidentText">Transcript / explanation</label><textarea id="incidentText" placeholder="Type the incident details, or record your explanation above…"></textarea><div id="transcriptHint" class="field-hint">Check names, dates, and facts before drafting.</div></div>
 <div class="ai-review" id="aiReview" hidden></div>
 <div id="issueError" class="fit-warning" style="display:none;background:#fff5f4;border-color:#efd5d3;color:#963e3a;margin:0 0 14px"></div><div class="toolbar"><button class="button primary" type="submit" id="generateButton">✦ Generate English draft</button><button class="button secondary" type="button" id="analyzeButton">✦ AI check &amp; summarize</button><button class="button secondary" type="button" data-action="cancelIssue">Cancel</button></div></form></section>
 <aside class="card form-card"><h2 class="form-section-title">Drafting guidance</h2><div class="notice"><strong>Reference format</strong><br/>The one-page preview follows the supplied BRYN Construction suspension letter and memo samples. The signoff and signature stay in their original position at the bottom.</div><div class="notice" style="margin-top:12px"><strong>Language</strong><br/>Explain the incident in English, Hindi, or Odia. Odia is voice-only. The letter itself is always drafted in English.</div><div class="notice" style="margin-top:12px"><strong>Review before issue</strong><br/>AI prepares wording only. Review the allegations and every date before saving or printing.</div><div class="notice" style="margin-top:12px"><strong>Available references</strong><br/>Suspension, show-cause, memo, warning, and termination formats are ready. Dates follow the sample letters as DD.MM.YYYY.</div></aside></div>`;
 document.querySelector('#docType').addEventListener('change',e=>{const type=e.target.value,showDates=type==='Suspension Letter'||type==='Termination Letter';document.querySelector('#suspensionFields').style.display=showDates?'block':'none';document.querySelector('#duration').closest('.field').style.display=type==='Suspension Letter'?'':'none';if(type!=='Suspension Letter')document.querySelector('#duration').value='';document.querySelector('#preferredSubject').value='';const analysis=document.querySelector('#aiReview');if(analysis){analysis.hidden=true;analysis.innerHTML=''}});
 document.querySelector('#employeeName').addEventListener('input',e=>{const match=state.employees.find(employee=>employee.name.toLowerCase()===e.target.value.trim().toLowerCase());if(match){document.querySelector('#designation').value=match.designation||'';document.querySelector('#section').value=match.section||'';document.querySelector('#pss').value=match.pss||'';document.querySelector('#voltage').value=match.voltage||''}});
 document.querySelectorAll('input[name="language"]').forEach(el=>el.addEventListener('change',e=>{setInputLanguage(e.target.value);const analysis=document.querySelector('#aiReview');if(analysis){analysis.hidden=true;analysis.innerHTML=''}}));
 document.querySelector('#micButton').addEventListener('click',toggleRecording);document.querySelector('#uploadAudio').addEventListener('click',()=>document.querySelector('#audioFile').click());document.querySelector('#audioFile').onchange=uploadAudio;
 document.querySelector('#issueForm').addEventListener('submit',generateDraft);
 document.querySelector('#analyzeButton').addEventListener('click',()=>runIncidentAnalysis());
 ['employeeName','reason','incidentText'].forEach(id=>document.querySelector('#'+id).addEventListener('input',()=>{const analysis=document.querySelector('#aiReview');analysis.hidden=true;analysis.innerHTML='';if(id!=='employeeName')document.querySelector('#preferredSubject').value='';updateRepeatHint()}));
 if(!(window.SpeechRecognition||window.webkitSpeechRecognition)){document.querySelector('#micHelp').textContent='Live preview is not supported in this browser. Record or upload audio; AI transcribes it when you stop.'}
 const activeLanguage=selectedLanguage||'Auto';
 document.querySelectorAll('input[name="language"]').forEach(el=>{el.checked=el.value===activeLanguage});
 setInputLanguage(activeLanguage);updateRepeatHint();
}
function setInputLanguage(language){selectedLanguage=language;const field=document.querySelector('#incidentText');if(!field)return;const voiceOnly=language==='Odia';field.readOnly=voiceOnly;field.placeholder=voiceOnly?'Odia is voice-only. Tap the microphone or upload an audio recording.':'Type the incident details, or record/upload an explanation…';document.querySelector('#transcriptHint').textContent=voiceOnly?'Odia transcripts are read-only. Speak the full explanation, then review the words recognized.':language==='Auto'?'Auto-detect is on. Check names, dates and facts; AI will prepare an English summary and suggestion.':'Check names, dates, and facts before drafting.';document.querySelector('#micHelp').textContent=voiceOnly?'Odia is voice-only. The letter will be drafted in English.':language==='Auto'?'Speak in English, Hindi or Odia. AI detects the language; the letter is drafted in English.':'Speak in English, Hindi, or Odia. Odia can only be entered by voice.'}
function updateRepeatHint(){
 const el=document.querySelector('#repeatHint');
 if(!el)return;
 const name=document.querySelector('#employeeName')?.value.trim()||'';
 const reason=document.querySelector('#reason')?.value.trim()||'';
 const incident=document.querySelector('#incidentText')?.value.trim()||'';
 if(!name){el.hidden=true;el.innerHTML='';return}
 const employee={voltage:document.querySelector('#voltage')?.value||'',section:document.querySelector('#section')?.value.trim()||'',pss:document.querySelector('#pss')?.value.trim()||''};
 const prior=priorIncidentsFor(name,reason,incident,employee);
 if(!prior.length){el.hidden=true;el.innerHTML='';return}
 el.hidden=false;
 el.innerHTML=`<strong>Possible repeated incident</strong><span>${prior.length} earlier letter${prior.length===1?'':'s'} for ${escapeHtml(name)} may involve a similar issue. Check the wording before drafting.</span><div class="repeat-list">${prior.map(record=>`<span><b>${escapeHtml(record.ref||'Draft')}</b> · ${escapeHtml(record.documentType||'')} · ${escapeHtml(prettyDate(record.createdAt))}${record.reason?` · ${escapeHtml(record.reason)}`:''}</span>`).join('')}</div>`;
}
function analysisList(value,limit=4){
 const list=Array.isArray(value)?value:[value];
 return [...new Set(list.map(item=>String(item||'').trim()).filter(Boolean))].slice(0,limit);
}
async function runIncidentAnalysis(){
 const field=document.querySelector('#incidentText');
 const incident=String(field?.value||'').trim();
 if(!incident){showIssueError('Enter or record the incident explanation first.');field?.focus();return}
 if(!geminiApiKey){showIssueError('Gemini API key is not set. Open Settings and verify your key first.');return}
 const button=document.querySelector('#analyzeButton');
 const original=button?button.textContent:'';
 if(button){button.disabled=true;button.textContent='Analysing incident…'}
 showIssueError('');
 try{
   const employee={name:document.querySelector('#employeeName').value.trim(),designation:document.querySelector('#designation').value.trim(),voltage:document.querySelector('#voltage').value,section:document.querySelector('#section').value.trim(),pss:document.querySelector('#pss').value.trim()};
   const reason=document.querySelector('#reason').value.trim();
   const prior=priorIncidentsFor(employee.name,reason,incident,employee).map(record=>({ref:record.ref,documentType:record.documentType,createdAt:record.createdAt,reason:record.reason,status:record.status}));
   const payload={documentType:document.querySelector('#docType').value,employee,location:employeeLocation(employee),reason,incident,priorIncidents:prior};
   const raw=await callGeminiDirect([{role:'user',parts:[{text:`Analyse this incident for an official letter and return the required JSON:\n${JSON.stringify(payload)}`}]}],incidentAnalyst,{maxOutputTokens:2200,temperature:0.1});
   const data=parseAiJson(raw);
   incidentAnalysis={
     summary:String(data.summary||'').trim()||'The explanation was received. Review the facts before drafting.',
     category:String(data.category||'Other').trim(),
     riskLevel:['Low','Medium','High'].includes(String(data.riskLevel||'').trim())?String(data.riskLevel).trim():'Medium',
     repeated:Boolean(data.repeated),
     repeatNote:String(data.repeatNote||'').trim(),
     missingDetails:analysisList(data.missingDetails,4),
     questions:analysisList(data.questions,4),
     suggestedSubject:normalizeDateText(String(data.suggestedSubject||'').trim()),
     cleanedReason:normalizeDateText(String(data.cleanedReason||'').trim()),
     cleanedIncident:normalizeDateText(String(data.cleanedIncident||'').trim())||incident,
     prior
   };
   renderIncidentAnalysis(incidentAnalysis);
   toast('AI check complete. Confirm the missing facts before drafting.');
 }catch(error){
   showIssueError(error.message||'The AI check could not be completed. Please try again.');
 }finally{
   if(button){button.disabled=false;button.textContent=original||'✦ AI check & summarize'}
 }
}
function renderIncidentAnalysis(analysis){
 const host=document.querySelector('#aiReview');
 if(!host)return;
 const prior=Array.isArray(analysis.prior)?analysis.prior:[];
 const repeated=analysis.repeated||prior.length>0;
 const questions=analysis.questions.length?analysis.questions:analysis.missingDetails;
 host.innerHTML=`<section class="analysis-card"><div class="analysis-head"><div><div class="eyebrow">AI incident check</div><h2>Review before drafting</h2></div><span class="badge ${repeated?'review':''}">${repeated?'Repeat risk':'No repeat found'}</span></div><p class="analysis-summary">${escapeHtml(analysis.summary)}</p><div class="analysis-chips"><span>Category · ${escapeHtml(analysis.category)}</span><span>Risk · ${escapeHtml(analysis.riskLevel)}</span></div>${repeated?`<div class="analysis-warning"><strong>Possible repeated incident</strong><p>${escapeHtml(analysis.repeatNote||'This employee has a similar earlier letter. Confirm that the repetition is supported by the record before mentioning it.')}</p>${prior.length?`<ul>${prior.map(record=>`<li><b>${escapeHtml(record.ref||'Draft')}</b> · ${escapeHtml(record.documentType||'')} · ${escapeHtml(prettyDate(record.createdAt))}${record.reason?` · ${escapeHtml(record.reason)}`:''}</li>`).join('')}</ul>`:''}</div>`:''}${questions.length?`<div class="analysis-block"><strong>Please confirm these facts</strong><ul>${questions.map(question=>`<li>${escapeHtml(question)}</li>`).join('')}</ul></div>`:`<div class="analysis-block analysis-ok"><strong>No critical facts missing</strong><span>The explanation contains the key details needed for a draft.</span></div>`}${analysis.suggestedSubject?`<div class="analysis-block"><strong>Suggested subject</strong><p class="analysis-subject">${escapeHtml(analysis.suggestedSubject)}</p></div>`:''}<div class="analysis-actions"><button class="button primary" type="button" data-analysis-use="all">Use all suggestions</button><button class="button secondary" type="button" data-analysis-use="subject">Use subject</button><button class="button secondary" type="button" data-analysis-use="reason">Use cleaned reason</button><button class="button secondary" type="button" data-analysis-use="incident">Use English explanation</button><button class="text-link" type="button" data-analysis-close>Dismiss</button></div><div class="field-hint">Applying the English explanation replaces the current text. Review it before generating the letter.</div></section>`;
 host.hidden=false;
 host.scrollIntoView({behavior:'smooth',block:'nearest'});
}
function applyIncidentAnalysis(part){
 if(!incidentAnalysis)return;
 const subjectField=document.querySelector('#preferredSubject');
 const reasonField=document.querySelector('#reason');
 const incidentField=document.querySelector('#incidentText');
 let applied='';
 if((part==='all'||part==='subject')&&incidentAnalysis.suggestedSubject&&subjectField){subjectField.value=incidentAnalysis.suggestedSubject;applied='subject'}
 if((part==='all'||part==='reason')&&incidentAnalysis.cleanedReason&&reasonField){reasonField.value=incidentAnalysis.cleanedReason;applied=applied?'subject and reason':'reason'}
 if((part==='all'||part==='incident')&&incidentAnalysis.cleanedIncident&&incidentField){incidentField.value=incidentAnalysis.cleanedIncident;applied=applied?'all suggestions':applied?'reason and explanation':'explanation'}
 updateRepeatHint();
 toast(applied?`Applied ${applied}. Review the fields before generating.`:'Nothing to apply from this analysis.');
}
async function toggleRecording(){
  const micButton=document.querySelector('#micButton');
  const status=document.querySelector('#recordingStatus');
  const micTitle=document.querySelector('#micTitle');
  if(mediaRecorder?.state==='recording'){
    try{mediaRecorder.stop()}catch{}
    clearTimeout(recordTimer);
    return;
  }
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){
    document.querySelector('#audioFile')?.click();
    toast('Recording is unavailable in this browser. Choose an audio file instead.');
    return;
  }
  try{
    recordingStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
    const types=['audio/webm;codecs=opus','audio/webm','audio/mp4;codecs=mp4a.40.2','audio/mp4','audio/ogg;codecs=opus','audio/ogg'];
    const mimeType=typeof MediaRecorder.isTypeSupported==='function'?types.find(type=>MediaRecorder.isTypeSupported(type)):undefined;
    try{mediaRecorder=mimeType?new MediaRecorder(recordingStream,{mimeType,audioBitsPerSecond:128000}):new MediaRecorder(recordingStream)}
    catch{mediaRecorder=new MediaRecorder(recordingStream)}
    audioChunks=[];
    liveTranscript='';
    liveBaseValue=document.querySelector('#incidentText')?.value||'';
    incidentAnalysis=null;
    const previousAnalysis=document.querySelector('#aiReview');
    if(previousAnalysis){previousAnalysis.hidden=true;previousAnalysis.innerHTML=''}
    mediaRecorder.ondataavailable=event=>{if(event.data&&event.data.size)audioChunks.push(event.data)};
    mediaRecorder.onerror=()=>{
      stopLiveRecognition();
      stopRecordingStream();
      toast('Recording failed. Please upload an audio file instead.');
    };
    mediaRecorder.onstop=async()=>{
      clearTimeout(recordTimer);
      const type=mediaRecorder?.mimeType||mimeType||'audio/webm';
      const blob=new Blob(audioChunks,{type});
      stopLiveRecognition();
      stopRecordingStream();
      micButton?.classList.remove('recording');
      if(micButton)micButton.textContent='●';
      if(status)status.textContent='Preparing audio…';
      if(micTitle)micTitle.textContent='Transcribing audio…';
      await new Promise(resolve=>setTimeout(resolve,250));
      await transcribe(blob,liveTranscript,liveBaseValue);
    };
    liveRecognition=startLiveRecognition();
    mediaRecorder.start(1000);
    micButton?.classList.add('recording');
    if(micButton)micButton.textContent='■';
    if(micTitle)micTitle.textContent='Recording — tap to stop';
    if(status)status.textContent=liveRecognition?'Listening… speak now (live preview)':'Listening · AI transcribes when you stop';
    recordTimer=setTimeout(()=>{
      if(mediaRecorder?.state==='recording'){try{mediaRecorder.stop()}catch{}}
      toast('Recording stopped after five minutes.');
    },300000);
  }catch(error){
    stopLiveRecognition();
    stopRecordingStream();
    const message=error?.name==='NotAllowedError'?'Microphone permission was blocked. Allow the microphone in your browser settings, or upload an audio file.'
      :error?.name==='NotFoundError'?'No microphone was found on this device. Upload an audio file instead.'
      :error?.name==='NotReadableError'?'The microphone is busy in another app. Close it and try again, or upload an audio file.'
      :'Could not start the microphone. Upload an audio file instead.';
    toast(message);
    if(micTitle)micTitle.textContent='Record an explanation';
  }
}
function stopRecordingStream(){
  try{recordingStream?.getTracks().forEach(track=>track.stop())}catch{}
  recordingStream=null;
}
function recognitionLanguage(){
  if(selectedLanguage==='Hindi')return'hi-IN';
  if(selectedLanguage==='Odia')return'or-IN';
  if(selectedLanguage==='English')return'en-IN';
  const device=String(navigator.language||'').toLowerCase();
  if(device.startsWith('or'))return'or-IN';
  if(device.startsWith('hi'))return'hi-IN';
  return'en-IN';
}
function startLiveRecognition(){
  const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!Recognition)return null;
  try{
    const recognition=new Recognition();
    recognition.continuous=true;
    recognition.interimResults=true;
    recognition.maxAlternatives=3;
    recognition.lang=recognitionLanguage();
    recognition.onresult=event=>{
      let finalText='',interim='';
      for(let i=event.resultIndex;i<event.results.length;i++){
        const alternatives=event.results[i];
        let best=alternatives[0];
        for(let j=1;j<alternatives.length;j++)if((alternatives[j].confidence||0)>(best?.confidence||0))best=alternatives[j];
        const text=best?.transcript||'';
        if(event.results[i].isFinal)finalText+=text+' ';else interim+=text;
      }
      if(finalText)liveTranscript=(liveTranscript+' '+finalText).trim();
      renderLiveTranscript(interim);
      const status=document.querySelector('#recordingStatus');
      if(status)status.textContent=interim?`Listening: ${interim}`:liveTranscript?`Captured: ${liveTranscript.slice(-90)}`:'Listening…';
    };
    recognition.onerror=event=>{
      if(['not-allowed','service-not-allowed','audio-capture','network'].includes(event.error)){
        liveRecognition=null;
        const help=document.querySelector('#micHelp');
        if(help)help.textContent='Live preview is unavailable in this browser. The recording will still be transcribed by AI when you stop.';
      }
    };
    recognition.onend=()=>{
      if(liveRecognition!==recognition||mediaRecorder?.state!=='recording')return;
      try{recognition.start()}catch{}
    };
    recognition.start();
    return recognition;
  }catch{return null}
}
function stopLiveRecognition(){
  const recognition=liveRecognition;
  liveRecognition=null;
  if(!recognition)return;
  recognition.onend=null;
  recognition.onresult=null;
  recognition.onerror=null;
  try{recognition.abort()}catch{try{recognition.stop()}catch{}}
}
function renderLiveTranscript(interim=''){
  const field=document.querySelector('#incidentText');
  if(!field||liveBaseValue===null)return;
  field.value=[String(liveBaseValue||'').trim(),String(liveTranscript||'').trim(),String(interim||'').trim()].filter(Boolean).join(' ');
  field.scrollTop=field.scrollHeight;
}
async function uploadAudio(event){const file=event.target.files?.[0];event.target.value='';if(file){const ext=file.name.split('.').pop()?.toLowerCase();const guessed={m4a:'audio/m4a',mp3:'audio/mpeg',wav:'audio/wav',ogg:'audio/ogg',opus:'audio/ogg',aac:'audio/aac',flac:'audio/flac',webm:'audio/webm',mp4:'audio/mp4'}[ext];await transcribe(file.type?file:new Blob([file],{type:guessed||'application/octet-stream'}))}}
function speechLanguageHint(){
  if(selectedLanguage==='Hindi')return'Hindi (Devanagari script)';
  if(selectedLanguage==='Odia')return'Odia (Odia script)';
  if(selectedLanguage==='English')return'Indian English';
  return'the spoken language, which may be Indian English, Hindi, Odia or code-mixed speech';
}
function transcriptionContext(){
  const values=[
    ['Employee',document.querySelector('#employeeName')?.value.trim()],
    ['Designation',document.querySelector('#designation')?.value.trim()],
    ['Section',document.querySelector('#section')?.value.trim()],
    ['PSS',document.querySelector('#pss')?.value.trim()],
    ['Reason',document.querySelector('#reason')?.value.trim()]
  ].filter(([,value])=>value);
  return values.length?` For spelling only, the context includes: ${values.map(([label,value])=>`${label}: ${value}`).join('; ')}.`:'';
}
async function requestGeminiTranscript(base64,mimeType,prompt){
  const models=[...new Set(['gemini-3.5-transcribe','gemini-transcribe-1',geminiModel,...GEMINI_MODELS].filter(Boolean))];
  let lastError='';
  for(const modelName of models){
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),90000);
    let response;
    try{
      response=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(geminiApiKey)}`,{
        method:'POST',
        headers:{'content-type':'application/json'},
        body:JSON.stringify({
          contents:[{role:'user',parts:[{inlineData:{mimeType,data:base64}},{text:prompt}]}],
          generationConfig:{temperature:0,maxOutputTokens:4096}
        }),
        signal:controller.signal
      });
    }catch(error){
      clearTimeout(timer);
      throw new Error(error?.name==='AbortError'?'Transcription timed out. Try a shorter recording or upload a smaller file.':'Could not reach Gemini. Check your internet connection and try again.');
    }
    clearTimeout(timer);
    const payload=await response.json().catch(()=>({}));
    if(response.ok){
      const text=(payload.candidates?.[0]?.content?.parts||[]).map(part=>part.text||'').join('').trim();
      if(text)return text;
      lastError='Gemini returned an empty transcript.';
      continue;
    }
    lastError=payload.error?.message||`Transcription failed (${response.status}).`;
    if(response.status===401||response.status===403||response.status===429||/api key not valid|api_key_invalid|API key expired/i.test(lastError))break;
  }
  throw new Error(lastError||'Transcription failed. Please try again.');
}
async function transcribe(blob,fallbackText='',baseValue=null){
  const status=document.querySelector('#recordingStatus');
  const micTitle=document.querySelector('#micTitle');
  if(status)status.textContent='Transcribing…';
  if(micTitle)micTitle.textContent='Transcribing audio…';
  const applyText=text=>{
    const field=document.querySelector('#incidentText');
    if(!field||!String(text||'').trim())return;
    const base=baseValue===null?field.value:String(baseValue||'');
    field.value=base.trim()?`${base.trim()} ${String(text).trim()}`:String(text).trim();
  };
  try{
    if(!geminiApiKey)throw new Error('Gemini API key is not set. Open Settings and enter your Gemini API key to use AI transcription.');
    if(blob.size>20*1024*1024)throw new Error('Audio is larger than 20 MB. Record a shorter clip or upload a smaller file.');
    let prepared=blob;
    try{
      const wav=await blobToWavBlob(blob);
      if(wav)prepared=wav;
    }catch{}
    if(prepared.size>20*1024*1024)throw new Error('The prepared audio is larger than 20 MB. Record a shorter clip or upload a smaller file.');
    const base64=await blobToBase64(prepared);
    const mimeType=prepared.type||'audio/wav';
    if(status)status.textContent='Refining transcript with AI…';
    if(micTitle)micTitle.textContent='Refining transcript with AI…';
    const raw=await requestGeminiTranscript(
      base64,
      mimeType,
      `Transcribe this audio exactly in ${speechLanguageHint()}. Return only the transcript with correct punctuation, sentence boundaries and paragraph breaks. Do not translate, summarise, answer or add words. Preserve Hindi in Devanagari and Odia in Odia script.${transcriptionContext()}`
    );
    const transcript=String(raw||'').trim().replace(/^```[a-z]*\s*/i,'').replace(/```$/,'').replace(/^(transcript|transcription)\s*[:\-]\s*/i,'').replace(/^["'“”]+|["'“”]+$/g,'').trim();
    if(!transcript)throw new Error('No speech was detected. Please record again or upload another file.');
    applyText(transcript);
    updateRepeatHint();
    if(micTitle)micTitle.textContent='Transcript ready to review';
    if(status)status.textContent='';
    toast('Speech converted to text. Review names and numbers, then use AI check & summarize.');
  }catch(error){
    if(String(fallbackText||'').trim()){
      applyText(fallbackText);
      updateRepeatHint();
      if(micTitle)micTitle.textContent='Live transcript added';
      if(status)status.textContent='';
      toast(`AI refinement was unavailable. Added the browser's live transcript instead; check names and numbers.`);
      return;
    }
    if(baseValue!==null){
      const field=document.querySelector('#incidentText');
      if(field)field.value=String(baseValue||'');
    }
    if(micTitle)micTitle.textContent='Record an explanation';
    if(status)status.textContent='';
    showIssueError(error.message||'Transcription failed. Try uploading an audio file instead.');
  }
}
async function blobToBase64(blob){
  const bytes=new Uint8Array(await blob.arrayBuffer());
  let binary='';
  const chunk=0x8000;
  for(let i=0;i<bytes.length;i+=chunk)binary+=String.fromCharCode.apply(null,Array.from(bytes.subarray(i,i+chunk)));
  return btoa(binary);
}
async function blobToWavBlob(blob){
  const AudioCtx=window.AudioContext||window.webkitAudioContext;
  const OfflineCtx=window.OfflineAudioContext||window.webkitOfflineAudioContext;
  if(!AudioCtx||!OfflineCtx)return null;
  const context=new AudioCtx();
  try{
    const decoded=await context.decodeAudioData(await blob.arrayBuffer());
    const rate=16000;
    const length=Math.max(1,Math.ceil(decoded.duration*rate));
    const offline=new OfflineCtx(1,length,rate);
    const source=offline.createBufferSource();
    source.buffer=decoded;
    source.connect(offline.destination);
    source.start(0);
    const rendered=await offline.startRendering();
    const channel=rendered.getChannelData(0);
    const buffer=new ArrayBuffer(44+channel.length*2);
    const view=new DataView(buffer);
    const writeText=(offset,text)=>{for(let i=0;i<text.length;i++)view.setUint8(offset+i,text.charCodeAt(i))};
    writeText(0,'RIFF');
    view.setUint32(4,36+channel.length*2,true);
    writeText(8,'WAVE');
    writeText(12,'fmt ');
    view.setUint32(16,16,true);
    view.setUint16(20,1,true);
    view.setUint16(22,1,true);
    view.setUint32(24,rate,true);
    view.setUint32(28,rate*2,true);
    view.setUint16(32,2,true);
    view.setUint16(34,16,true);
    writeText(36,'data');
    view.setUint32(40,channel.length*2,true);
    for(let i=0;i<channel.length;i++){
      const sample=Math.max(-1,Math.min(1,channel[i]));
      view.setInt16(44+i*2,sample<0?sample*0x8000:sample*0x7fff,true);
    }
    return new Blob([buffer],{type:'audio/wav'});
  }finally{
    try{await context.close()}catch{}
  }
}
function showIssueError(message){
  const el=document.querySelector('#issueError');
  if(!el){if(String(message||'').trim())toast(message);return}
  if(!String(message||'').trim()){el.textContent='';el.style.display='none';return}
  el.textContent=message;
  el.style.display='block';
}
async function generateDraft(event){event.preventDefault();const button=document.querySelector('#generateButton'),incident=document.querySelector('#incidentText').value.trim();if(selectedLanguage==='Odia'&&!incident){showIssueError('Record or upload an Odia explanation first. Odia cannot be typed.');return}if(!incident){showIssueError('Enter or record the incident explanation first.');return}showIssueError('');button.disabled=true;button.textContent='Preparing English draft…';try{const employee={name:document.querySelector('#employeeName').value.trim(),designation:document.querySelector('#designation').value.trim(),voltage:document.querySelector('#voltage').value,section:document.querySelector('#section').value.trim(),pss:document.querySelector('#pss').value.trim()};if(employee.voltage==='11kV'&&!employee.section)throw new Error('Enter the employee section for an 11kV letter.');if(employee.voltage==='33kV'&&!employee.pss)throw new Error('Enter the PSS name for a 33kV letter.');if(!geminiApiKey)throw new Error('Gemini API key is not set. Open Settings, paste your Gemini API key and press Save key.');
const reasonField=document.querySelector('#reason');
const priorIncidents=priorIncidentsFor(employee.name,reasonField?.value.trim()||'',incident,employee).map(record=>({ref:record.ref,documentType:record.documentType,createdAt:record.createdAt,reason:record.reason,status:record.status}));
const input={documentType:document.querySelector('#docType').value,employee,location:employeeLocation(employee),reason:reasonField?.value.trim()||'',incidentDate:document.querySelector('#incidentDate').value,effectiveDate:document.querySelector('#effectiveDate').value,duration:document.querySelector('#duration').value.trim(),incident:incident.trim(),priorIncidents,preferredSubject:document.querySelector('#preferredSubject')?.value.trim()||'',inputLanguage:selectedLanguage,outputLanguage:'English'};
async function requestDraft(extraRule=''){
  const raw=await callGeminiDirect(
    [{role:'user',parts:[{text:`Draft a ${input.documentType} in English using only these facts:\n${JSON.stringify(input)}`}]}],
    letterSystem+extraRule,
    {maxOutputTokens:3000}
  );
  return parseGeminiDraft(raw);
}
function locationMismatch(text,voltage){
  if(voltage==='33kV'&&/\bsections?\b(?!\s*(?:officer|in-?charge)\b)/i.test(text))return 'section';
  if(voltage==='11kV'&&/\bPSS\b(?!\s*(?:operators?|in-?charge)\b)/i.test(text))return 'PSS';
  return '';
}
function draftFactIssues(draft){
  return locationMismatch([draft.subject,...draft.paragraphs].join(' '),input.employee.voltage);
}
let draft;
try{
  draft=await requestDraft();
  if(draftFactIssues(draft))throw new Error('location');
}catch{
  draft=await requestDraft('\nCRITICAL: The previous attempt mentioned a location that was not supplied. Do not use the word "section" for a 33kV employee and do not use the word "PSS" for an 11kV employee. Mention only the exact supplied location.');
  if(draftFactIssues(draft))throw new Error('The draft mentioned a location that was not supplied. Please generate again.');
}
const cleanedReason=String(draft.cleanedReason||'').trim();
if(cleanedReason&&reasonField){
  const currentReason=reasonField.value.trim();
  if(!currentReason||textSimilarity(currentReason,cleanedReason)>=0.35)reasonField.value=cleanedReason;
}
const {cleanedReason:ignoredCleanedReason,...letterDraft}=draft;
activeDraft={...letterDraft,documentType:input.documentType,reason:cleanedReason||reasonField?.value.trim()||input.reason,employee,incident,incidentDate:input.incidentDate,effectiveDate:input.effectiveDate,duration:input.duration,createdAt:new Date().toISOString().slice(0,10)};
if(input.preferredSubject)document.querySelector('#preferredSubject').value='';
renderPreview() } catch (error) { showIssueError(error.message); } finally { button.disabled = false; button.textContent = '✦ Generate English draft'; } }

function employeeLocation(employee){if(employee.voltage==='11kV')return employee.section||'';if(employee.voltage==='33kV')return employee.pss||'';return''}
function makeLetterHtml(draft,ref){const paras=draft.paragraphs.map(p=>`<p class="letter-paragraph">${escapeHtml(p)}</p>`).join('');const place=employeeLocation(draft.employee);const location=place?`<p class="letter-location">${draft.employee.voltage==='11kV'?'SECTION':'LOCATION'}- ${escapeHtml(place.toUpperCase())}</p>`:'';return `<article class="letter-page" id="letterPage"><div class="letter-top"><div class="letter-emblem">B C</div><div class="letter-ec">EC 2663</div><div class="letter-mobile">Mob: &nbsp;9811098990<br/> &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;9311098990</div><h2 class="letter-company">BRYN CONSTRUCTION CO.</h2><div class="letter-tagline">GOVT. ELECTRICAL CONTRACTOR &amp; GENERAL ORDER SUPPLIERS</div><div class="letter-gst">GST NO: 07AFOPG3599RIZE</div></div><div class="letter-ref"><strong>Ref. No.:</strong> ${escapeHtml(ref)}</div><div class="letter-title">${escapeHtml(letterTitle(draft.documentType))}</div><div class="letter-body" id="letterBody"><p class="letter-to">To,</p><p class="letter-name">Mr. ${escapeHtml(draft.employee.name)}</p>${location}<p class="letter-subject">Subject: ${escapeHtml(draft.subject||draft.reason)}</p><p class="letter-paragraph">Dear Mr. <strong>${escapeHtml(draft.employee.name)}</strong>,</p>${paras}</div><div class="letter-sign"><strong>For BRYN Construction</strong><img src="/assets/signature.jpeg" alt="Authorized signatory signature"/><span>Authorized Signatory</span></div><footer class="letter-footer"><div class="footer-cols"><span>Office Address:<br/><strong style="color:#0872bb">186-B, Hari Nagar Ashram,<br/>New Delhi-110014</strong></span><span>Registered Address:<br/><strong style="color:#0872bb">237-A, Hari Nagar Ashram,<br/>New Delhi-110014</strong></span></div><div class="footer-email">E-mail : brynconstco@rediffmail.com / brynconstco@gmail.com</div></footer></article>`}
function reviewEditorHtml(){
 if(!activeDraft||activeDraft.status==='Final')return '';
 const paragraphs=Array.isArray(activeDraft.paragraphs)?activeDraft.paragraphs:[];
 return `<section class="card review-editor" id="reviewEditor"><div class="review-head"><div><h2>Edit before saving</h2><p>Adjust the subject or paragraph wording. The letter, Word file and print/PDF update as you type.</p></div><span class="badge review">Editable</span></div><div class="field review-subject"><label for="reviewSubject">Subject line</label><input id="reviewSubject" value="${escapeHtml(activeDraft.subject||activeDraft.reason||'')}" placeholder="Subject line"/></div><div class="review-paragraphs">${paragraphs.map((paragraph,index)=>`<div class="review-paragraph-wrap"><div class="review-paragraph-head"><label for="reviewParagraph${index}">Paragraph ${index+1}</label><button class="text-link danger-link" type="button" data-remove-paragraph="${index}" ${paragraphs.length<=2?'disabled':''}>Remove</button></div><textarea id="reviewParagraph${index}" data-paragraph-index="${index}" rows="3" placeholder="Write this paragraph…">${escapeHtml(paragraph)}</textarea></div>`).join('')}</div><div class="review-actions"><button class="button secondary" type="button" data-action="addParagraph" ${paragraphs.length>=6?'disabled':''}>＋ Add paragraph</button><span class="field-hint">Keep the letter to one A4 page. Never add facts that are not verified.</span></div></section>`;
}
function bindReviewEditor(){
 const subject=document.querySelector('#reviewSubject');
 subject?.addEventListener('input',event=>{
   if(!activeDraft)return;
   activeDraft.subject=event.target.value;
   refreshLetterPage();
 });
 document.querySelectorAll('[data-paragraph-index]').forEach(field=>field.addEventListener('input',event=>{
   if(!activeDraft)return;
   const index=Number(event.target.dataset.paragraphIndex);
   if(!Array.isArray(activeDraft.paragraphs))activeDraft.paragraphs=[];
   activeDraft.paragraphs[index]=event.target.value;
   refreshLetterPage();
 }));
}
function refreshLetterPage(){
 const page=document.querySelector('#letterPage');
 if(!page||!activeDraft)return;
 page.outerHTML=makeLetterHtml(activeDraft,activeDraft.ref||'DRAFT');
 requestAnimationFrame(checkLetterFit);
}
function addReviewParagraph(){
 if(!activeDraft||activeDraft.status==='Final')return;
 if(!Array.isArray(activeDraft.paragraphs))activeDraft.paragraphs=[];
 if(activeDraft.paragraphs.length>=6){toast('A letter can have up to six paragraphs.');return}
 activeDraft.paragraphs.push('');
 renderPreview();
 requestAnimationFrame(()=>{const fields=document.querySelectorAll('[data-paragraph-index]');fields[fields.length-1]?.focus()});
}
function removeReviewParagraph(index){
 if(!activeDraft||activeDraft.status==='Final')return;
 if(!Array.isArray(activeDraft.paragraphs))return;
 if(activeDraft.paragraphs.length<=2){toast('Keep at least two paragraphs in the letter.');return}
 activeDraft.paragraphs.splice(index,1);
 renderPreview();
}
function renderPreview(){const ref=activeDraft.ref||'DRAFT';const isFinal=activeDraft.status==='Final',exportDisabled=activeDraft.id?'':'disabled',canSave=!isFinal&&(!activeDraft.id||activeDraft.createdBy===authUser.uid||userProfile?.role==='admin'),saveDisabled=canSave?'':'disabled';const finalize=!isFinal&&userProfile?.role==='admin'?'<button class="button primary" data-action="finalizeLetter">Finalize & save</button>':'';app.innerHTML=`${pageHeader('Draft preview','Review the English letter',isFinal?'Finalized letter · read-only preview':'Check the wording and details before saving. The reference format and signature position follow the supplied examples.')}
 ${reviewEditorHtml()}
 <div class="preview-toolbar"><span>${activeDraft.ref?`Reference ${escapeHtml(ref)}`:'Save the draft to reserve its unique reference number'} · English output · Signature anchored at bottom</span><div class="toolbar"><button class="button secondary" data-action="backToIssue">← Edit details</button><button class="button secondary" data-action="downloadWord" ${exportDisabled}>Download Word</button><button class="button secondary" data-action="printLetter" ${exportDisabled}>Print / Save PDF</button><button class="button secondary" data-action="saveDraft" ${saveDisabled}>${activeDraft.id?'Save changes':'Save draft'}</button>${finalize}</div></div><div class="letter-preview-wrap">${makeLetterHtml(activeDraft,ref)}</div><div id="fitWarning" class="fit-warning">The draft is too long for one page. Shorten the incident explanation or remove a paragraph.</div>`;bindReviewEditor();requestAnimationFrame(checkLetterFit)}
function checkLetterFit(){const body=document.querySelector('#letterBody'),page=document.querySelector('#letterPage'),warning=document.querySelector('#fitWarning');if(!body||!page)return;let size=12;body.style.fontSize=`${size}pt`;while(body.scrollHeight>body.clientHeight+2&&size>9.3){size-=.25;body.style.fontSize=`${size}pt`}const overflow=body.scrollHeight>body.clientHeight+2;warning.style.display=overflow?'block':'none';document.querySelectorAll('[data-action="printLetter"],[data-action="downloadWord"],[data-action="saveDraft"]').forEach(b=>b.disabled=overflow)}
async function saveDraft(final=false){if(!activeDraft)return;if(final&&userProfile?.role!=='admin'){toast('Only an administrator can finalize a letter.');return}try{let draft;if(activeDraft.id){draft={...activeDraft,status:final?'Final':'Draft',updatedBy:authUser.uid,updatedAt:new Date().toISOString()};const {id,...data}=draft;await updateDoc(doc(db,'letters',id),data)}else{const letterRef=doc(collection(db,'letters')),counterRef=doc(db,'counters','letters');let ref='';const createdAt=new Date().toISOString();await runTransaction(db,async transaction=>{const counter=await transaction.get(counterRef);const next=counter.exists()?counter.data().next+1:8;ref=`BRYN/${String(next).padStart(2,'0')}`;transaction.set(counterRef,{next,ref});const data={...activeDraft,ref,status:'Draft',createdBy:authUser.uid,createdByName:userProfile.name||authUser.phoneNumber||"",updatedBy:authUser.uid,createdAt};transaction.set(letterRef,data)});draft={...activeDraft,id:letterRef.id,ref,status:'Draft',createdBy:authUser.uid,createdByName:userProfile.name||authUser.phoneNumber||"",updatedBy:authUser.uid,createdAt};if(final){draft={...draft,status:'Final',updatedAt:new Date().toISOString()};const {id,...data}=draft;await updateDoc(doc(db,'letters',id),data)}}activeDraft=draft;const index=state.records.findIndex(r=>r.id===draft.id);if(index>=0)state.records[index]=draft;else state.records.push(draft);const {id,...stored}=draft;knownRecords.set(id,JSON.stringify(stored));await writeAudit(final?'finalized-letter':'saved-draft',id);toast(`${final?'Final letter':'Draft'} ${draft.ref} saved securely.`);if(draft.status==='Final')setPage('records');else renderPreview()}catch(error){toast(error.message||'Could not save the letter to Firestore.')}}
function printLetter(){checkLetterFit();if(document.querySelector('#fitWarning').style.display==='block'){toast('Shorten the letter before printing to keep it on one page.');return}document.querySelector('#printRoot').innerHTML=document.querySelector('#letterPage').outerHTML;document.body.classList.add('printing');window.print();setTimeout(()=>{document.body.classList.remove('printing');document.querySelector('#printRoot').innerHTML=''},1000)}
async function downloadWord(){const pageEl=document.querySelector('#letterPage');if(!pageEl)return;const response=await fetch('/assets/signature.jpeg');const bytes=new Uint8Array(await response.arrayBuffer());let binary='';for(const byte of bytes)binary+=String.fromCharCode(byte);const base64=btoa(binary);const html=pageEl.outerHTML.replace('/assets/signature.jpeg',`data:image/jpeg;base64,${base64}`);const documentHtml=`<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4;margin:0}body{margin:0}.letter-page{position:relative;width:210mm;height:297mm;padding:12mm 17mm 14mm;overflow:hidden;font:12pt/1.31 'Times New Roman',serif;color:#141414}.letter-top{height:36mm;position:relative;text-align:center}.letter-ec{position:absolute;left:-7mm;top:9mm;font-weight:bold}.letter-mobile{position:absolute;right:0;top:0;text-align:right;font:bold 9pt Arial}.letter-emblem{position:absolute;left:-6mm;top:-6mm;color:#855038;font:bold 14pt Georgia}.letter-company{font:bold 21pt Georgia;color:#214c79;border-bottom:2px solid;margin:10mm 13mm 2px}.letter-tagline{font:bold 9pt;text-align:center;border-bottom:1px solid;margin:0 13mm}.letter-gst{text-align:center;font:bold 9pt Arial;color:#984b12;margin-top:3px}.letter-ref{position:absolute;right:17mm;top:39mm;font-size:11pt}.letter-title{position:absolute;top:49mm;left:0;right:0;text-align:center;font:bold 15pt;text-decoration:underline}.letter-body{position:absolute;top:62mm;left:17mm;right:17mm;bottom:62mm;overflow:hidden;line-height:1.28}.letter-to{font-weight:bold;margin-bottom:7mm}.letter-name{color:#3177be;font-weight:bold;font-size:13pt;margin:0 0 5mm}.letter-location,.letter-subject{font-weight:bold;margin:0 0 5mm}.letter-paragraph{margin:0 0 4.2mm;text-align:justify}.letter-sign{position:absolute;left:17mm;bottom:31mm;width:80mm;height:28mm;font-size:11pt}.letter-sign img{display:block;width:35mm;height:15mm;object-fit:contain;margin:1mm 0}.letter-footer{position:absolute;left:4.5mm;right:4.5mm;bottom:5mm;border-top:1mm solid #365f9d;padding:2mm 5mm 0;font:bold 9pt Arial;color:#0872bb}.footer-cols{display:flex;justify-content:space-between}.footer-cols span{color:#995015}.footer-cols span strong{color:#0872bb}.footer-email{text-align:center;color:#0872bb;margin-top:1mm;font-size:8pt}</style></head><body>${html}</body></html>`;const blob=new Blob([documentHtml],{type:'application/msword'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`${activeDraft.ref.replace('/','-')}-${activeDraft.documentType.replaceAll(' ','-')}.doc`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1200)}

function renderTemplates(){app.innerHTML=`${pageHeader('Reference library','Templates','Formats available from the supplied documents. The original files remain unchanged.')}
 <div class="grid dashboard-grid"><div class="card"><div class="panel-head"><div><h2>Available letter examples</h2><p>Checked against the six supplied one-page PDF samples</p></div></div><div class="template-list"><div class="template-row"><div><strong>Suspension letter</strong><span>05.AMIT PATEL SUSPENSION LETTER.pdf · 06.RAJESH MAJHI SUSPENSION LEETER.pdf</span></div><span class="badge">Available</span></div><div class="template-row"><div><strong>Show cause notice</strong><span>04.Pramod barik.pdf · SHOW CAUSE NOTICE</span></div><span class="badge">Available</span></div><div class="template-row"><div><strong>Memo</strong><span>07.PRASANT KUMAR PADHI MEMO.pdf · irregular attendance</span></div><span class="badge">Available</span></div><div class="template-row"><div><strong>Warning letter</strong><span>01.DEBIT KERKETTA.pdf · 02.ANUP WARNING LEETER.pdf</span></div><span class="badge">Available</span></div><div class="template-row"><div><strong>Termination letter</strong><span>Approved BRYN Construction format · one page</span></div><span class="badge">Available</span></div><div class="template-row"><div><strong>Word format.docx</strong><span>Original Word file and signature · retained as provided</span></div><span class="badge">Source</span></div></div></div>
 <div class="card form-card"><h2 class="form-section-title">Template safeguards</h2><div class="notice">The print layout uses the visible structure of the samples: BRYN company heading, reference number, centred document title, employee and location, subject, body, signoff, original signature and footer.</div><div class="notice" style="margin-top:12px">Suspension, show-cause, memo, warning and termination formats are ready. Dates are written as DD.MM.YYYY, matching the supplied references.</div><div class="notice" style="margin-top:12px">For a 33kV employee the location uses only the supplied PSS. For an 11kV employee it uses only the supplied section. No other place name is added.</div><div class="notice" style="margin-top:12px">The supplied DOCX contains a BRYN signature block and company letterhead details. It is not modified by this app.</div></div></div>`}
function importCsvClick(){document.querySelector('#csvFile')?.click()}
function parseCsv(text){
 const grid=[];let row=[],cell='',quoted=false;const input=String(text).replace(/^\uFEFF/,'');
 for(let i=0;i<input.length;i++){const ch=input[i];if(ch==='"'&&quoted&&input[i+1]==='"'){cell+='"';i++}else if(ch==='"'){quoted=!quoted}else if(ch===','&&!quoted){row.push(cell);cell=''}else if((ch==='\n'||ch==='\r')&&!quoted){if(ch==='\r'&&input[i+1]==='\n')i++;row.push(cell);if(row.some(value=>String(value).trim()))grid.push(row);row=[];cell=''}else cell+=ch}
 row.push(cell);if(row.some(value=>String(value).trim()))grid.push(row);if(grid.length<2)return[];
 const headers=grid[0].map(h=>String(h||'').trim().toLowerCase());const index=(...names)=>headers.findIndex(h=>names.some(name=>h===name||h.includes(name)));
 const codeI=index('employee code / number','employee code','employee id','emp code'),nameI=index('name of the contractual personel','name of the contractual personnel','employee name','name'),phoneI=index('mobile number','contact number','phone'),desI=index('designation'),pssI=index('job location (pss)','pss'),secI=index('section'),voltageI=index('voltage','category','scope of work');
 if(codeI<0||nameI<0||phoneI<0)throw new Error('CSV needs employee code, employee name, and mobile number columns.');
 const seen=new Set();return grid.slice(1).map(cols=>{const employeeCode=String(cols[codeI]||'').trim(),name=String(cols[nameI]||'').trim(),phone=String(cols[phoneI]||'').trim(),sourceVoltage=voltageI>=0?String(cols[voltageI]||'').trim().toLowerCase():'';const matches=[...sourceVoltage.matchAll(/(?:^|\D)(11|33)\s*k?v?(?=\D|$)/g)].map(match=>match[1]);const voltage=sourceVoltage.includes('11')&&sourceVoltage.includes('33')?'':matches.length?`${matches[0]}kV`:'';if(!employeeCode&&!name&&!phone)return null;if(!employeeCode||!name||!phone)throw new Error('Every employee row needs a code, name, and mobile number.');if(seen.has(employeeCode))throw new Error(`Duplicate employee code: ${employeeCode}`);seen.add(employeeCode);return{employeeCode,id:employeeCode.replace(/\//g,'_'),name,phone,designation:desI>=0?String(cols[desI]||'').trim():'',pss:pssI>=0?String(cols[pssI]||'').trim():'',section:secI>=0?String(cols[secI]||'').trim():'',voltage}}).filter(Boolean)
}function exportCsv(){const header=['Reference','Date','Employee Name','Designation','Section','Document Type','Reason','Status'];const rows=state.records.map(r=>[r.ref,r.createdAt,r.employee.name,r.employee.designation,r.employee.section,r.documentType,r.reason,r.status]);const quote=value=>`"${String(value??'').replaceAll('"','""')}"`;const csv=[header,...rows].map(row=>row.map(quote).join(',')).join('\r\n');download(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}),'coolflex-letter-register.csv')}
function download(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),500)}
function openRecord(id){const r=state.records.find(item=>item.id===id);if(!r)return;activeDraft=r;renderPreview()}

function renderEmployees(){
 const admin=userProfile?.role==='admin';
 const importButton=admin?'<button class="button secondary" data-action="importCsv">⇧ Import manpower workbook CSV</button>':'';
 const addForm=admin?`<form id="employeeForm" class="card form-card"><h2 class="form-section-title">Add employee</h2><div class="field"><label for="empCode">Employee code</label><input id="empCode" required/></div><div class="field"><label for="empName">Employee name</label><input id="empName" required/></div><div class="field"><label for="empPhone">Mobile number</label><input id="empPhone" type="tel" required/></div><div class="field"><label for="empDesignation">Designation</label><input id="empDesignation"/></div><div class="row"><div class="field"><label for="empPss">PSS</label><input id="empPss"/></div><div class="field"><label for="empSection">Section</label><input id="empSection"/></div></div><div class="field"><label for="empVoltage">Voltage</label><select id="empVoltage"><option value="">Select</option><option>11kV</option><option>33kV</option></select></div><button class="button primary" type="submit">Add to directory</button></form>`:'';
 app.innerHTML=`${pageHeader('Employee master','Employees','Shared employee directory. Only the required roster fields are stored.',importButton)}<div class="employee-layout"><div class="card"><div class="panel-head"><div><h2>Employee directory</h2><p>${state.employees.length} employees in the division directory</p></div></div>${state.employees.length?`<div class="table-wrap"><table class="table"><thead><tr><th>Employee code</th><th>Name</th><th>Mobile</th><th>Designation</th><th>PSS</th><th>Section</th><th>Voltage</th></tr></thead><tbody>${state.employees.map(e=>`<tr><td>${escapeHtml(e.employeeCode||e.id)}</td><td class="strong">${escapeHtml(e.name)}</td><td>${escapeHtml(e.phone||'—')}</td><td>${escapeHtml(e.designation||'—')}</td><td>${escapeHtml(e.pss||'—')}</td><td>${escapeHtml(e.section||'—')}</td><td>${escapeHtml(e.voltage||'—')}</td></tr>`).join('')}</tbody></table></div>`:`<div class="empty-state"><div class="empty-mark">♙</div><strong>Employee list is empty</strong>${admin?'Import the manpower CSV or add an employee. Family names and address fields are not imported.':'Ask an administrator to import the division employee list.'}</div>`}</div>${addForm}</div>${admin?'<input type="file" id="csvFile" accept=".csv,text/csv" hidden/>':''}`;
 if(admin){document.querySelector('#employeeForm').addEventListener('submit',async e=>{e.preventDefault();const employee={id:document.querySelector('#empCode').value.trim().replace(/\//g,'_'),employeeCode:document.querySelector('#empCode').value.trim(),name:document.querySelector('#empName').value.trim(),phone:normalizePhone(document.querySelector('#empPhone').value),designation:document.querySelector('#empDesignation').value.trim(),pss:document.querySelector('#empPss').value.trim(),section:document.querySelector('#empSection').value.trim(),voltage:document.querySelector('#empVoltage').value};try{await setDoc(doc(db,'employees',employee.id),Object.fromEntries(Object.entries(employee).filter(([k])=>k!=='id')));await writeAudit('added-employee',employee.id);toast('Employee added to the division directory.');await loadWorkspace();renderEmployees()}catch(error){toast(error.message)}});document.querySelector('#csvFile').onchange=importCsv}
}
async function importCsv(event){const file=event.target.files?.[0];event.target.value='';if(!file)return;try{if(userProfile?.role!=='admin')throw new Error('Only an administrator can import employees.');const parsed=parseCsv(await file.text());if(!parsed.length)throw new Error('No employee rows were found.');if(!confirm(`Import ${parsed.length} employees? Only employee code, name, phone, designation, PSS, section, and voltage will be stored.`))return;const batch=db.batch();for(const row of parsed){batch.set(db.collection('employees').doc(row.id),{employeeCode:row.employeeCode,id:row.id,name:row.name,phone:row.phone,designation:row.designation,pss:row.pss,section:row.section,voltage:row.voltage,updatedAt:new Date().toISOString(),updatedBy:authUser.uid},{merge:true});}await batch.commit();await db.collection('auditLogs').add({actorId:authUser.uid,actorName:userProfile.name||authUser.phoneNumber||'',action:'imported-employees',recordId:String(parsed.length),createdAt:new Date().toISOString()});await loadWorkspace();toast(`${parsed.length} employee records imported securely.`);renderEmployees()}catch(error){toast(error.message)}}
function employeeOption(employee){return `${employee.employeeCode||employee.id} · ${employee.name}`}
function renderUsers(){
 if(userProfile?.role!=='admin'){setPage('dashboard');return}
 const users=[...state.users].sort((a,b)=>String(a.name||'').localeCompare(String(b.name||'')));
 const options=state.employees.map(e=>`<option value="${escapeHtml(employeeOption(e))}"></option>`).join('');
 app.innerHTML=`${pageHeader('Administration','Users & access','Grant password-protected access to selected employees from the roster.')}<div class="employee-layout"><section class="card form-card"><h2 class="form-section-title">Add employee access</h2><form id="userForm"><div class="field"><label for="userEmployeeInput">Find employee by code or name</label><input id="userEmployeeInput" list="userEmployeeOptions" autocomplete="off" placeholder="Start typing a code or name" required/><datalist id="userEmployeeOptions">${options}</datalist><div class="field-hint">Only employees in the imported roster can be added.</div></div><div class="field"><label for="userPhonePreview">Registered mobile number</label><input id="userPhonePreview" readonly placeholder="Choose an employee"/></div><div class="row"><div class="field"><label for="userRoleInput">Role</label><select id="userRoleInput"><option value="user">User</option><option value="coordinator">Coordinator</option><option value="safety_officer">Safety Officer</option><option value="admin">Administrator</option></select></div><div class="field"><label for="userDesignationInput">Designation</label><input id="userDesignationInput" readonly/></div></div><div class="field"><label for="userPasswordInput">Password</label><input id="userPasswordInput" type="password" minlength="8" autocomplete="new-password" required/><div class="field-hint">At least 8 characters. Admin can set a new password when updating access.</div></div><button class="button primary" type="submit">Save employee access</button></form><div class="notice" style="margin-top:14px">Sign-in accounts are created in Firebase Authentication. Passwords are stored as one-way hashes and are never written to Firestore. If the mobile number already has an account, the role is updated and the existing password is kept.</div></section><section class="card"><div class="panel-head"><div><h2>Registered users</h2><p>${users.length} accounts in the access directory</p></div></div>${users.length?`<div class="table-wrap"><table class="table"><thead><tr><th>Name</th><th>Phone</th><th>Role</th><th>Designation</th><th>Status</th><th>Action</th></tr></thead><tbody>${users.map(u=>`<tr><td class="strong">${escapeHtml(u.name||'—')}</td><td>${escapeHtml(u.phone||'—')}</td><td>${escapeHtml(roleLabels[u.role]||u.role)}</td><td>${escapeHtml(u.designation||'—')}</td><td>${u.active?badge('Active'):badge('Draft')}</td><td>${u.role==='admin'?'—':`<button class="text-link" data-user-toggle="${escapeHtml(u.id)}" data-active="${u.active?'true':'false'}">${u.active?'Deactivate':'Reactivate'}</button>`}</td></tr>`).join('')}</tbody></table></div>`:`<div class="empty-state"><strong>No staff accounts yet</strong>Add authorized Coordinator, Safety Officer, and User accounts from the employee roster.</div>`}</section></div>`;
 const employeeInput=document.querySelector('#userEmployeeInput');employeeInput.addEventListener('input',()=>{const employee=state.employees.find(item=>employeeOption(item)===employeeInput.value);document.querySelector('#userPhonePreview').value=employee?.phone||'';document.querySelector('#userDesignationInput').value=employee?.designation||''});
 document.querySelector('#userForm').addEventListener('submit',saveManagedUser);
 document.querySelectorAll('[data-user-toggle]').forEach(button=>button.addEventListener('click',()=>setUserActive(button.dataset.userToggle,button.dataset.active!=='true')))
}
async function createAuthAccount(email,password,displayName){
  const response=await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(firebaseConfig.apiKey)}`,{
    method:'POST',
    headers:{'content-type':'application/json'},
    body:JSON.stringify({email,password,returnSecureToken:true})
  });
  const payload=await response.json().catch(()=>({}));
  if(!response.ok){
    const error=new Error(payload.error?.message||'Could not create the sign-in account.');
    error.code=String(payload.error?.message||'UNKNOWN').split(' : ')[0];
    throw error;
  }
  if(displayName&&payload.idToken){
    fetch(`https://identitytoolkit.googleapis.com/v1/accounts:update?key=${encodeURIComponent(firebaseConfig.apiKey)}`,{
      method:'POST',
      headers:{'content-type':'application/json'},
      body:JSON.stringify({idToken:payload.idToken,displayName,returnSecureToken:true})
    }).catch(()=>{});
  }
  return payload.localId;
}
async function saveManagedUser(event){
  event.preventDefault();
  const selected=document.querySelector('#userEmployeeInput').value;
  const employee=state.employees.find(item=>employeeOption(item)===selected);
  if(!employee){toast('Select an employee from the roster.');return}
  const password=document.querySelector('#userPasswordInput').value;
  if(password.length<8){toast('Password must be at least 8 characters.');return}
  let phone;
  try{phone=normalizePhone(employee.phone)}
  catch{toast('This employee has an invalid mobile number in the roster.');return}
  const email=`${phone}@coolflex.internal`;
  const role=document.querySelector('#userRoleInput').value;
  const profileData={name:employee.name,phone,role,designation:employee.designation||'',division:'Sundargarh',active:true,employeeCode:employee.employeeCode||''};
  const authMessages={
    EMAIL_EXISTS:'This mobile number already has a sign-in account.',
    WEAK_PASSWORD:'Password is too weak. Use at least 8 characters.',
    OPERATION_NOT_ALLOWED:'Email/password sign-in is disabled in Firebase Console.',
    INVALID_EMAIL:'The employee mobile number could not be converted to a sign-in ID.',
    TOO_MANY_ATTEMPTS_TRY_LATER:'Too many attempts. Wait a few minutes and try again.'
  };
  try{
    let uid;
    try{
      uid=await createAuthAccount(email,password,employee.name);
    }catch(error){
      if(error.code!=='EMAIL_EXISTS')throw new Error(authMessages[error.code]||error.message);
      const existing=state.users.find(user=>{
        try{return normalizePhone(user.phone)===phone}catch{return false}
      });
      if(!existing){
        throw new Error('This mobile number already has a Firebase sign-in account, but no division profile was found. Remove that account in Firebase Console → Authentication, then try again.');
      }
      if(existing.name&&employee.name&&existing.name.trim().toLowerCase()!==employee.name.trim().toLowerCase()&&existing.employeeCode&&employee.employeeCode&&existing.employeeCode!==employee.employeeCode){
        throw new Error(`This mobile number is already registered to ${existing.name}. One mobile number can have only one account. Use a different number for ${employee.name}.`);
      }
      await db.collection('users').doc(existing.id).set({...profileData,updatedAt:new Date().toISOString(),updatedBy:authUser.uid},{merge:true});
      await db.collection('auditLogs').add({actorId:authUser.uid,actorName:userProfile.name||authUser.phoneNumber||'',action:'updated-user-access',recordId:existing.id,createdAt:new Date().toISOString()});
      await loadWorkspace();
      toast('This account already existed. Role and profile were updated; the existing password was kept. The user can change it in Settings after signing in.');
      renderUsers();
      return;
    }
    await db.collection('users').doc(uid).set({...profileData,createdAt:new Date().toISOString(),createdBy:authUser.uid});
    await db.collection('auditLogs').add({actorId:authUser.uid,actorName:userProfile.name||authUser.phoneNumber||'',action:'created-user',recordId:uid,createdAt:new Date().toISOString()});
    await loadWorkspace();
    toast('Employee access saved. They can sign in with their registered number and password.');
    renderUsers();
  }catch(error){
    toast(error.message||'Could not save the user.');
  }
}
async function setUserActive(uid,active){const profile=state.users.find(user=>user.id===uid);if(!profile)return;try{await db.collection('users').doc(uid).update({active});await loadWorkspace();renderUsers()}catch(error){toast(error.message||'Could not update access.')}}
function incidentCategory(record){
  const text=`${record.reason||''} ${record.subject||''} ${record.incident||''}`.toLowerCase();
  if(/alcohol|drunk|intoxic|liquor/.test(text))return'Alcohol or substance';
  if(/helmet|ppe|safety shoe|safety belt|harness|safety violation|worksite/.test(text))return'Safety violation';
  if(/absent|absence/.test(text))return'Unauthorized absence';
  if(/late|attendance|leave/.test(text))return'Irregular attendance';
  if(/insubordinat|misbehav|abuse|assault|fight|disobey/.test(text))return'Misconduct';
  if(/neglig|careless|dereliction/.test(text))return'Negligence of duty';
  if(/performance|slow|delay|incompeten/.test(text))return'Performance';
  return'Other';
}
function categoryBreakdown(rows){
  const order=['Safety violation','Alcohol or substance','Unauthorized absence','Irregular attendance','Misconduct','Negligence of duty','Performance','Other'];
  const counts=new Map(order.map(name=>[name,0]));
  rows.forEach(record=>counts.set(incidentCategory(record),(counts.get(incidentCategory(record))||0)+1));
  return order.filter(name=>counts.get(name)).map(name=>({name,count:counts.get(name)}));
}
function renderReports(){const total=state.records.length,final=state.records.filter(r=>r.status==='Final').length,drafts=state.records.filter(r=>r.status==='Draft').length,types=DOC_TYPES;const sorted=[...state.records].sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')));const categories=categoryBreakdown(sorted);app.innerHTML=`${pageHeader('Division analytics','Reports','Build a printable PDF report from shared letter records.',`<button class="button primary" data-action="reportPdf">⇩ Download PDF report</button>`)}<section class="grid kpi-grid">${types.map(type=>`<div class="card kpi-card"><div class="kpi-top">${escapeHtml(type)}</div><div class="kpi-value">${state.records.filter(r=>r.documentType===type).length}</div><div class="kpi-note">Shared register</div></div>`).join('')}<div class="card kpi-card"><div class="kpi-top">Final / Draft</div><div class="kpi-value">${final} / ${drafts}</div><div class="kpi-note">${total} total records</div></div></section><section class="card panel" style="margin-bottom:16px"><div class="panel-head"><div><h2>Incident categories</h2><p>Grouped from the saved reason, subject and explanation text.</p></div></div><div class="category-strip">${categories.length?categories.map(item=>`<span><b>${item.count}</b>${escapeHtml(item.name)}</span>`).join(''):'<span class="muted">No saved letters yet.</span>'}</div></section><section class="card panel"><div class="panel-head"><div><h2>Register preview</h2><p>The PDF includes reference, employee, location, document, incident category, date, status and creator.</p></div></div>${recordTable(sorted)}</section>`}
function reportHtml(){const rows=[...state.records].sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')));const categories=categoryBreakdown(rows);return `<article class="report-page"><header class="report-heading"><div class="report-company">BRYN CONSTRUCTION CO.</div><div>DIVISION LETTER REGISTER</div><div>Report generated ${new Intl.DateTimeFormat('en-IN',{dateStyle:'long'}).format(new Date())}</div></header><section class="report-summary"><span>Total records <strong>${rows.length}</strong></span><span>Final <strong>${rows.filter(r=>r.status==='Final').length}</strong></span><span>Draft <strong>${rows.filter(r=>r.status==='Draft').length}</strong></span><span>Show cause <strong>${rows.filter(r=>r.documentType==='Show Cause Notice').length}</strong></span></section><table class="report-table"><thead><tr><th>Reference</th><th>Date</th><th>Employee</th><th>Designation</th><th>Location</th><th>Document</th><th>Incident category</th><th>Generated by</th><th>Status</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${escapeHtml(r.ref||'')}</td><td>${escapeHtml(r.createdAt||'')}</td><td>${escapeHtml(r.employee?.name||'')}</td><td>${escapeHtml(r.employee?.designation||'')}</td><td>${escapeHtml(employeeLocation(r.employee||{})||'')}</td><td>${escapeHtml(r.documentType||'')}</td><td>${escapeHtml(incidentCategory(r))}</td><td>${escapeHtml(r.createdByName||r.createdBy||'')}</td><td>${escapeHtml(r.status||'')}</td></tr>`).join('')}</tbody></table><footer class="report-footer">Confidential division record · COOLFLEX${categories.length?` · Incident mix: ${categories.map(item=>`${item.name} ${item.count}`).join(', ')}`:''}</footer></article>`}function exportReportPdf(){document.querySelector('#printRoot').innerHTML=reportHtml();document.body.classList.add('printing');window.print();setTimeout(()=>{document.body.classList.remove('printing');document.querySelector('#printRoot').innerHTML=''},1200)}function renderSettings(){app.innerHTML=`${pageHeader('Workspace configuration','Settings','Firebase sign-in, shared records, and device-side Gemini configuration.')}<div class="settings-grid"><section class="card setting-card"><h2>Gemini service</h2><p>Enter your Gemini API key below. It is stored only on this device (browser localStorage), not on Firebase.</p><div class="field"><label for="geminiKeyInput">Gemini API key</label><input id="geminiKeyInput" type="password" autocomplete="off" placeholder="AIza..."/></div><div class="field"><label for="geminiModelInput">Model (auto-selected free-tier model)</label><select id="geminiModelInput"><option value="${escapeHtml(geminiModel)}">${escapeHtml(geminiModel)}</option></select><div class="field-hint" id="geminiModelHint">Save the API key to load the models available to your key.</div></div><div class="toolbar"><button class="button primary" id="saveGeminiKey">Save key</button><button class="button secondary" id="testGeminiKey">Test connection</button><button class="button secondary" id="refreshGeminiModels">Refresh models</button><button class="button secondary" id="clearGeminiKey">Clear key</button></div><div class="notice"><strong id="geminiStatus">Checking…</strong><br/>Key stored on this device only. Letter drafting and transcription call Gemini directly from your browser.</div></section><section class="card setting-card"><h2>Letter format</h2><p>Official sample format settings used by the preview.</p><div class="notice"><strong>Page</strong> A4 portrait, single page<br/><strong>Language</strong> English output<br/><strong>Signoff</strong> BRYN Construction signature anchored above footer<br/><strong>Export</strong> Word-compatible .doc and print-to-PDF</div></section><section class="card setting-card"><h2>Shared records</h2><p>Letters and employee details are stored in Cloud Firestore and restricted to active Firebase users.</p><div class="toolbar"><button class="button secondary" data-action="export">Export letter CSV</button></div></section><section class="card setting-card"><h2>Speech input</h2><p>Recording is converted to WAV and transcribed directly by Gemini on this device. Browsers with live speech recognition show words while you speak; otherwise the transcript appears when you stop. Microphone access requires HTTPS or localhost.</p><div class="notice">Audio upload is available when browser recording is unsupported. Odia is voice-only; generated letters are in English.</div></section><section class="card setting-card"><h2>Change Password</h2><p>Change your account password. Minimum 8 characters.</p><form id="changePasswordForm"><div class="field"><label for="currentPassword">Current password</label><input id="currentPassword" type="password" autocomplete="current-password" required/></div><div class="field"><label for="newPassword">New password</label><input id="newPassword" type="password" autocomplete="new-password" minlength="8" required/></div><div class="field"><label for="confirmPassword">Confirm new password</label><input id="confirmPassword" type="password" autocomplete="new-password" minlength="8" required/></div><div class="toolbar"><button class="button primary" type="submit">Change password</button></div></section></div>`;checkHealth();document.querySelector('#saveGeminiKey')?.addEventListener('click',saveGeminiKey);document.querySelector('#testGeminiKey')?.addEventListener('click',testGeminiKey);document.querySelector('#refreshGeminiModels')?.addEventListener('click',()=>loadGeminiModels({force:true}));document.querySelector('#clearGeminiKey')?.addEventListener('click',clearGeminiKey);document.querySelector('#changePasswordForm')?.addEventListener('submit',changePassword);if(geminiApiKey)loadGeminiModels({silent:true})}
async function changePassword(event){
  event.preventDefault();
  const btn = event.target.querySelector('button[type="submit"]');
  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Changing…';
  try{
    const currentPassword = document.querySelector('#currentPassword').value;
    const newPassword = document.querySelector('#newPassword').value;
    const confirmPassword = document.querySelector('#confirmPassword').value;
    if(newPassword !== confirmPassword) throw new Error('New password and confirm password do not match.');
    if(newPassword.length < 8) throw new Error('Password must be at least 8 characters.');
    if(!authUser) throw new Error('Not signed in.');
    // Re-authenticate with current password
    const email = authUser.email || authUser.phoneNumber + '@coolflex.internal';
    await signInWithEmailAndPassword(auth, email, currentPassword);
    // Update password
    await auth.currentUser.updatePassword(newPassword);
    event.target.reset();
    toast('Password changed successfully.');
  }catch(error){
    toast(error.message||'Password change failed.');
  }finally{
    btn.disabled = false;
    btn.textContent = originalText;
  }
}

async function checkHealth(){const el=document.querySelector('#geminiStatus');if(!el)return;if(!geminiApiKey){el.textContent='Not configured — add the Gemini API key';el.style.color='var(--red)';return}const ready=localStorage.getItem('coolflex_gemini_ready')==='1';el.textContent=ready?`Ready · ${geminiModel}`:`Key saved · test connection to finish setup`;el.style.color=ready?'var(--green)':'var(--amber)'}
function geminiSetupBanner(){
  if(geminiApiKey&&localStorage.getItem('coolflex_gemini_ready')==='1')return '';
  const title=geminiApiKey?'Gemini key saved but not verified.':'Gemini API key not added.';
  return `<div class="notice" style="margin:0 0 16px;border-color:#f0c36d;background:#fffaf0"><strong>${title}</strong> Letter generation and AI transcription need a verified free-tier Gemini key. <button class="text-link" data-action="goSettings">Open Settings →</button></div>`;
}

async function callGeminiDirect(contents,instruction,config={}){
  if(!geminiApiKey)throw new Error('Gemini API key is not set. Open Settings and enter your Gemini API key.');
  const requested=String(geminiModel||'').trim()||GEMINI_MODELS[0];
  const models=[requested,...GEMINI_MODELS.filter(name=>name!==requested)];
  let lastError='';
  for(const modelName of models){
    const generationConfig={temperature:0.2,maxOutputTokens:2400,...config};
    if(/^gemini-2\.5/.test(modelName))generationConfig.thinkingConfig={thinkingBudget:0};
    let response;
    try{
      response=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(geminiApiKey)}`,{
        method:'POST',
        headers:{'content-type':'application/json'},
        body:JSON.stringify({
          systemInstruction:{parts:[{text:instruction}]},
          contents,
          generationConfig
        })
      });
    }catch{
      throw new Error('Could not reach Gemini. Check your internet connection and try again.');
    }
    const payload=await response.json().catch(()=>({}));
    if(response.ok){
      const text=(payload.candidates?.[0]?.content?.parts||[]).map(part=>part.text||'').join('').trim();
      if(!text)throw new Error('Gemini returned an empty response. Please try again.');
      if(modelName!==geminiModel){
        geminiModel=modelName;
        try{localStorage.setItem('coolflex_gemini_model',modelName)}catch{}
      }
      return text;
    }
    lastError=payload.error?.message||`Gemini request failed (${response.status}).`;
    if(response.status===401||response.status===403)break;
    if(/api key not valid|api_key_invalid|API key expired/i.test(lastError))break;
    if(response.status===404||/model.*(not found|not supported|does not exist)/i.test(lastError))continue;
    break;
  }
  throw new Error(lastError||'Gemini request failed. Please try again.');
}
function isGeminiTextModel(id){
  if(!id||!/^gemini-/.test(id))return false;
  if(/^gemini-(1\.5|2\.0|2\.5)-/.test(id))return false;
  if(/^gemini-(4-|omni-)/.test(id))return false;
  if(/(embedding|tts|transcribe|image|audio|live|robotics|computer|deep-research|antigravity|lyria|nano-banana|veo|imagen|gemma)/i.test(id))return false;
  if(/preview/.test(id))return false;
  return true;
}
function geminiModelRank(id){
  const index=GEMINI_MODELS.indexOf(id);
  if(index>=0)return index;
  if(/flash-lite/.test(id))return 40;
  if(/flash/.test(id))return 50;
  if(/pro/.test(id))return 80;
  return 90;
}
function bestGeminiModel(ids){
  for(const id of GEMINI_MODELS)if(ids.includes(id))return id;
  return ids.find(id=>/flash/.test(id)&&!/lite/.test(id))||ids.find(id=>/flash/.test(id))||ids[0];
}
async function fetchGeminiModels(){
  if(!geminiApiKey)throw new Error('Add the Gemini API key first.');
  const response=await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&key=${encodeURIComponent(geminiApiKey)}`);
  const payload=await response.json().catch(()=>({}));
  if(!response.ok){
    const message=payload.error?.message||`Could not load Gemini models (${response.status}).`;
    if(/api key|permission|unauthenticated/i.test(message))throw new Error(`Gemini API key was rejected: ${message}`);
    throw new Error(message);
  }
  const ids=(payload.models||[])
    .filter(item=>(item.supportedGenerationMethods||[]).includes('generateContent'))
    .map(item=>String(item.name||'').replace(/^models\//,''))
    .filter(isGeminiTextModel);
  if(!ids.length)throw new Error('This key returned no usable Gemini text models.');
  ids.sort((a,b)=>geminiModelRank(a)-geminiModelRank(b)||a.localeCompare(b));
  availableGeminiModels=ids;
  return ids;
}
async function probeGeminiModel(id){
  const response=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(id)}:generateContent?key=${encodeURIComponent(geminiApiKey)}`,{
    method:'POST',
    headers:{'content-type':'application/json'},
    body:JSON.stringify({contents:[{role:'user',parts:[{text:'Reply with exactly: OK'}]}],generationConfig:{temperature:0,maxOutputTokens:256}})
  });
  const payload=await response.json().catch(()=>({}));
  if(!response.ok){
    const error=new Error(payload.error?.message||`Model test failed (${response.status}).`);
    error.status=response.status;
    throw error;
  }
  const text=(payload.candidates?.[0]?.content?.parts||[]).map(part=>part.text||'').join('').trim();
  if(!text)throw new Error('Model returned an empty reply.');
  return true;
}
async function selectWorkingGeminiModel(ids){
  const candidates=[];
  for(const id of GEMINI_MODELS)if(ids.includes(id))candidates.push(id);
  if(geminiModel&&ids.includes(geminiModel)&&!candidates.includes(geminiModel))candidates.unshift(geminiModel);
  for(const id of candidates.slice(0,4)){
    try{
      await probeGeminiModel(id);
      return id;
    }catch(error){
      if(error.status===401||error.status===403)throw error;
      if(error.status===429)return null;
    }
  }
  return null;
}
async function loadGeminiModels({silent=false,probe=false,force=false}={}){
  const select=document.querySelector('#geminiModelInput');
  const hint=document.querySelector('#geminiModelHint');
  if(!geminiApiKey){
    if(hint)hint.textContent='Add the Gemini API key first.';
    return [];
  }
  if(hint){hint.style.color='';hint.textContent=force?'Refreshing model list…':'Loading models…'}
  try{
    const ids=availableGeminiModels.length&&!force?availableGeminiModels:await fetchGeminiModels();
    let chosen=geminiModel;
    if(!ids.includes(chosen))chosen=bestGeminiModel(ids);
    if(probe){
      if(hint)hint.textContent='Testing free-tier models…';
      const working=await selectWorkingGeminiModel(ids);
      if(working)chosen=working;
    }
    geminiModel=chosen;
    try{localStorage.setItem('coolflex_gemini_model',geminiModel)}catch{}
    if(select){
      select.innerHTML=ids.map(id=>`<option value="${escapeHtml(id)}">${escapeHtml(id)}${GEMINI_MODELS.includes(id)?' · recommended free tier':''}</option>`).join('');
      if(!ids.includes(geminiModel))select.insertAdjacentHTML('afterbegin',`<option value="${escapeHtml(geminiModel)}">${escapeHtml(geminiModel)}</option>`);
      select.value=geminiModel;
      select.onchange=()=>{
        geminiModel=select.value;
        try{localStorage.setItem('coolflex_gemini_model',geminiModel)}catch{}
        localStorage.removeItem('coolflex_gemini_ready');
        checkHealth();
      };
    }
    if(hint){hint.style.color='var(--green)';hint.textContent=`${ids.length} models loaded. Free-tier model auto-selected.`}
    if(!silent)toast(`Model list loaded. Using ${geminiModel}.`);
    checkHealth();
    return ids;
  }catch(error){
    if(hint){hint.style.color='var(--red)';hint.textContent=error.message}
    if(!silent)toast(error.message);
    return [];
  }
}
function parseGeminiDraft(raw){
  const text=String(raw||'').trim().replace(/^```[a-z]*\s*/i,'').replace(/```\s*$/,'').trim();
  let data;
  try{
    data=JSON.parse(text);
  }catch{
    const start=text.indexOf('{'),end=text.lastIndexOf('}');
    if(start<0||end<=start)throw new Error('Gemini did not return a usable draft. Please retry.');
    try{data=JSON.parse(text.slice(start,end+1))}
    catch{throw new Error('Gemini did not return a usable draft. Please retry.')}
  }
  const subject=normalizeDateText(String(data.subject||'').trim());
  const cleanedReason=normalizeDateText(String(data.cleanedReason||'').trim());
  let paragraphs=Array.isArray(data.paragraphs)?data.paragraphs.map(value=>normalizeDateText(String(value||'').trim())).filter(Boolean):[];
  if(!subject||!paragraphs.length)throw new Error('Gemini returned an incomplete draft. Please retry.');
  if(paragraphs.length>5)paragraphs=paragraphs.slice(0,5);
  if(/[\u0900-\u097f\u0b00-\u0b7f]/u.test([subject,cleanedReason,...paragraphs].join(' ')))throw new Error('Gemini returned text that is not in English. Please retry.');
  return {subject,paragraphs,cleanedReason};
}
async function saveGeminiKey(event){
  if(event)event.preventDefault();
  const input=document.querySelector('#geminiKeyInput');
  const key=String(input?input.value:'').trim();
  if(!key||key.length<20){toast('Paste a valid Gemini API key (it starts with AIza or AQ.).');return}
  const button=document.querySelector('#saveGeminiKey'),buttonText=button?button.textContent:'';
  if(button){button.disabled=true;button.textContent='Checking key…'}
  const previousKey=geminiApiKey,previousModel=geminiModel;
  geminiApiKey=key;
  localStorage.removeItem('coolflex_gemini_ready');
  toast('Checking the key and loading models…');
  const ids=await loadGeminiModels({silent:true,probe:true,force:true});
  if(!ids.length){
    geminiApiKey=previousKey;
    geminiModel=previousModel;
    if(button){button.disabled=false;button.textContent=buttonText}
    const hint=document.querySelector('#geminiModelHint');
    if(hint){hint.style.color='';hint.textContent=previousKey?'Previous key kept. Test it or paste a different key.':'Add the API key first.'}
    checkHealth();
    toast('API key was not saved. Check the key and your internet connection.');
    return;
  }
  localStorage.setItem('coolflex_gemini_key',geminiApiKey);
  localStorage.setItem('coolflex_gemini_model',geminiModel);
  if(input)input.value='';
  if(button){button.disabled=false;button.textContent=buttonText}
  toast(`API key verified. Using ${geminiModel}.`);
  await testGeminiKey();
}
async function testGeminiKey(){
  const button=document.querySelector('#testGeminiKey');
  const select=document.querySelector('#geminiModelInput');
  const original=button?button.textContent:'';
  if(button){button.disabled=true;button.textContent='Testing…'}
  try{
    await callGeminiDirect([{role:'user',parts:[{text:'Reply with exactly: OK'}]}],'Reply with exactly: OK',{maxOutputTokens:256});
    localStorage.setItem('coolflex_gemini_ready','1');
    localStorage.setItem('coolflex_gemini_model',geminiModel);
    if(select)select.value=geminiModel;
    const hint=document.querySelector('#geminiModelHint');
    if(hint){hint.style.color='var(--green)';hint.textContent=`Verified and ready · ${geminiModel}`}
    checkHealth();
    toast(`Gemini ready · ${geminiModel}. Letters and transcription are ready.`);
  }catch(error){
    localStorage.removeItem('coolflex_gemini_ready');
    checkHealth();
    toast(`Gemini test failed: ${error.message}`);
  }finally{
    if(button){button.disabled=false;button.textContent=original}
  }
}
async function clearGeminiKey() {
  geminiApiKey = '';
  geminiModel = GEMINI_MODELS[0];
  availableGeminiModels = [];
  localStorage.removeItem('coolflex_gemini_key');
  localStorage.removeItem('coolflex_gemini_model');
  localStorage.removeItem('coolflex_gemini_ready');
  const hint=document.querySelector('#geminiModelHint');
  if(hint){hint.style.color='';hint.textContent='Add the API key first.'}
  const select=document.querySelector('#geminiModelInput');
  if(select)select.innerHTML=`<option value="${geminiModel}">${geminiModel}</option>`;
  toast('Gemini API key cleared.');
  checkHealth();
}

document.addEventListener('click',event=>{const action=event.target.closest('[data-action]')?.dataset.action;if(action==='new')setPage('issue');else if(action==='records')setPage('records');else if(action==='employees')setPage('employees');else if(action==='reports')setPage('reports');else if(action==='goSettings')setPage('settings');else if(action==='users'&&userProfile?.role==='admin')setPage('users');else if(action==='reportPdf')exportReportPdf();else if(action==='export')exportCsv();else if(action==='cancelIssue')setPage('dashboard');else if(action==='backToIssue')setPage('issue');else if(action==='saveDraft')saveDraft(false);else if(action==='finalizeLetter'){if(confirm('Mark this letter as finalized in this browser?'))saveDraft(true)}else if(action==='printLetter')printLetter();else if(action==='downloadWord')downloadWord();else if(action==='importCsv')importCsvClick();else if(action==='addParagraph')addReviewParagraph();else if(action==='clearData'){if(confirm('Clear employees and letters stored in this browser?')){state.records=[];state.employees=[];state.nextRef=8;save();toast('Local workspace cleared.');setPage('dashboard')}}const removeParagraph=event.target.closest('[data-remove-paragraph]');if(removeParagraph)removeReviewParagraph(Number(removeParagraph.dataset.removeParagraph));const analysisUse=event.target.closest('[data-analysis-use]');if(analysisUse)applyIncidentAnalysis(analysisUse.dataset.analysisUse);const analysisClose=event.target.closest('[data-analysis-close]');if(analysisClose){const panel=document.querySelector('#aiReview');if(panel){panel.hidden=true;panel.innerHTML=''}}const open=event.target.closest('[data-open-record]');if(open)openRecord(open.dataset.openRecord)});

render();
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});







