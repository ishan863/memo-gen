import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(root, 'public');
try { const envText=await readFile(path.join(root,'.env'),'utf8'); for(const line of envText.split(/\r?\n/)){const match=line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);if(match&&!process.env[match[1]])process.env[match[1]]=match[2].replace(/^(['"])(.*)\1$/,'$2');} } catch {}
const port = Number(process.env.PORT || 4173);
const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
let runtimeApiKey = process.env.GEMINI_API_KEY || '';
const mimeTypes = { '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.json':'application/json; charset=utf-8', '.webmanifest':'application/manifest+json', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp' };

function send(res, status, body, type='application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer', 'Cache-Control':'no-store' });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

async function bodyBuffer(req, maxBytes) {
  const chunks=[]; let size=0;
  for await (const chunk of req) { size += chunk.length; if(size>maxBytes) throw Object.assign(new Error('Request is too large.'),{status:413}); chunks.push(chunk); }
  return Buffer.concat(chunks);
}

async function callGemini(contents, systemInstruction, options={}) {
  const key=runtimeApiKey;
  if(!key) throw Object.assign(new Error('Gemini is not configured. Set GEMINI_API_KEY in your server environment, then restart COOLFLEX.'),{status:503});
  const response=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method:'POST', headers:{'Content-Type':'application/json','x-goog-api-key':key},
    body:JSON.stringify({systemInstruction:{parts:[{text:systemInstruction}]},contents,generationConfig:{temperature:0.2,maxOutputTokens:1200,...options}})
  });
  const payload=await response.json().catch(()=>({}));
  if(!response.ok) throw Object.assign(new Error(payload.error?.message || 'Gemini could not complete the request.'),{status:response.status>=500?502:400});
  const result=(payload.candidates?.[0]?.content?.parts||[]).map(part=>part.text||'').join('').trim();
  if(!result) throw Object.assign(new Error('Gemini returned an empty response. Please try again or enter the incident details manually.'),{status:502});
  return result;
}

const letterSystem=`You help a user draft a one-page employee letter using the supplied BRYN Construction reference examples. The examples use a centered company letterhead, Ref. No., centered underlined document title, recipient name and location, Subject, salutation, concise body paragraphs, then the company's existing signoff and signature at the bottom. Every final letter must be written in English, regardless of the input language. If the incident is described in Hindi or Odia, translate its meaning faithfully into concise English. Return ONLY valid JSON with keys subject (string) and paragraphs (array of 1 to 4 strings). Do not return markdown. Preserve all supplied facts and dates. Never invent missing facts, findings, rules, policies, witnesses, or clauses. Phrase incident descriptions as reported/observed allegations unless the user explicitly supplies an established finding. Do not alter the official signoff or add new sections; those are rendered from the template. For a suspension, only mention a duration or effective date when supplied. Keep the prose concise enough for one A4 page.`;

const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(req.method==='GET'&&url.pathname==='/api/health') return send(res,200,{ok:true,geminiConfigured:Boolean(runtimeApiKey),model});
  if(req.method==='POST'&&url.pathname==='/api/settings/gemini') {
    const address=req.socket.remoteAddress||'';
    if(process.env.NODE_ENV==='production'||!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(address)) return send(res,403,{error:'Set the API key in the server environment before deploying.'});
    try { const data=JSON.parse((await bodyBuffer(req,5000)).toString('utf8')); if(typeof data.apiKey!=='string'||data.apiKey.trim().length<10) return send(res,400,{error:'Enter a valid Gemini API key.'}); runtimeApiKey=data.apiKey.trim(); return send(res,200,{ok:true,geminiConfigured:true}); }
    catch(error) { return send(res,error.status||400,{error:error.message||'Could not save Gemini settings.'}); }
  }
  if(req.method==='POST'&&url.pathname==='/api/generate') {
    try {
      const data=JSON.parse((await bodyBuffer(req,128_000)).toString('utf8'));
      const allowedTypes=['Suspension Letter','Memo','Warning Letter'];
      if(!allowedTypes.includes(data.documentType)) return send(res,400,{error:'This document type does not have a verified reference template yet.'});
      if(!data.employee?.name||!data.incident?.trim()) return send(res,400,{error:'Enter the employee name and incident details first.'});
      const request={documentType:data.documentType,employee:data.employee,reason:data.reason||'',incidentDate:data.incidentDate||'',effectiveDate:data.effectiveDate||'',duration:data.duration||'',section:data.employee.section||'',incident:data.incident.trim(),inputLanguage:data.language||'English',outputLanguage:'English'};
      const prompt=`Prepare only the subject and body paragraphs for this draft. Use the reference structure and no other fields.\n${JSON.stringify(request)}`;
      const raw=await callGemini([{role:'user',parts:[{text:prompt}]}],letterSystem,{responseMimeType:'application/json'});
      let draft; try { draft=JSON.parse(raw); } catch { return send(res,502,{error:'Gemini returned an invalid draft. Please generate again.'}); }
      if(typeof draft.subject!=='string'||!Array.isArray(draft.paragraphs)||draft.paragraphs.length<1||draft.paragraphs.length>4||draft.paragraphs.some(p=>typeof p!=='string')) return send(res,502,{error:'Gemini returned a draft in an unexpected format. Please generate again.'});
      return send(res,200,{draft,model});
    } catch(error) { return send(res,error.status||502,{error:error.message||'Draft generation failed.'}); }
  }
  if(req.method==='POST'&&url.pathname==='/api/transcribe') {
    try {
      const mime=(req.headers['content-type']||'').split(';')[0].toLowerCase();
      const supported=['audio/webm','audio/mp4','audio/m4a','audio/x-m4a','audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/ogg','audio/flac','audio/aac'];
      if(!supported.includes(mime)) return send(res,415,{error:'This audio format is not supported. Try recording in your browser or select a WAV, MP4, MP3, OGG or WebM audio file.'});
      const audio=await bodyBuffer(req,18*1024*1024);
      if(audio.length<1000) return send(res,400,{error:'The recording is too short. Record a little longer and try again.'});
      const language=String(req.headers['x-speech-language']||'auto').slice(0,20);
      const instructions=`Transcribe the spoken audio exactly. The speaker may use ${language==='auto'?'English, Hindi or Odia':language}. Preserve the spoken language and script, including Odia script when spoken in Odia. Return only the transcript, with no translation, commentary, or added words. The final letter will be translated into English in a separate step.`;
      const transcript=await callGemini([{role:'user',parts:[{inlineData:{mimeType:mime,data:audio.toString('base64')}},{text:instructions}]}], 'You are a faithful speech transcription service. Never summarize or translate the recording.',{maxOutputTokens:1600});
      return send(res,200,{transcript,model});
    } catch(error) { return send(res,error.status||502,{error:error.message||'Transcription failed.'}); }
  }
  if(req.method==='GET') {
    let requested=decodeURIComponent(url.pathname);
    if(requested==='/') requested='/index.html';
    const full=path.resolve(publicDir,'.'+requested);
    if(!full.startsWith(publicDir+path.sep)) return send(res,403,{error:'Forbidden'});
    try { await stat(full); return send(res,200,await readFile(full),mimeTypes[path.extname(full)]||'application/octet-stream'); }
    catch { return send(res,404,{error:'Not found'}); }
  }
  return send(res,405,{error:'Method not allowed'});
});
server.listen(port,()=>console.log(`COOLFLEX listening on http://localhost:${port}`));
