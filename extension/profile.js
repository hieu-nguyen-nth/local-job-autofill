// All functions operate locally. No network access or third-party dependencies.
export const EXPERIENCE_KEYS = ["company","title","location","start_date","end_date","current","description"];
export const EDUCATION_KEYS = ["school","degree","field","start_date","end_date","gpa","location"];
export const PERSONAL_KEYS = ["first_name","last_name","email","phone","address","city","state","postal_code","country","linkedin_url","website_url"];
export const normalize = value => String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const cleanText = (value, max = 10000) => {
  if (value == null) return "";
  if (typeof value !== "string" || value.length > max) throw new Error("Invalid profile text field.");
  return value.trim();
};
const cleanDate = value => {
  const s = cleanText(value, 10);
  if (s && !/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) throw new Error("Dates must use YYYY-MM. No day is assumed.");
  return s;
};
const cleanURL=(value,key)=>{
  const s=cleanText(value,1000);if(!s)return "";
  try{const u=new URL(s);if(!["http:","https:"].includes(u.protocol)||!u.hostname||u.username||u.password)throw Error();
    if(key==="linkedin_url"&&!(u.hostname==="linkedin.com"||u.hostname.endsWith(".linkedin.com")))throw Error();
    return s;
  }catch{throw new Error(key==="linkedin_url"?"Enter a full LinkedIn profile URL starting with https://.":"Enter a full website URL starting with https:// or http://.");}
};
function cleanObject(input, keys) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid profile object.");
  const out = {};
  for (const key of keys) {
    if (key === "current") {
      if (input[key] !== undefined && typeof input[key] !== "boolean") throw new Error("current must be true or false.");
      if (input[key] !== undefined) out[key] = input[key];
    } else if (key.endsWith("_date")) {
      out[key] = cleanDate(input[key]);
    } else if (key.endsWith("_url")) {
      out[key] = cleanURL(input[key],key);
    } else {
      out[key] = cleanText(input[key], key === "description" ? 10000 : 1000);
    }
  }
  return out;
}
export function validateProfile(raw) {
  if (!raw || typeof raw !== "object" || raw.version !== 1) throw new Error("Profile must use version 1.");
  const array = (value, keys, max) => {
    if (value == null) return [];
    if (!Array.isArray(value) || value.length > max) throw new Error("Invalid profile list.");
    return value.map(item => cleanObject(item, keys));
  };
  const experience = array(raw.experience, EXPERIENCE_KEYS, 30);
  const education = array(raw.education, EDUCATION_KEYS, 20);
  if (experience.some(x => !x.company || !x.title)) throw new Error("Every experience needs company and title.");
  if (education.some(x => !x.school)) throw new Error("Every education entry needs school.");
  const screening = raw.screening ?? [];
  if (!Array.isArray(screening) || screening.length > 100) throw new Error("Invalid screening answers.");
  const seen = new Set();
  const answers = screening.map(x => {
    if (!x || typeof x !== "object") throw new Error("Invalid screening answer.");
    const scope = cleanText(x.scope, 250).toLowerCase();
    const question = cleanText(x.question, 1000);
    const answer = cleanText(x.answer, 2000);
    if (!scope || (scope !== "*" && !isWorkdayHost(scope)) || !question || !answer) throw new Error("Screening answers require question, answer, and an exact Workday hostname or explicit * scope.");
    const signature = scope + "|" + normalize(question);
    if (seen.has(signature)) throw new Error("Duplicate screening question.");
    seen.add(signature);
    const entry={scope, question, answer};
    if(x.choice_only!==undefined&&typeof x.choice_only!=="boolean")throw new Error("choice_only must be true or false.");
    if(x.choice_only===true)entry.choice_only=true;
    if(x.answer_aliases!==undefined){
      if(!Array.isArray(x.answer_aliases)||x.answer_aliases.length>12)throw new Error("Too many alternative answer labels.");
      const used=new Set([normalize(answer)]),aliases=[];
      for(const v of x.answer_aliases){const a=cleanText(v,2000),n=normalize(a);if(!n||used.has(n))throw new Error("Alternative answer labels must be distinct and nonempty.");used.add(n);aliases.push(a);}
      if(aliases.length)entry.answer_aliases=aliases;
    }
    return entry;
  });
  return {version:1, personal:cleanObject(raw.personal ?? {}, PERSONAL_KEYS), experience, education, screening:answers};
}
export function isWorkdayHost(host) {
  return /^[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com$/i.test(host);
}
export function allowedApplication(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.port && !u.username && !u.password && isWorkdayHost(u.hostname) && /\/apply(?:\/|$)/i.test(u.pathname);
  } catch {return false;}
}
const toBase64 = a => btoa(String.fromCharCode(...a));
const fromBase64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const iterations = 600000;
async function derive(password, salt) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({name:"PBKDF2",hash:"SHA-256",salt,iterations},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
const aad = new TextEncoder().encode("Local Job Autofill profile v1");
export async function encryptProfile(profile,password) {
  if (typeof password !== "string" || password.length < 12) throw new Error("Use a passphrase of at least 12 characters.");
  const verified = validateProfile(profile);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await derive(password,salt);
  const data = await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad},key,new TextEncoder().encode(JSON.stringify(verified)));
  // Chunk conversion avoids argument limits for a larger profile.
  const bytes = new Uint8Array(data);
  let encoded = ""; for(let i=0;i<bytes.length;i+=24576) encoded += toBase64(bytes.subarray(i,i+24576));
  return {format:"local-job-autofill-encrypted-v1",kdf:"PBKDF2-SHA256",iterations,cipher:"AES-256-GCM",salt:toBase64(salt),iv:toBase64(iv),data:encoded};
}
export async function decryptProfile(envelope,password) {
  if (!envelope || envelope.format !== "local-job-autofill-encrypted-v1" || envelope.kdf !== "PBKDF2-SHA256" || envelope.iterations !== iterations || envelope.cipher !== "AES-256-GCM") throw new Error("Unsupported encrypted profile.");
  if (typeof envelope.data !== "string" || envelope.data.length > 2500000) throw new Error("Encrypted profile is too large.");
  const salt=fromBase64(envelope.salt),iv=fromBase64(envelope.iv);
  if(salt.length!==16||iv.length!==12) throw new Error("Invalid encrypted profile.");
  try {
    const key=await derive(password,salt);
    const decoded=await crypto.subtle.decrypt({name:"AES-GCM",iv,additionalData:aad},key,fromBase64(envelope.data));
    return validateProfile(JSON.parse(new TextDecoder().decode(decoded)));
  } catch {throw new Error("Unable to unlock. Check your passphrase and profile file.");}
}
export function verifiedScreening(profile, hostname, question) {
  const matches=profile.screening.filter(x=>normalize(x.question)===normalize(question));
  return matches.find(x=>x.scope===hostname) ?? matches.find(x=>x.scope==="*");
}
export function verifiedAnswer(profile, hostname, question) {return verifiedScreening(profile,hostname,question)?.answer;}
