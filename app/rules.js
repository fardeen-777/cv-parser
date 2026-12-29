/* Rule-based CV field reader (free, offline, no AI). JavaScript port of the tested Python rules.
   It never guesses: uncertain values are returned as suggestions with a reason, and the field stays empty. */
(function (root) {
  'use strict';
  const PLACES = (typeof module !== 'undefined' && module.exports) ? require('./places.js') : root.CVPlaces;

  const YEAR = '(?:19[4-9]\\d|20[0-4]\\d)';
  const MON = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
  const DTOK = `(?:(?:\\d{1,2}(?:st|nd|rd|th)?[\\s\\-/]*)?${MON}[\\s,\\-/'’]*(?:\\d{1,2}(?:st|nd|rd|th)?,?\\s*)?${YEAR}|\\d{1,2}[/.\\-]\\d{1,2}[/.\\-]${YEAR}|\\d{1,2}[/.\\-]${YEAR}|${YEAR}[/.\\-](?:0?[1-9]|1[0-2])(?![\\d/.\\-])|${YEAR})`;
  const PRESENT = '(?:present|current(?:ly)?|continuing|continue|till\\s*(?:date|now|today)|to\\s*date|todate|up\\s*to\\s*date|now|ongoing|running|cont\\.?)';
  const RANGE_SRC = `(?<![\\w/])(?:from\\s+)?(?<start>${DTOK})\\s*(?:-|–|—|‑|to|till|until|~|→|upto|up\\s*to)\\s*(?<end>${DTOK}|${PRESENT})(?![\\w/])`;
  const RANGE_RE = new RegExp(RANGE_SRC, 'i');
  const RANGE_G = () => new RegExp(RANGE_SRC, 'gi');
  const SINCE_RE = new RegExp(`\\bsince\\s+(?<start>${DTOK})`, 'i');
  const YEAR_SRC = `(?<![\\d.])(${YEAR})(?![\\d.])`;
  const YEAR_RE = new RegExp(YEAR_SRC);
  const YEAR_G = () => new RegExp(YEAR_SRC, 'g');

  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const MONTH_NAMES = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const EMAIL_G = () => /[A-Za-z0-9][A-Za-z0-9._%+\-]*@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}/g;
  const EMAIL_RE = /[A-Za-z0-9][A-Za-z0-9._%+\-]*@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}/;
  const BD_SRC = '(?<![\\d])(?:\\(?\\s?(?:\\+|00)?\\s?88\\s?0?\\s?\\)?\\s?[-‑]?\\s?0?\\s?1[3-9](?:[\\s\\-‑.]?\\d){8}|0\\s?1[3-9](?:[\\s\\-‑.]?\\d){8})(?![\\d])';
  const BD_MOBILE_RE = new RegExp(BD_SRC);
  const BD_G = () => new RegExp(BD_SRC, 'g');
  const PHONE_LABEL_RE = /(?:phone|mobile|cell|tel(?:ephone)?|contact(?:\s*(?:no|number))?|mob|ph)\.?\s*(?:no\.?|number|#)?\s*[:;\-]?\s*(\+?\(?\d[\d\s\-().]{6,18}\d)/i;
  const ID_LINE_RE = /\b(nid|national\s+id|passport|birth\s+reg|registration|reg\.?\s*no|roll|account|a\/c|bin|tin)\b/i;
  const BULLET_RE = /^\s*(?:[•●▪■►▶➢➤✓✔◆◇○◦\-\*·o«»¢+]|\d{1,2}[.)]|e(?=\s+[A-Z]))\s+/;

  const set = (s) => new Set(s.split('|'));
  const EXP_HEADINGS = set('work experience|experience|experiences|professional experience|professional experiences|employment history|employment record|employment|work history|career history|job experience|job experiences|job history|working experience|working experiences|relevant experience|relevant work experience|professional background|employment details|work experiences|organizational experience|organisational experience|experience details|professional work experience|career experience|job details|employment experience|professional career|work and experience|experience summary');
  const EDU_HEADINGS = set('education|educational qualification|educational qualifications|academic qualification|academic qualifications|academic background|academic record|academic records|academic profile|educational background|academic information|educational information|qualifications|qualification|academic details|education details|education background|academic|academics|academic achievement|academic achievements|educational details|education qualification|education qualifications|academic career|educational career|academic qualification summary|summary of educational qualification|summary of educational qualifications|summary of education|educational qualification summary|summary of academic qualification|educational achievements|education and qualifications|academic history');
  const SKILL_HEADINGS = set('skills|technical skills|computer skills|computer skill|key skills|core competencies|it skills|skill|computer literacy|computer knowledge|computer proficiency|software skills|professional skills|soft skills|skills and expertise|areas of expertise|expertise|competencies|skill set|skillset|skills summary|special skills|other skills|technical expertise|software knowledge|computer and technical skills|technical and computer skills');
  const TRAINING_HEADINGS = set('training|trainings|training summary|professional training|professional trainings|trainings attended|training attended|training and workshops|training and workshop|trainings and workshops|training and seminars|training and seminar|trainings and seminars|training details|training information|training and certification|training and certifications|trainings and certifications|training courses|training received|trainings received|relevant training|relevant trainings|professional training and certification|workshops and trainings|training programs|training programmes|training program|training experience|short courses|courses and training|courses and trainings|professional development|workshops|workshop');
  const TRAIN_ORG_RE = /\b(?:department|directorate|cent(?:re|er)|academy|institute|foundation|ministry|bureau|council|society|trust|organi[sz]ation|ngo|ltd|limited|university|college|school|polytechnic|brac|bard|bpatc|unicef|undp|usaid|giz|jica|world\s+bank|ilo|who|ttc|pksf|bteb|dyd|daily\s+star|ministry|division|association|network|project)\b/i;
  const OTHER_HEADINGS = set('certifications|certification|certificates|professional certification|professional certification summary|languages|language|language proficiency|language skills|references|reference|referees|referee|personal details|personal information|personal data|personal profile|personal info|declaration|career objective|objective|objectives|career summary|summary|profile|professional summary|about me|interests|hobbies|hobby|extra curricular activities|extracurricular activities|co curricular activities|achievements|awards|honors and awards|projects|publications|contact|contact information|contact details|specialization|special qualification|career and application information|career object|volunteer experience|volunteering|memberships|membership|activities|strengths|research|thesis|seminar|workshops|application information|other information|additional information|signature');
  const TITLE_KW = set('ambassador|marketer|producer|journalist|correspondent|staff|practitioner|photographer|videographer|copywriter|merchandiser|collector|cook|electrician|mechanic|teller|banker|underwriter|recruiter|moderator|presenter|anchor|host|translator|interpreter|librarian|midwife|paramedic|therapist|dietitian|nutritionist|veterinarian|agronomist|extensionist|organiser|organizer|caretaker|helper|peon|messenger|sweeper|salesman|saleswoman|salesperson|sr|jr|asst|exec|mgr|officer|manager|executive|assistant|associate|engineer|coordinator|co-ordinator|intern|internee|internship|director|analyst|teacher|lecturer|professor|accountant|supervisor|developer|consultant|specialist|head|lead|trainee|organizer|organiser|facilitator|worker|representative|clerk|secretary|administrator|designer|programmer|technician|operator|agent|advisor|adviser|researcher|volunteer|nurse|doctor|president|chairman|ceo|cfo|coo|cto|founder|instructor|trainer|auditor|investigator|enumerator|surveyor|cashier|controller|inspector|editor|writer|reporter|apprentice|deputy|principal|chief|in-charge|incharge|mobilizer|mobiliser|promoter|counselor|counsellor|physician|pharmacist|fellow|tutor|attendant|driver|guard|receptionist|storekeeper|planner|strategist|architect|scientist|economist|statistician|monitor|evaluator|paralegal|lawyer|advocate|partner|owner');
  const ORG_KW = set('ltd|limited|inc|llc|plc|corporation|corp|company|co|bank|ngo|foundation|trust|society|association|organization|organisation|group|industries|industry|international|university|college|school|institute|hospital|clinic|ministry|directorate|agency|authority|council|commission|unicef|undp|brac|unhcr|wfp|who|usaid|padakhep|asa|grameen|pvt|enterprise|enterprises|solutions|technologies|technology|systems|consultancy|consultants|consulting|services|centre|center|kendra|sangstha|sangsthan|samity|samiti|unnayan|sangha|network|alliance|holdings|garments|textile|textiles|mills|pharmaceuticals|pharma|telecom|media|newspaper|academy|madrasa|madrasah|government|govt|mission|embassy|federation|cooperative|bureau|board|sheba|seba|kallyan|shongstha|sangathan|lab|labs|studio|agro|foods|power|energy|motors|electronics|software|it|unilever|nestle|save|vision|oxfam|care|plan|practical|action|caritas|icddr,b|icddrb|pksf|bracu');
  const LOCATION_WORDS = set("hill|tracts|remote|online|thailand|singapore|malaysia|zambia|malawi|uae|dubai|qatar|saudi|arabia|kuwait|oman|bhutan|sri|lanka|myanmar|china|japan|korea|germany|canada|australia|states|united|kingdom|dhaka|chittagong|chattogram|khulna|rajshahi|sylhet|barisal|barishal|rangpur|mymensingh|comilla|cumilla|gazipur|narayanganj|bangladesh|bogra|bogura|jessore|jashore|cox's|bazar|noakhali|tangail|faridpur|dinajpur|pabna|kushtia|india|nepal|pakistan|uk|usa|location|company|head|office|branch|mirpur|uttara|dhanmondi|gulshan|banani|mohammadpur|savar|feni|brahmanbaria|kishoreganj|netrokona|jamalpur|sherpur|manikganj|munshiganj|narsingdi|madaripur|gopalganj|shariatpur|rajbari|chandpur|lakshmipur|bhola|patuakhali|pirojpur|jhalokathi|barguna|satkhira|bagerhat|narail|magura|jhenaidah|chuadanga|meherpur|sirajganj|natore|naogaon|chapainawabganj|joypurhat|gaibandha|kurigram|lalmonirhat|nilphamari|thakurgaon|panchagarh|habiganj|moulvibazar|sunamganj|rangamati|bandarban|khagrachari|district|upazila|city");
  const INST_KW = /\b(university|universities|college|school|institute|institution|madrasa|madrasah|madrassa|academy|polytechnic|cadet|vidyalaya|bidyalay|bidyalaya|biddaloy|high\s+school|collage|faculty|iba|buet|ruet|kuet|cuet|sust|bup|nsu|iub|aiub|ewu|uiu|diu|bracu|du|ru|cu|ju|ku)\b/i;
  const BOARD_RE = /\bboard\b/i;
  const DEGREE_CI_SRC = "(\\bbachelor'?s?\\b|\\bmaster'?s?\\b|\\bdoctor(?:ate)?\\s+of\\b|\\bph\\.?\\s?d\\b|\\bdiploma\\b|\\bhonou?rs\\b|\\bhon'?s\\b|\\bgraduation\\b|\\bpost[\\s\\-]?graduat\\w*|\\bsecondary\\s+school\\s+certificate\\b|\\bhigher\\s+secondary(?!\\s+(?:school|college))\\b|\\bmatriculation\\b|\\bintermediate\\b|\\b[oa][\\s\\-]?levels?\\b|\\bdakhil\\b|\\balim\\b|\\bfazil\\b|\\bkamil\\b|\\bb\\.?\\s?sc\\b|\\bm\\.?\\s?sc\\b|\\bb\\.?\\s?com\\b|\\bm\\.?\\s?com\\b|\\bb\\.?\\s?ed\\b|\\bm\\.?\\s?ed\\b|\\bm\\.?\\s?phil\\b|\\bb\\.?\\s?pharm\\b|\\bm\\.?\\s?pharm\\b|\\bb\\.?\\s?tech\\b|\\bm\\.?\\s?tech\\b|\\bb\\.?b\\.?a\\b|\\bm\\.?b\\.?a\\b|\\bemba\\b|\\bb\\.?s\\.?s\\b|\\bm\\.?s\\.?s\\b|\\bb\\.?b\\.?s\\b|\\bm\\.?b\\.?s\\b|\\bll\\.?b\\b|\\bll\\.?m\\b|\\bmbbs\\b|\\bbds\\b|\\bmph\\b|\\bpgd\\b|\\bs\\.?\\s?s\\.?\\s?c\\b|\\bh\\.?\\s?s\\.?\\s?c\\b|\\bj\\.?s\\.?c\\b|\\bj\\.?d\\.?c\\b|\\bbfa\\b|\\bmfa\\b|\\bb\\.?\\s?sc\\.?\\s?engg?\\b)";
  const DEGREE_CI = new RegExp(DEGREE_CI_SRC, 'i');
  const DEGREE_CI_G = () => new RegExp(DEGREE_CI_SRC, 'gi');
  const DEGREE_CS = /\b(?:B\.?A|M\.?A|B\.?S|M\.?S|BS|MS)\b(?!\s+(?:Word|Excel|Office|PowerPoint|Access|Project))/;

  const RESULT_RES = [
    ['gpa', /\b(c?gpa)\s*[:\-=]?\s*(\d(?:\.\d{1,2})?)(?:\s*(?:out\s*of|\/|on\s*a?\s*scale\s*of)\s*(\d(?:\.\d{1,2})?))?/i],
    ['ratio', /(?<![\d.])(\d\.\d{1,2})\s*\(?\s*(?:out\s*of|\/)[\s|]*([45](?:[.\s]0{1,2})?)(?!\d|\.\d)/i],
    ['div', /\b(first|second|third|1st|2nd|3rd)\s+(division|class)\b/i],
    ['res', /\bresult\s*[:\-]?\s*([1-5]\.\d{1,2})(?![\d.])/i],
    ['grade', /\b(?:grade|result)\s*[:\-]?\s*([A-D][+\-]?)(?![\w+])/],
    ['pct', /(?<![\d.])(\d{2}(?:\.\d{1,2})?)\s*%/],
    ['word', /\b(appeared|running|pursuing|ongoing|awaiting|result\s+awaited|continuing)\b/i],
  ];

  const EDU_HEADER_TOKENS = set('exam|title|degree|name|of|institute|institution|board|university|result|results|grade|gpa|cgpa|passing|year|pas.year|pas|duration|group|major|subject|concentration|concentration/major|achievement|division|class|session|level|education|/|&|and|the|out|passing year|year of passing|examination|certificate|discipline|school/college|department|dept|obtained|board/university|university/board|sl|sl.|no|no.|s/n|-');
  const GROUP_WORDS = set('science|arts|commerce|humanities|business studies|business|general|vocational');

  const DUTY_LABEL_RE = /^\s*(duties|responsibilit|job\s+description|key\s+responsibilit|major\s+responsibilit|achievements?|area\s+of\s+expertise|company\s+business|company\s+location|department|dept\b|reason\s+for\s+leaving|salary|supervisor|reporting\s+to|key\s+tasks|role\s+and\s+responsibilit)/i;
  const ORG_LABEL_RE = /^\s*(?:\d{1,2}[.)]\s*)?(?:name\s+of\s+(?:the\s+)?(?:organi[sz]ation|company|employer|institution)|organi[sz]ation(?:\s+name)?|company(?:\s+name)?|employer|institution|office|workplace)\s*[:;\-–]\s*(.+)$/i;
  const POS_LABEL_RE = /^\s*(?:\d{1,2}[.)]\s*)?(?:designation|position|post|job\s+title|title|role|rank)\s*[:;\-–]\s*(.+)$/i;
  // "1. Name", "(2) Father's Name", "3; Mother's Name" (OCR often reads the dot as ; or :)
  const NUM_PREFIX = '(?:\\(?\\d{1,2}\\s*[.;:)]?\\s+)?';
  const LABEL_LIKE_RE = /^\s*[A-Za-z][A-Za-z'’ /().&\-]{1,35}\s*[:;：]\s*/;

  // ---------------------------------------------------------------- helpers
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const words = (s) => (s.toLowerCase().match(/[a-z][a-z'\-,]*/g) || []);
  const uniq = (a) => [...new Set(a)];
  function stripChars(s, chars) {
    let a = 0, b = s.length;
    while (a < b && chars.includes(s[a])) a++;
    while (b > a && chars.includes(s[b - 1])) b--;
    return s.slice(a, b);
  }
  function titleCaseIfCaps(s) {
    if (s && s.toUpperCase() === s && /[A-Za-z]/.test(s)) {
      return s.split(/\s+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
    }
    return s;
  }
  function headingKey(line) {
    let s = line.trim().toLowerCase();
    // letter-spaced headings from OCR: "P ROJ E C T S" -> "projects"
    const tk = s.split(/\s+/);
    if (tk.length >= 4 && tk.every((t) => t.length <= 3) && tk.filter((t) => t.length === 1).length >= 3) s = tk.join('');
    s = s.replace(/^[^a-z]+/, '').replace(/\(s\)/g, 's').replace(/&/g, 'and');
    s = s.replace(/[^a-z ]+$/, '').replace(/[^a-z ]/g, ' ');
    return s.replace(/\s+/g, ' ').trim();
  }
  function classifyHeading(line) {
    const raw = (line || '').trim();
    if (!raw || raw.length > 70) return [null, null];
    const m = raw.match(/^\s*([^:]{3,50}?)\s*[:：]\s*(.*)$/);
    const cands = [[raw, '']];
    if (m) cands.unshift([m[1], m[2]]);
    if (/^\s*[•●▪■►▶➢➤✓✔◆◇○◦\*·]/.test(raw)) return [null, null]; // a bullet point is never a heading
    for (const [text, rest] of cands) {
      if (/[A-Za-z].*\d/.test(text)) continue; // "Signature 360" is a name, not the Signature heading
      const key = headingKey(text);
      if (!key || key.split(' ').length > 6) continue;
      if (EXP_HEADINGS.has(key)) return ['experience', rest];
      if (EDU_HEADINGS.has(key)) return ['education', rest];
      if (SKILL_HEADINGS.has(key)) return ['skills', rest];
      if (TRAINING_HEADINGS.has(key)) return ['training', rest];
      if (OTHER_HEADINGS.has(key)) return ['other', rest];
    }
    // Headings written in the CV's own words: "Campaign, Communications & Sales Experience", "Employing Record and Relevant"
    {
      const key = headingKey(m ? m[1] : raw), w = key.split(' ');
      if (key && w.length <= 6 && !(m && m[2].trim()) && !/\d/.test(raw) &&
          (/^(?:experience|experiences|employment|employing)$/.test(w[w.length - 1]) || /^(?:employment|employing)$/.test(w[0]) || /^(?:work|job|career|employment) (?:history|record|records|details)$/.test(w.slice(-2).join(' '))) &&
          !/\b(?:total|years?|volunteer\w*|project|projects|research|leadership|extra|curricular|countries|area|summary\s+of\s+skills|international|of\s+work|education|educational|academic)\b/.test(key) &&
          (raw === raw.toUpperCase() || w.length <= 4)) return ['experience', ''];
      if (key && w.length <= 5 && !(m && m[2].trim()) && !/\d/.test(raw) && !/[.,]$/.test(raw.trim())) {
        if (/^(?:education|educational|academic)\b/.test(key) && !/scholarship|award|achievement|honou?r|prize/.test(key.replace(/^education and \w+$/, 'education')) && (/^education and \w+$/.test(key) || /\b(?:qualifications?|background|records?|details|history|profile|information|credentials|experiences?)$/.test(key))) return ['education', ''];
        if (/^(?:projects|initiatives|recognition|recognitions|awards|achievements|publications|certifications|activities|interests|references|referees|languages|hobbies|memberships|volunteering|leadership|management)$/.test(w[w.length - 1]) &&
            (raw === raw.toUpperCase() || /^(?:selected|other|additional|key|major|notable|extra|co|honors|honours|leadership)$/.test(w[0]))) return ['other', ''];
      }
    }
    return [null, null];
  }
  // "Area of Expertise:" followed by the value "Education" is a value, not the Education heading.
  const VALUE_LABEL_RE = /^\s*(?:area\s+of\s+expertise|expertise|responsibilit\w*|duties|department|dept|subject|major|concentration|specialization|specialisation|field\s+of\s+study|interest\w*|designation|position|company\s+business|business|function|job\s+area|category)\s*[:;\-]\s*$/i;
  function splitSections(lines) {
    const sections = { header: [], experience: [], education: [], skills: [], training: [], other: [] };
    const found = new Set();
    let cur = 'header', prev = '';
    for (const line of lines) {
      let [sec, rest] = classifyHeading(line);
      if (sec && !rest && VALUE_LABEL_RE.test(prev)) sec = null;
      if (line.trim()) prev = line;
      if (sec) { cur = sec; found.add(sec); if (rest) sections[cur].push(rest); continue; }
      sections[cur].push(line);
    }
    return [sections, found];
  }

  // ---------------------------------------------------------------- whose contact details
  // Contact details that belong to someone else (referee, former supervisor, family) on the same line.
  const OTHER_PERSON_RE = /\b(?:supervisor|reporting\s+to|line\s+manager|referee|reference\s*(?:person|\d)|father'?s?|mother'?s?|spouse'?s?|husband'?s?|wife'?s?|guardian'?s?)\b/i;
  const REF_HEADINGS = set('references|reference|referees|referee|reference details|references details|referee details|professional references|professional reference|reference persons|reference person|referees details|references and referees|non related references|non related reference|personal references');
  // "REFERENCES" inside a line (two-column layouts put the heading next to other text)
  const REF_INLINE_RE = /(?:^|\s{2,}|\|\s*)(?:REFERENCES?|REFEREES?|References?|Referees?)\s*:?\s*$|(?:^|\s{2,}|\|\s*)(?:REFERENCES?|REFEREES?)(?:\s{2,}|\s*\||\s*$)/;
  const BANGLA_RE = /[\u0980-\u09FF]/;
  const isRefKey = (key) => REF_HEADINGS.has(key) || (/^(?:references?|referees?)\b/.test(key) && key.split(' ').length <= 4);
  // "Designation: Manager", or a line naming both a job title and an organisation ("Senior Manager, BRAC")
  const looksLikePersonRole = (l) => /\bdesignation\b/i.test(l) || (kwHits(l, TITLE_KW).length > 0 && kwHits(l, ORG_KW).length > 0 && norm(l).split(' ').length <= 12);
  const hasContact = (l) => EMAIL_RE.test(l) || BD_MOBILE_RE.test(l);
  function ownContactLines(lines) {
    const keep = [], refs = [];
    let inRef = false, sawSection = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const s = line.trim();
      if (s) {
        const [sec] = classifyHeading(s);
        const key = s.length <= 70 ? headingKey(s.split(/[:：]/)[0]) : '';
        if (isRefKey(key)) { inRef = true; refs.push(line); continue; }
        if (sec) { inRef = false; if (sec !== 'other') sawSection = true; }
        else if (REF_INLINE_RE.test(s)) { keep.push(line); inRef = true; continue; }
      }
      // A referee written out without a References heading, after the main sections:
      // a contact line with "Designation" or "Title, Organisation" just above it.
      if (!inRef && sawSection && hasContact(line)) {
        const above = [];
        for (let k = i; k >= 0 && above.length < 4; k--) if (lines[k].trim()) above.push(lines[k]);
        if (above.some(looksLikePersonRole)) { refs.push(line); continue; }
      }
      if (inRef) refs.push(line);
      else if (OTHER_PERSON_RE.test(line)) {
        // Keep the parts of the line that do not name another person (two-column rows).
        const parts = line.split(/\s{2,}|\t|\s\|\s/);
        refs.push(parts.filter((x) => OTHER_PERSON_RE.test(x)).join(' '));
        const mine = parts.filter((x) => !OTHER_PERSON_RE.test(x));
        if (mine.length && parts.length > 1) keep.push(mine.join('  '));
      } else keep.push(line);
    }
    return [keep, refs];
  }

  // ---------------------------------------------------------------- Bangla CVs and application letters
  // Rural CVs often arrive as Bangla application letters: "নাম : ...", "পিতার নাম : ...", a Bangla
  // education table, Bangla digits. These are rewritten to the English labels the rules already know.
  // This is a translation of fixed labels and degree names only, never of the person's details.
  const BN = '\\u0980-\\u09FF';
  const bnDigits = (s) => s.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
  const BN_LABELS = [
    ['পিতার\\s*নাম|পিতা|বাবার\\s*নাম', "Father's Name"],
    ['মাতার\\s*নাম|মাতা|মায়ের\\s*নাম', "Mother's Name"],
    // OCR often garbles the second word ("স্থায়ী fw"), so the first word is enough
    ['স্থায়ী(?:\\s*ঠিকানা|\\s+[^\\s:ঃ]{1,8})?', 'Permanent Address'],
    ['বর্তমান(?:\\s*ঠিকানা|\\s+[^\\s:ঃ]{1,8})?|যোগাযোগের\\s*ঠিকানা|পত্র\\s*যোগাযোগের\\s*ঠিকানা', 'Present Address'],
    ['ঠিকানা', 'Address'],
    ['জন্[মযম]\\S*\\s*[তভ]ারিখ|জন্মতারিখ|জন্ম\\s*তাং|জন্ম\\s*তা\\S*', 'Date of Birth'],
    ['মোবাইল(?:\\s*(?:নাম্বার|নম্বর|নং))?|মোবা\\S*|ফোন(?:\\s*(?:নাম্বার|নম্বর|নং))?', 'Mobile'],
    ['ই-?\\s*মেইল', 'Email'],
    ['জাতীয়\\s*পরিচয়\\s*(?:পত্র)?\\s*(?:নং|নম্বর|নাম্বার)?|এন\\s*আই\\s*ডি', 'NID No'],
    ['ধর্ম', 'Religion'],
    ['জাতীয়তা', 'Nationality'],
    ['বৈবাহিক\\s*অবস্থা', 'Marital Status'],
    ['রক্তের\\s*গ্রুপ', 'Blood Group'],
    ['লিঙ্গ', 'Gender'],
    ['প্রার্থীর\\s*নাম|নাম|[নল]া[মছস]', 'Name'], // লাম, নাছ: common misreads of নাম
  ];
  const BN_HEADINGS = [
    ['শিক্ষাগত\\s*যোগ্যতা\\S*|শিক্ষাগত\\s*\\S+|শিক্ষা\\s*যোগ্যতা', 'Educational Qualification'],
    ['(?:কর্ম|চাকরির|কাজের)?\\s*অভিজ্ঞতা\\S*', 'Experience'],
  ];
  const BN_ALL = BN_LABELS.concat(BN_HEADINGS);
  const BN_LABEL_RE = new RegExp('^\\s*(?:[(\\[]?\\s*[0-9A-Za-z' + BN + ']{1,3}\\s*[)\\].।]\\s*)?(?<label>' + BN_ALL.map(([rx]) => `(?:${rx})`).join('|') + ')' +
    '(?![' + BN + '])\\s*(?:[:;ঃ£¢$|।]+|(?<=\\s)[82৪৮3sS](?=\\s))?\\s*(?<value>.*)$');
  const BN_REF_RE = new RegExp('(?:(?:দুইজন|দুজন|তিনজন|দুই|তিন)\\s+)?(?:রেফারেন্স|রেফারেন্সকারী|পরিচয়দানকারী|পরিচয়\\s*প্রদানকারী|সুপারিশকারী)' +
    '[' + BN + ']*(?:\\s+ব্যক্তি[' + BN + ']*)?(?:\\s+নাম[' + BN + ']*)?\\s*[:;ঃ£¢$8]?\\s*');
  const BN_DEGREES = [
    ['এইচ এস সি', 'HSC'], ['এস এস সি', 'SSC'], ['জে এস সি', 'JSC'], ['বি এস এস', 'BSS'], ['এম এস এস', 'MSS'],
    ['বি এস সি', 'BSc'], ['এম এস সি', 'MSc'], ['বি বি এ', 'BBA'], ['এম বি এ', 'MBA'], ['বি কম', 'BCom'],
    ['এম কম', 'MCom'], ['বি এড', 'BEd'], ['এম এড', 'MEd'], ['এল এল বি', 'LLB'], ['বি এ', 'BA'], ['এম এ', 'MA'],
  ];
  const reEsc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const BN_DEGREE_RES = BN_DEGREES.map(([bn, en]) => [new RegExp(`(?<![${BN}])` + bn.split(' ').map(reEsc).join('\\.?\\s?') + `\\.?(?![${BN}])`, 'g'), en]);
  const BN_WORDS = [
    ['জাতীয় বিশ্ববিদ্যালয়', 'National University'], ['উন্মুক্ত বিশ্ববিদ্যালয়', 'Open University'],
    ['কারিগরি শিক্ষা বোর্ড', 'Technical Education Board'], ['মাদ্রাসা শিক্ষা বোর্ড', 'Madrasah Board'],
    ['দাখিল', 'Dakhil'], ['আলিম', 'Alim'], ['ফাজিল', 'Fazil'], ['কামিল', 'Kamil'], ['অনার্স', 'Honours'],
    ['মাস্টার্স', 'Masters'], ['স্নাতকোত্তর', 'Masters'], ['স্নাতক', 'Graduation'], ['ডিগ্রি', 'Degree'], ['ডিপ্লোমা', 'Diploma'],
    ['ব্যবসায়িক শিক্ষা', 'Business Studies'], ['ব্যবসায় শিক্ষা', 'Business Studies'], ['মানবিক', 'Humanities'],
    ['সামাজিক বিজ্ঞান', 'Social Science'], ['রাষ্ট্রবিজ্ঞান', 'Political Science'], ['হিসাববিজ্ঞান', 'Accounting'],
    ['অর্থনীতি', 'Economics'], ['ব্যবস্থাপনা', 'Management'], ['সমাজকর্ম', 'Social Work'], ['পাসকোর্স', 'Pass Course'],
    ['পাস কোর্স', 'Pass Course'], ['বিজ্ঞান', 'Science'],
  ];
  const BN_TABLE_HEAD = [['পরীক্ষার নাম', 'Exam Title'], ['পাসের সাল', 'Passing Year'], ['পাসের সন', 'Passing Year'],
    ['সিজিপিএ', 'CGPA'], ['জিপিএ', 'GPA'], ['বিভাগ', 'Group'], ['বোর্ড', 'Board'], ['বিশ্ববিদ্যালয়', 'University'],
    ['শাখা', 'Group'], ['প্রতিষ্ঠান', 'Institution'], ['ফলাফল', 'Result']];
  const replaceAll = (s, a, b) => s.split(a).join(b);
  // OCR misreads of 'S.S.C' and 'H.S.C': '$.$.C', 'S$.S.C', '$.8.C', 'HLS.C'.
  const fixOcrDegrees = (text) => text.replace(/(?<![\w$])[S$5]{1,2}\s?\.\s?[S$8]\s?\.\s?C\b/g, 'S.S.C').replace(/(?<![\w])H\s?[.L,]\s?S\s?\.\s?C\b/g, 'H.S.C');
  function normalizeBangla(text) {
    if (!BANGLA_RE.test(text)) return text;
    const out = [];
    for (let line of text.split('\n')) {
      let m = line.match(BN_REF_RE);
      if (m) {
        const before = line.slice(0, m.index).trim(), after = line.slice(m.index + m[0].length).trim();
        if (before) out.push(before);
        out.push('References');
        line = after;
        if (!line) continue;
      }
      m = line.match(BN_LABEL_RE);
      if (m) {
        const label = m.groups.label;
        const en = BN_ALL.find(([rx]) => new RegExp(`^(?:${rx})$`).test(label))[1];
        const val = m.groups.value.trim();
        if (en === 'Educational Qualification' || en === 'Experience') { out.push(en); if (val) out.push(val); continue; }
        line = val ? `${en}: ${val}` : `${en}:`;
      }
      if (/পরীক্ষার|পাসের/.test(line)) for (const [bn, en] of BN_TABLE_HEAD) line = replaceAll(line, bn, en);
      for (const [rx, en] of BN_DEGREE_RES) line = line.replace(rx, en);
      for (const [bn, en] of BN_WORDS) line = replaceAll(line, bn, en);
      out.push(bnDigits(line));
    }
    return out.join('\n');
  }

  // A label alone on its line, with its value on the next line (table-style PDFs, Word tables).
  const LONE_LABEL_RE = /^\s*(name|full\s+name|father'?s?\s+name|mother'?s?\s+name|spouse'?s?\s+name|date\s+of\s+birth|birth\s+date|gender|sex|nationality|religion|marital\s+status|blood\s+group|nid(?:\s+no\.?)?|national\s+id(?:\s+no\.?)?|present\s+address|permanent\s+address|mailing\s+address|current\s+address|address|e-?mail|mobile(?:\s+no\.?)?|phone(?:\s+no\.?)?|cell|contact(?:\s+no\.?)?|institution|institute|name\s+of\s+institution|university|board|subject|group|major|concentration(?:\s*\/\s*major)?|result|cgpa|gpa|passing\s+year|pas\.?\s*year|year\s+of\s+passing|degree|exam\s+title|duration|designation|position|organi[sz]ation|company|department)\s*[:：]?\s*$/i;
  function joinLoneLabels(lines) {
    const out = []; let i = 0, prevLone = false;
    while (i < lines.length) {
      const line = lines[i];
      const m = line.match(LONE_LABEL_RE);
      let wasLone;
      if (line.trim()) { wasLone = prevLone; prevLone = !!m; } else wasLone = prevLone;
      // A run of labels one per line is a table header row ("Exam Title / Institute / Result"), not label+value.
      if (m && !wasLone) {
        let j = i + 1;
        while (j < lines.length && ['', ':', '：'].includes(lines[j].trim())) j++;
        let nxt = j < lines.length ? lines[j].trim() : '';
        nxt = nxt.replace(/^[:：]\s*/, '');
        const isAddr = m[1].toLowerCase().includes('address');
        if (nxt && j - i <= 3 && !LONE_LABEL_RE.test(nxt) && (isAddr || !looksLikeLabel(nxt)) && !classifyHeading(nxt)[0]) {
          out.push(`${m[1].trim()}: ${nxt}`);
          i = j + 1;
          continue;
        }
      }
      out.push(line);
      i++;
    }
    return out;
  }
  // Undo common OCR damage in emails: 'name @ gmail .com', 'gmail. com', 'gmail,com'.
  function fixOcrContacts(text) {
    let t = text.replace(/\s*@\s*/g, '@');
    t = t.replace(/(@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)*)\s*[.,]\s+(com|net|org|edu|gov|info|co|ac|bd|uk|in)\b/g, '$1.$2');
    t = t.replace(/(@[A-Za-z0-9\-]+)\s+\.(?=[A-Za-z]{2,})/g, '$1.');
    t = t.replace(/(@(?:gmail|yahoo|hotmail|outlook|live|ymail))[,;](com)\b/gi, '$1.$2');
    return t;
  }
  // Job-duty bullets start with a verb ("Prepared monthly reports"); they are never the company/role line.
  // A title such as "Monitoring Officer" has a capital second word, so it is not caught.
  const DUTY_VERBS = ['prepar', 'coordinat', 'co-ordinat', 'monitor', 'manag', 'supervis', 'conduct', 'develop', 'maintain',
    'ensur', 'assist', 'support', 'collect', 'organi', 'implement', 'facilitat', 'provid', 'responsib',
    'handl', 'perform', 'review', 'overs', 'train', 'report', 'liais', 'analy', 'plan', 'design', 'work',
    'creat', 'lead', 'led', 'guid', 'follow', 'check', 'verif', 'record', 'process', 'arrang', 'identif',
    'evaluat', 'communicat', 'execut', 'establish', 'participat', 'help', 'attend', 'deliver', 'carr',
    'keep', 'kept'];
  function isDutyLine(line) {
    const m = line.match(/^\s*(?:[•●▪■►▶➢➤✓✔◆◇○◦\-\*·]\s*)?([A-Za-z\-]+)\s+(\S+)/);
    if (!m) return false;
    const w = m[1].toLowerCase();
    if (!DUTY_VERBS.some((v) => w.startsWith(v))) return false;
    const nxt = m[2];
    return (nxt[0] !== nxt[0].toUpperCase() && nxt[0] === nxt[0].toLowerCase()) || ['all', 'the', 'and'].includes(nxt.toLowerCase());
  }
  const monthFromWord = (w) => MONTHS[w.toLowerCase().replace(/\./g, '').slice(0, 3)];

  function normPeriodToken(tok) {
    const t = norm(tok);
    if (new RegExp(`^${PRESENT}$`, 'i').test(t)) return 'Present';
    const m = t.match(new RegExp(MON, 'i'));
    const y = t.match(YEAR_RE);
    if (m && y) return `${MONTH_NAMES[monthFromWord(m[0])]} ${y[1]}`;
    let n = t.match(new RegExp(`^(\\d{1,2})[/.\\-](\\d{1,2})[/.\\-](${YEAR})$`));
    if (n) {
      const a = +n[1], b = +n[2];
      const mon = (b >= 1 && b <= 12) ? b : ((a >= 1 && a <= 12) ? a : null);
      return mon ? `${MONTH_NAMES[mon]} ${n[3]}` : n[3];
    }
    n = t.match(new RegExp(`^(${YEAR})[/.\\-](\\d{1,2})$`));
    if (n && +n[2] >= 1 && +n[2] <= 12) return `${MONTH_NAMES[+n[2]]} ${n[1]}`;
    n = t.match(new RegExp(`^(\\d{1,2})[/.\\-](${YEAR})$`));
    if (n && +n[1] >= 1 && +n[1] <= 12) return `${MONTH_NAMES[+n[1]]} ${n[2]}`;
    if (y) return y[1];
    return t;
  }

  const pad = (n) => String(n).padStart(2, '0');
  function mkDate(y, mo, d) {
    const dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
    const ty = new Date().getFullYear();
    if (y < 1940 || y > ty - 14) return null;
    return `${y}-${pad(mo)}-${pad(d)}`;
  }
  const fmtIso = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${pad(d)} ${MONTH_NAMES[m]} ${y}`; };

  function parseDob(value) {
    const v = norm(value);
    let m = v.match(new RegExp(`(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-/.,]*(${MON})[\\s\\-/.,]*(${YEAR})`, 'i'));
    if (m) { const iso = mkDate(+m[3], monthFromWord(m[2]), +m[1]); if (iso) return { iso, ambiguous: null }; }
    m = v.match(new RegExp(`(${MON})[\\s\\-/.,]*(\\d{1,2})(?:st|nd|rd|th)?[\\s,\\-/.]*(${YEAR})`, 'i'));
    if (m) { const iso = mkDate(+m[3], monthFromWord(m[1]), +m[2]); if (iso) return { iso, ambiguous: null }; }
    m = v.match(new RegExp(`(${YEAR})[\\-/.](\\d{1,2})[\\-/.](\\d{1,2})`));
    if (m) { const iso = mkDate(+m[1], +m[2], +m[3]); if (iso) return { iso, ambiguous: null }; }
    m = v.match(new RegExp(`(\\d{1,2})\\s*[\\-/.]\\s*(\\d{1,2})\\s*[\\-/.]\\s*(${YEAR})`));
    if (m) {
      const a = +m[1], b = +m[2], y = +m[3];
      if (a > 12) { const iso = mkDate(y, b, a); return iso ? { iso, ambiguous: null } : null; }
      if (b > 12) { const iso = mkDate(y, a, b); return iso ? { iso, ambiguous: null } : null; }
      const iso = mkDate(y, b, a);
      if (!iso) return null;
      if (a === b) return { iso, ambiguous: null };
      const alt = `${y}-${pad(a)}-${pad(b)}`;
      return { iso, ambiguous: `'${m[0]}' could be ${fmtIso(iso)} or ${fmtIso(alt)}. Suggested reading is day first; please confirm.` };
    }
    m = v.match(YEAR_RE);
    if (m && +m[1] >= 1940 && +m[1] <= new Date().getFullYear() - 14) return { iso: null, yearOnly: m[1], ambiguous: null };
    return null;
  }

  const looksLikeLabel = (line) => LABEL_LIKE_RE.test(line);
  function findLabel(lines, labelRx, strictSep = true) {
    const sep = strictSep ? '(?:\\s*[:;：=]|\\s*[\\-–]\\s|\\s{2,}|\\t)' : '(?:\\s*[:;：=\\-–]|\\s+)';
    const rx = new RegExp(`^\\s*(?:[•\\-\\*]\\s*)?${NUM_PREFIX}(?:${labelRx})\\.?\\s*${sep}\\s*(.*)$`, 'i');
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(rx);
      if (!m) continue;
      const val = stripChars(m[1], ' :;-–\t');
      if (!val && i + 1 < lines.length) {
        const nxt = lines[i + 1].trim();
        if (nxt && !looksLikeLabel(nxt) && !classifyHeading(nxt)[0]) return [nxt, i + 1];
      }
      if (val) return [val, i];
    }
    return [null, null];
  }
  const isSymbolBullet = (line) => /^\s*[•●▪■►▶➢➤✓✔◆◇○◦\-\*·«»¢]\s*/.test(line);
  // A full stop ends a sentence (a duty), but not "Cloudy Camp Ltd." or "Md. Rahim Co."
  const endsSentence = (s) => s.endsWith('.') && !/\b(?:ltd|inc|co|corp|pvt|plc|llc|com|org|bd|jr|sr|dr|bros|intl)\.$/i.test(s) && s.split(/\s+/).length > 3;
  function isHeaderLike(line) {
    const s = line.trim();
    if (!s || isSymbolBullet(s) || DUTY_LABEL_RE.test(s)) return false;
    if (s.split(/\s+/).length > 12 || endsSentence(s)) return false;
    return true;
  }
  function segment(lines, isAnchor, maxLead = 3) {
    lines = lines.filter((l) => l.trim());
    const idx = [];
    lines.forEach((l, i) => { if (isAnchor(l)) idx.push(i); });
    if (!idx.length) return [];
    let lead = 0, j = idx[0] - 1;
    while (j >= 0 && lead < maxLead && isHeaderLike(lines[j]) && !isAnchor(lines[j])) { lead++; j--; }
    const starts = []; let prev = -1;
    for (const a of idx) {
      let s = Math.max(a - lead, prev + 1);
      while (s < a && !isHeaderLike(lines[s])) s++;
      starts.push(s); prev = a;
    }
    return starts.map((s, k) => lines.slice(s, k + 1 < starts.length ? starts[k + 1] : lines.length));
  }
  function kwHits(text, kws) {
    const toks = (text.toLowerCase().replace(/\./g, '').match(/[a-z][a-z\-,]*/g) || []).map((t) => stripChars(t, ','));
    return toks.filter((t) => kws.has(t));
  }
  function isLocationOnly(text) {
    const toks = (text.toLowerCase().match(/[A-Za-z'’]+/gi) || []).map((t) => stripChars(t, ",.'’"));
    return toks.length > 0 && toks.every((t) => LOCATION_WORDS.has(t) || t.length <= 2);
  }
  function stripTrailingLocation(text) {
    const parts = text.split(',').map((p) => p.trim());
    while (parts.length > 1 && isLocationOnly(parts[parts.length - 1])) parts.pop();
    return parts.join(', ');
  }
  function classifyJobPart(text) {
    const w = words(text);
    if (!w.length) return null;
    // "IT", "Co." or "Plan" on their own are not organisation names
    const org = kwHits(text, ORG_KW).filter((k) => w.length > 1 || !['it', 'co', 'plan', 'care', 'save', 'action', 'vision', 'power', 'media', 'lab'].includes(k)).length;
    const title = kwHits(text, TITLE_KW).length;
    if (org && !title) return 'org';
    if (title && !org) return 'title';
    if (org && title) {
      const last = stripChars(w[w.length - 1], ',');
      if (TITLE_KW.has(last)) return 'title';
      if (ORG_KW.has(last)) return 'org';
      return 'both';
    }
    return null;
  }
  function balance(s) {
    const st = ' ,;:|–-';
    s = stripChars(s, st);
    const cnt = (c) => s.split(c).length - 1;
    while (s.endsWith('(') || (s.endsWith(')') && cnt(')') > cnt('('))) s = stripChars(s.slice(0, -1), st);
    while (s.startsWith(')') || (s.startsWith('(') && cnt('(') > cnt(')'))) s = stripChars(s.slice(1), st);
    if (cnt('(') > cnt(')')) s += ')';
    return s;
  }
  const instOutsideDegree = (v) => INST_KW.test(v.replace(DEGREE_CI_G(), ' '));
  function cleanFragment(s) {
    s = s.replace(/\(\s*\)/g, ' ');
    s = s.replace(BULLET_RE, '');
    s = s.replace(/^\s*\d{1,2}\s*[.)]\s*/, '');
    return balance(norm(s));
  }
  const review = (suggestion, reason) => ({ suggestion: suggestion || '', reason });
  const hasDegree = (l) => DEGREE_CI.test(l) || DEGREE_CS.test(l);

  // ---------------------------------------------------------------- fields
  function extractEmail(text, refText = '') {
    const emails = (t) => uniq((fixOcrContacts(t).match(EMAIL_G()) || []).map((e) => e.replace(/\.+$/, '').toLowerCase()));
    const found = emails(text);
    if (!found.length) {
      const other = emails(refText);
      if (other.length) return { value: '', suggestion: other[0], reason: "The only email found is in the References section or next to a referee, supervisor or family member. It may not be the candidate's own." };
      return { value: '' };
    }
    // The first email in the CV (normally at the top) is the candidate's; later ones belong to referees, employers or institutions.
    const first = found[0];
    if (/\.(corn|con|cm|comm|co)$/.test(first) && !/\.(co\.uk|co\.in|co\.bd)$/.test(first)) return { value: '', suggestion: first, reason: "The email ending looks misread (for example '.corn' instead of '.com'). Please correct it." };
    return { value: first };
  }
  function mobiles(lines) {
    const found = [];
    for (const line of lines) {
      if (ID_LINE_RE.test(line)) continue;
      for (const m of line.matchAll(BD_G())) {
        let d = m[0].replace(/\D/g, '');
        if (d.startsWith('00')) d = d.slice(2);
        if (d.startsWith('880')) d = '0' + d.slice(3); else if (d.startsWith('88')) d = d.slice(2);
        if (!d.startsWith('0')) d = '0' + d;
        if (d.length === 11) { const f = `${d.slice(0, 5)}-${d.slice(5)}`; if (!found.includes(f)) found.push(f); }
      }
    }
    return found;
  }
  const OCR_DIGITS = { O: '0', o: '0', D: '0', Q: '0', l: '1', I: '1', '|': '1', i: '1', S: '5', s: '5', B: '8', Z: '2', z: '2', G: '6', b: '6' };
  function extractPhone(lines, refLines = [], ocr = false) {
    // The first number in the CV is the candidate's. Later numbers belong to referees, employers or family.
    let found = mobiles(lines);
    if (found.length) return { value: found[0] };
    if (ocr) {
      // OCR often reads 0 as O and 1 as l/I in phone numbers. Offer the repaired number for confirmation.
      let fixed = [];
      for (const line of lines) {
        const m = line.match(/(?:phone|mobile|cell|tel|contact|mob|ph)\b\.?\s*(?:no\.?|number|#)?\s*[:;\-]?\s*([+\dOoDQlIi|SsBZzGb][\dOoDQlIi|SsBZzGb\s\-.]{9,18})/i);
        if (m) fixed = fixed.concat(mobiles([m[1].replace(/[OoDQlIi|SsBZzGb]/g, (ch) => OCR_DIGITS[ch])]));
      }
      if (fixed.length) return { value: '', suggestion: fixed[0], reason: 'Some characters in the phone number were unclear in the scan and were read as digits. Please check against the original.' };
    }
    found = [];
    for (const line of lines) {
      if (ID_LINE_RE.test(line)) continue;
      const m = line.match(PHONE_LABEL_RE);
      if (m) { const raw = norm(m[1]); const n = raw.replace(/\D/g, '').length; if (n >= 7 && n <= 15) found.push(raw); }
    }
    if (found.length) return { value: found[0] };
    const other = mobiles(refLines);
    if (other.length) return { value: '', suggestion: other[0], reason: "The only phone number found is in the References section or next to a referee, supervisor or family member. It may not be the candidate's own." };
    return { value: '' };
  }
  const NAME_STOP = set('curriculum|vitae|resume|résumé|cv|biodata|bio-data|address|email|e-mail|phone|mobile|profile|objective|career|contact|information|details|page|personal|summary|of|for|the|application|post|position|experience|education|skills|dhaka|bangladesh|road|house');
  function validName(v, minWords = 1) {
    if (!v || v.length > 60 || /[\d@/\\:|]/.test(v)) return false;
    const w = v.split(/\s+/);
    if (w.length < minWords || w.length > 7) return false;
    if (w.some((x) => NAME_STOP.has(stripChars(x.toLowerCase(), '.,')))) return false;
    return /^[A-Za-z.\-'’ ]+$/.test(v);
  }
  function extractName(lines, nonempty, emailField) {
    const [val] = findLabel(lines, "(?:full\\s+|candidate'?s?\\s+|applicant'?s?\\s+)?name(?:\\s+of\\s+(?:the\\s+)?(?:candidate|applicant))?");
    if (val) {
      let v = stripChars(norm(val.split(/\s{2,}|\t|\|/)[0]), ' .,:;-');
      if (v.split(' ').length > 2) v = v.replace(/^(?:mr|mrs|ms|miss|dr)\.?\s+/i, '');
      if (validName(v)) return { value: titleCaseIfCaps(v) };
      return { value: '', suggestion: v, reason: 'The name label was found but the text after it looks unusual.' };
    }
    const skip = /curriculum|vitae|resume|résumé|^cv$|bio-?data|^profile$|^page\s*\d|^of$|^(?:position|post|applied\s+(?:for|post)|application\s+for|job\s+title|subject|re)\s*[:\-]/i;
    const dotFix = (x) => x.replace(/\s+\.(?=\s*[A-Za-z])/g, '.'); // OCR: "MD . SHAHIN" -> "MD. SHAHIN"
    const tops = [];
    for (const line of nonempty.slice(0, 10)) {
      const s = dotFix(norm(line));
      if (skip.test(s)) continue;
      tops.push(s);
      if (tops.length >= 4) break;
    }
    let pending = null;
    for (let pos = 0; pos < tops.length; pos++) {
      const s = tops[pos];
      const cand = stripChars(s.split(/\s{2,}|\t|\|/)[0], ' .,');
      if (validName(cand, 2) && cand.split(/\s+/).length <= 5) {
        const nice = titleCaseIfCaps(cand);
        const email = ((emailField.value || emailField.suggestion || '').split(',')[0] || '').toLowerCase();
        const local = email ? email.split('@')[0].replace(/[^a-z]/g, '') : '';
        const tokens = cand.split(/\s+/).map((t) => stripChars(t.toLowerCase(), '.')).filter((t) => t.length >= 3);
        const inEmail = local ? tokens.some((t) => local.includes(t)) : false;
        let idx = nonempty.findIndex((l) => dotFix(norm(l)) === s); if (idx < 0) idx = 0;
        const near = nonempty.slice(idx + 1, idx + 6).join(' ');
        const hasContact = EMAIL_RE.test(near) || BD_MOBILE_RE.test(near) || PHONE_LABEL_RE.test(near);
        if (cand.split(/\s+/).pop().length === 1) continue;
        if (inEmail || (pos === 0 && hasContact)) return { value: nice };
        pending = { value: '', suggestion: nice, reason: 'The name is not labelled. This was taken from the top of the CV; please confirm.' };
        break;
      }
    }
    // A name anywhere near the top that matches the email address (e.g. a two-column layout puts it lower down)
    const email = ((emailField.value || emailField.suggestion || '').split(',')[0] || '').toLowerCase();
    const local = email ? email.split('@')[0].replace(/[^a-z]/g, '') : '';
    if (local) {
      for (const line of nonempty.slice(0, 80)) {
        const cand = stripChars(norm(line).split(/\s{2,}|\t|\|/)[0], ' .,');
        if (!validName(cand, 2) || cand.split(/\s+/).length > 5) continue;
        const tokens = cand.split(/\s+/).map((t) => stripChars(t.toLowerCase(), '.')).filter((t) => t.length >= 3);
        if (cand.split(/\s+/).pop().length === 1) continue; // cut-off line, e.g. a phone title bar
        if (tokens.some((t) => local.includes(t))) return { value: titleCaseIfCaps(cand) };
      }
    }
    return pending || { value: '' };
  }
  // The address field, plus the permanent address text (for district/upazila) and what kind it is.
  function extractAddressAll(lines) {
    const f = extractAddress(lines);
    const v = f.value || f.suggestion || '';
    if (!v) return [f, '', null];
    const m = v.match(/Permanent:\s*(.*)$/);
    if (m) return [f, m[1], 'permanent'];
    let kind = 'plain';
    const joined = lines.join('\n');
    if (/^\W*(?:\d{1,2}[.)]\s*)?(?:permanent|home)\s+address/im.test(joined)) kind = 'permanent';
    else if (/^\W*(?:\d{1,2}[.)]\s*)?(?:present|current|mailing|contact|correspondence|postal)\s+address/im.test(joined)) kind = 'present';
    if (!f.value) kind = kind === 'present' ? 'present' : 'unsure';
    return [f, v, kind];
  }
  // National ID number, only when it is labelled. Valid NIDs have 10, 13 or 17 digits.
  function extractNid(lines) {
    const rx = /(?<![A-Za-z])(?:nid|n\.\s?i\.\s?d\.?|national\s+id(?:entity)?(?:\s+card)?|smart\s+card|national\s+identity\s+card|voter\s+id)\s*(?:no\.?|number|num|#)?\s*[:;：.\-–=]?\s*((?:\d[\s\-]?){8,20})/i;
    for (const line of lines) {
      const m = line.match(rx);
      if (!m) continue;
      const d = m[1].replace(/\D/g, '');
      if ([10, 13, 17].includes(d.length)) return { value: d };
      if (d.length >= 9 && d.length <= 18) return { value: '', suggestion: d, reason: `This NID number has ${d.length} digits. Bangladesh NIDs have 10, 13 or 17. Please check.` };
    }
    return { value: '' };
  }
  // ---- months: '2 yrs 4 mos', job length, total length with overlaps counted once, age
  function ymText(months, approx) {
    if (months == null) return '';
    const n = Math.max(0, Math.trunc(months)), y = Math.floor(n / 12), m = n % 12;
    const yt = `${y} year${y === 1 ? '' : 's'}`, mt = `${m} month${m === 1 ? '' : 's'}`;
    return (approx ? 'about ' : '') + (y && m ? `${yt} and ${mt}` : y ? yt : mt);
  }
  // [year, month, exact, isPresent]
  function ym(tok, end) {
    let t = norm(tok || '').trim();
    if (!t) return null;
    if (new RegExp(`^${PRESENT}$`, 'i').test(t) || t.toLowerCase() === 'present') { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, true, true]; }
    // "Jan'21", "Jan-21", "January 21"
    const two = t.match(new RegExp(`^(${MON})\\s*['\u2019\\-/,]?\\s*(\\d{2})$`, 'i'));
    if (two) { const yy = +two[2], cy = new Date().getFullYear() % 100; return [(yy <= cy ? 2000 : 1900) + yy, monthFromWord(two[1]), true, false]; }
    t = normPeriodToken(t);
    const m = t.match(new RegExp(MON, 'i')), y = t.match(YEAR_RE);
    if (m && y) return [+y[1], monthFromWord(m[0]), true, false];
    if (y) return [+y[1], end ? 12 : 1, false, false];
    return null;
  }
  // Months worked: "Jan 2022 - Dec 2022" is 12 months (the end month counts), which matches
  // the per-job figures the Padakhep career portal prints. A running job counts whole months
  // up to today, and no job counts past today. "2018 - 2019" (no months) counts as Jan to Dec.
  function span(start, end) {
    const a = ym(start), b = ym(end, true);
    if (!a || !b) return null;
    const d = new Date(), now = d.getFullYear() * 12 + d.getMonth();
    const ai = a[0] * 12 + a[1] - 1;
    let bi = b[3] ? now : b[0] * 12 + b[1];
    if (bi > now) bi = now;
    const n = bi - ai;
    if (n <= 0 || n > 600) return null;
    return { ai, bi, exact: a[2] && b[2] };
  }
  function jobMonths(start, end) {
    const s = span(start, end);
    return s ? [s.bi - s.ai, s.exact] : [null, false];
  }
  function totalMonths(jobs) {
    const months = new Set(); let exact = true, any = false;
    for (const e of jobs || []) {
      const s = span(e.start, e.end);
      if (!s) continue;
      any = true; exact = exact && s.exact;
      for (let k = s.ai; k < s.bi; k++) months.add(k);
    }
    return any ? [months.size, exact] : [null, false];
  }
  function ageYm(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) return '';
    const t = new Date();
    const months = (t.getFullYear() - +m[1]) * 12 + (t.getMonth() + 1 - +m[2]) - (t.getDate() < +m[3] ? 1 : 0);
    if (months < 0) return '';
    const y = Math.floor(months / 12), mo = months % 12;
    return `${y} year${y === 1 ? '' : 's'} and ${mo} month${mo === 1 ? '' : 's'}`;
  }

  function extractAddress(lines) {
    const addrKw = /(road|rd\b|house|holding|village|vill|post|p\.?o\b|upazila|thana|district|dist\b|sector|block|lane|street|avenue|flat|apt|union|ward|para|bazar|\d{4}\b|,)/i;
    function grab(labelRx) {
      const rx = new RegExp(`^\\s*(?:[•\\-\\*]\\s*)?${NUM_PREFIX}(?:${labelRx})\\.?\\s*(?:[:;：=]|\\s[\\-–]\\s|\\t|\\s{2,})\\s*(.*)$`, 'i');
      for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(rx);
        if (!m) continue;
        const first = /[A-Za-z]-\s*$/.test(m[1]) ? m[1].trim().replace(/^[\s:;\-–]+/, '') : stripChars(m[1], ' :;-–');
        const parts = first ? [first] : [];
        let seen = 0;
        for (let j = i + 1; j < lines.length && seen < 3; j++) {
          const n = lines[j].trim();
          const cut = parts.length && /[A-Za-z]-$/.test(parts[parts.length - 1]); // "Bagha, Ra-" + blank + "jshahi, Bangladesh"
          if (!n && cut) continue;
          if (n && cut && /^[a-z]/.test(n)) { parts[parts.length - 1] = parts[parts.length - 1].slice(0, -1) + n; continue; }
          seen++;
          if (!n || classifyHeading(n)[0] || EMAIL_RE.test(n) || BD_MOBILE_RE.test(n) || RANGE_RE.test(n) || n.split(/\s+/).length > 15
            || /^\s*[(\[]\s*[0-9A-Za-z_]{1,3}\s*[)\]]/.test(n)) break; // next numbered item "(6) ..."
          if (looksLikeLabel(n) && !/^\s*(vill|village|post|p\.?\s?o|p\.?\s?s|upazill?a|thana|dist|district|road|house|c\/o|holding|ward|union)\b/i.test(n)) break;
          if (!addrKw.test(n) && parts.length) break;
          parts.push(n);
        }
        const val = norm(parts.map((p) => stripChars(p.replace(/([A-Za-z])-\s*$/, '$1'), ' ,|।')).filter(Boolean).join(', '));
        if (val) return val;
      }
      return '';
    }
    let present = grab('(?:present|current|mailing|contact|correspondence|postal)\\s+address');
    const permanent = grab('permanent\\s+address|home\\s+address');
    const plain = grab('address|residential\\s+address');
    present = present || plain;
    if (present && permanent && present.toLowerCase() !== permanent.toLowerCase()) return { value: `Present: ${present} | Permanent: ${permanent}` };
    if (present || permanent) return { value: present || permanent };
    // "Address:" heading with "Present:" / "Permanent:" on their own lines and the address below each
    const ne = lines.map((l) => l.trim()).filter(Boolean);
    for (let i = 0; i < ne.length; i++) {
      if (!/^(?:addresse?s?|contact\s+address)\s*:?$/i.test(ne[i])) continue;
      const got = {}; let cur = null;
      for (const n of ne.slice(i + 1, i + 16)) {
        const m = n.match(/^(present|permanent|mailing|current)(?:\s+address)?\s*[:;\-]?\s*(.*)$/i);
        if (m) { cur = m[1].toLowerCase() === 'permanent' ? 'Permanent' : 'Present'; got[cur] = m[2] ? [m[2]] : []; continue; }
        if (cur === null || classifyHeading(n)[0] || EMAIL_RE.test(n) || got[cur].length >= 5) break;
        got[cur].push(n);
      }
      const vals = {};
      for (const [k, v] of Object.entries(got)) { const j = norm(v.map((x) => stripChars(x, ' ,.')).filter(Boolean).join(', ')); if (j) vals[k] = j; }
      if (vals.Present && vals.Permanent) return { value: `Present: ${vals.Present} | Permanent: ${vals.Permanent}` };
      const one = vals.Present || vals.Permanent;
      if (one) return { value: one };
    }
    for (const line of lines.filter((l) => l.trim()).slice(0, 12)) {
      const s = norm(line);
      if (/\b(road|house|village|vill|upazila|thana|district|sector|block|lane|street|avenue|flat)\b/i.test(s) && !EMAIL_RE.test(s) && s.split(' ').length <= 20) {
        return { value: '', suggestion: s, reason: "No 'Address' label was found. This line near the top looks like an address; please confirm." };
      }
    }
    // A short place name right next to the phone/email lines (contact block with icons instead of labels)
    for (let i = 0; i < lines.length; i++) {
      if (!(EMAIL_RE.test(lines[i]) || BD_MOBILE_RE.test(lines[i]))) continue;
      for (const j of [i + 1, i + 2, i - 1, i - 2]) {
        const s = norm((lines[j] || '').trim().replace(/^(?:\W{1,3}|[A-Za-z]\W?)\s+(?=[A-Z])|^\W{1,3}\s/, ''));
        if (!s || EMAIL_RE.test(s) || BD_MOBILE_RE.test(s) || classifyHeading(s)[0] || s.split(' ').length > 8 || /\d{5,}/.test(s)) continue;
        if ((s.toLowerCase().match(/[a-z']+/g) || []).some((t) => LOCATION_WORDS.has(t) && !['location', 'company', 'head', 'office', 'branch', 'city', 'district', 'upazila'].includes(t))) {
          return { value: '', suggestion: s, reason: "No 'Address' label was found. This place name sits with the contact details; please confirm it is the address." };
        }
      }
    }
    return { value: '' };
  }
  function extractFather(lines) {
    const [val] = findLabel(lines, "father'?s?\\s*name|name\\s+of\\s+(?:the\\s+)?father|father", true);
    if (!val) return { value: '' };
    const v = norm(val.split(/\s{2,}|\t|\|/)[0]).replace(/[\s.,;:]+$/, '');
    if (/^[A-Za-z][A-Za-z.'\- ]{2,60}$/.test(v) && v.split(' ').length <= 7) return { value: titleCaseIfCaps(v) };
    return { value: '', suggestion: v, reason: "The father's name label was found but the text after it looks unusual." };
  }
  // One item per bullet/line in the skills section. Lines that end in a comma (or start in lower case) continue the item above.
  function extractSkills(lines) {
    const items = []; let prevRaw = '';
    for (const raw of lines) {
      if (!raw.trim()) continue;
      let t = norm(raw.replace(BULLET_RE, '').replace(/^\s*[•●▪■►▶➢➤✓✔◆◇○◦\-\*·«»¢]\s*/, ''));
      t = t.replace(/\s*:\s*/g, ': ').replace(/^:\s*/, '');
      t = stripChars(t, ' ,;:.|');
      if (!t || !/[A-Za-z]{2}/.test(t) || t.split(' ').length > 15) { prevRaw = ''; continue; }
      const cont = items.length && prevRaw && (/[,&\-–]\s*$|\band\s*$/i.test(prevRaw.trim()) || /^[a-z]/.test(t)) && !isSymbolBullet(raw) && !BULLET_RE.test(raw);
      if (cont) items[items.length - 1] = stripChars(items[items.length - 1] + (/,\s*$/.test(prevRaw) ? ', ' : ' ') + t, ' ,;');
      else if (!isSymbolBullet(raw) && !BULLET_RE.test(raw) && (t.match(/,/g) || []).length >= 2 && !t.includes(':')) items.push(...t.split(/\s*,\s*/).filter((x) => /[A-Za-z]{2}/.test(x)));
      else items.push(t);
      prevRaw = raw;
    }
    const seen = new Set(), out = [];
    for (const it of items) { const k = it.toLowerCase(); if (!seen.has(k)) { seen.add(k); out.push(it); } }
    return out.slice(0, 40);
  }
  function extractDobAge(lines) {
    let dob = { value: '' }, age = { value: '' };
    const [val] = findLabel(lines, 'date\\s+of\\s+birth|d\\.?\\s?o\\.?\\s?b\\.?|birth\\s*date|born(?:\\s+on)?', false);
    if (val) {
      const p = parseDob(val);
      if (p && p.iso && !p.ambiguous) dob = { value: p.iso };
      else if (p && p.iso) dob = { value: '', suggestion: p.iso, reason: p.ambiguous };
      else if (p && p.yearOnly) dob = { value: '', suggestion: '', reason: `Only the year of birth (${p.yearOnly}) is given: '${norm(val)}'.` };
      else dob = { value: '', suggestion: '', reason: `Date of birth written as '${norm(val).slice(0, 40)}' could not be read.` };
    }
    const [aval] = findLabel(lines, 'age', true);
    if (aval) {
      const m = aval.match(/^\s*(\d{2})\s*(?:years?|yrs?|y)?\b/i);
      if (m && +m[1] >= 14 && +m[1] <= 80) age = { value: m[1] };
    }
    return [dob, age];
  }

  // ---------------------------------------------------------------- training
  // Trainings: title, institute, start/end (or year), duration and topic. Three layouts are read:
  // labelled blocks ('Training Title: ...'), a table with a header row, and one training per line.
  function extractTraining(linesIn) {
    const lines = linesIn.filter((l) => l.trim());
    if (!lines.length) return [];
    const blank = () => ({ title: '', topic: '', institute: '', start: '', end: '', duration: '', review: {} });
    const LAB = [['title', "(?:training\\s+title|title\\s+of\\s+(?:the\\s+)?training|name\\s+of\\s+(?:the\\s+)?training|training\\s+name|course\\s+(?:title|name)|training|title|course|name)"],
      ['topic', '(?:topics?(?:\\s+covered)?|subject|content|area|focus)'],
      ['institute', '(?:institut(?:e|ion)|organi[sz](?:ed|ing)\\s+by|organi[sz](?:er|ation)|conducted\\s+by|provided\\s+by|offered\\s+by|trainer|training\\s+(?:institute|center|centre|provider)|venue|place|location|center|centre|academy)'],
      ['duration', '(?:duration|length|total\\s+hours?)'],
      ['when', '(?:year|date|dates|period|time|session|timeline|from)']];
    const labRx = LAB.map(([k, rx]) => [k, new RegExp(`^\\s*(?:[•\\-*]\\s*)?${NUM_PREFIX}${rx}\\s*[:;：=]\\s*(.+)$`, 'i')]);
    const durRx = /\(?\b(\d{1,3}(?:\.\d)?\s*(?:-|to)?\s*\d{0,3}\s*(?:days?|weeks?|months?|years?|yrs?|hours?|hrs?))\b\)?/i;
    function setWhen(e, text) {
      let m = text.match(RANGE_RE);
      if (m) { e.start = normPeriodToken(m.groups.start); e.end = normPeriodToken(m.groups.end); return text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length); }
      m = text.match(new RegExp(`(?:${DTOK})`, 'i')) || text.match(YEAR_RE);
      if (m) { e.start = normPeriodToken(m[0]); return text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length); }
      return text;
    }
    // 1) labelled blocks
    const labelled = lines.filter((l) => labRx.slice(0, 3).some(([, rx]) => rx.test(l))).length;
    if (labelled >= 2) {
      const out = []; let e = blank();
      for (const l of lines) {
        const hit = labRx.find(([, rx]) => rx.test(l));
        if (!hit) { if (e.title && !e.topic && l.split(/\s+/).length <= 25) e.topic = cleanFragment(l); continue; }
        const [k, rx] = hit;
        const v = cleanFragment(l.match(rx)[1]);
        if (k === 'title' && e.title) { out.push(e); e = blank(); }
        if (k === 'when') setWhen(e, v);
        else if (k === 'duration') e.duration = v;
        else if (!e[k]) e[k] = v;
      }
      out.push(e);
      return out.filter((x) => x.title || x.institute);
    }
    // 2) a table: header row naming the columns
    const COLS = [['title', 'training\\s+title|title|training|course|name'], ['topic', 'topics?|subject|content'],
      ['institute', 'institut(?:e|ion)|organi[sz]\\w*|conducted\\s+by|provider|venue'], ['country', 'country'],
      ['location', 'location|place'], ['when', 'year|date|period|session'], ['duration', 'duration|length']];
    const cellsOf = (l) => l.split(/\s{2,}|\t|\|/).map((c) => c.trim()).filter(Boolean);
    for (let hi = 0; hi < Math.min(3, lines.length); hi++) {
      const cells = cellsOf(lines[hi]);
      const kinds = cells.map((c) => { const f = COLS.find(([, rx]) => new RegExp(`^(?:${rx})(?:\\s+\\w+)?$`, 'i').test(c)); return f ? f[0] : null; });
      if (cells.length >= 3 && kinds.filter(Boolean).length >= 3) {
        const out = [];
        for (const row of lines.slice(hi + 1)) {
          const rc = cellsOf(row);
          if (rc.length !== kinds.length) {
            if (out.length && rc.length === 1 && !BULLET_RE.test(row)) { const last = out[out.length - 1]; last.review.title = review(last.title + ' ' + rc[0], 'This line may continue the training above. Please check.'); }
            continue;
          }
          const e = blank();
          kinds.forEach((k, i) => { if (k === 'when') setWhen(e, rc[i]); else if (['title', 'topic', 'institute', 'duration'].includes(k)) e[k] = cleanFragment(rc[i]); });
          out.push(e);
        }
        if (out.length) return out;
      }
    }
    // 3) one training per line (bullets, or each line)
    const items = [], bulleted = BULLET_RE.test(lines[0]);
    for (const l of lines) {
      if (items.length && bulleted && !BULLET_RE.test(l) && !RANGE_RE.test(l) && !YEAR_RE.test(l)) items[items.length - 1] += ' ' + l.trim();
      else items.push(l.trim());
    }
    const out = [];
    for (const raw of items) {
      let text = raw.replace(BULLET_RE, '').trim();
      if (text.length < 4) continue;
      const e = blank();
      text = setWhen(e, text);
      let m = text.match(durRx);
      if (m) { e.duration = norm(m[1]); text = text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length); }
      m = text.match(/\b(?:from|by|at|organi[sz]ed\s+by|conducted\s+by|offered\s+by|under)\s+(.+)$/i);
      if (m) { e.institute = cleanFragment(m[1].split(/\s*[,;]\s*(?=\d)/)[0]); text = text.slice(0, m.index); }
      const parts = text.split(/\s*[,;|]\s*|\s+[-–]\s+/).map(cleanFragment).filter(Boolean);
      if (!e.institute) {
        const inst = parts.slice(1).filter((p) => INST_KW.test(p) || TRAIN_ORG_RE.test(p) || kwHits(p, ORG_KW));
        if (inst.length) { e.institute = inst[0]; parts.splice(parts.indexOf(inst[0]), 1); }
      }
      if (!parts.length) continue;
      e.title = parts[0];
      m = e.title.match(/\b(?:training|course|workshop|seminar)\s+on\s+(.+)$/i);
      if (m) e.topic = m[1].trim();
      out.push(e);
    }
    return out;
  }

  // ---------------------------------------------------------------- experience
  // "Total Year of Experience : 6.5 Year(s)", "Total experience: 7 years", "Duration: 2 years", "3 years 4 months".
  // These are lengths, never a job title or an organisation.
  const DUR_SRC = '\\d+(?:\\.\\d+)?\\+?\\s*(?:years?|yrs?|year\\(s\\)|months?|mos?|month\\(s\\))';
  const TOTAL_EXP_RE = new RegExp(`^\\W*(?:total\\s+)?(?:(?:year|years|yrs|length)\\s+of\\s+)?(?:work(?:ing)?\\s+|job\\s+|professional\\s+|relevant\\s+)?(?:experience|exp\\.?|service|total|duration|period|tenure)(?:\\s+(?:in|of)\\s+years)?\\s*[:;\\-–=]?\\s*(?:about\\s+|over\\s+|more\\s+than\\s+)?${DUR_SRC}(?:\\s*(?:and\\s*)?${DUR_SRC})?\\W*(?:\\s+(?:in|of|as|at)\\b.*)?$`, 'i');
  // "(Full-time)", "- Contractual", "(Part time)" after an organisation name
  const EMP_TYPE_RE = /\s*[-–—,]?\s*\(?\s*(?:full[\s-]*time|part[\s-]*time|contractual|contract(?:\s+basis)?|internship|remote|hybrid|on[\s-]?site|freelance|temporary|permanent|honorary)\s*\)?\s*$/i;
  const DUR_ONLY_RE = new RegExp(`^\\W*(?:about\\s+)?${DUR_SRC}(?:\\s*(?:and\\s*)?${DUR_SRC})?\\W*$`, 'i');
  // Table header rows: "Name of Organization   Designation   Duration"
  const JOB_HEAD_WORDS = set('sl|no|s/n|serial|name|of|the|organization|organisation|organizations|organisations|company|employer|institution|office|designation|position|post|job|title|role|duration|period|from|to|tenure|year|years|date|dates|joining|leaving|responsibilities|responsibility|duties|department|dept|location|address|and|total|experience|remarks|working|area|nature|work|service|length');
  const isJobTableHeader = (l) => { const w = (l.toLowerCase().match(/[a-z/]+/g) || []); return w.length >= 2 && w.every((x) => JOB_HEAD_WORDS.has(x)) && /organi[sz]ation|company|employer|institution|office/.test(l.toLowerCase()) && /designation|position|post|title|role|duration|period/.test(l.toLowerCase()); };
  // Department names written next to a job title ("Officer, Accounts"), which are part of the title, not an organisation.
  const DEPT_WORDS = set('it|ict|hr|hrm|admin|administration|accounts|account|accounting|finance|marketing|sales|credit|microfinance|operations|operation|audit|mis|monitoring|m&e|programme|program|procurement|logistics|supply|store|research|training|health|education|agriculture|livelihood|wash|nutrition|legal|compliance|communication|communications|it support|software|recovery|loan|savings');
  const isDept = (t) => DEPT_WORDS.has(stripChars(t.toLowerCase().trim(), ' ()[].,'));
  // Short all-caps names such as TMSS, ASA, BURO, SSS, RIC are organisations, as long as they are not a degree or department.
  const isOrgAcronym = (t) => { const x = stripChars(t.trim(), ' ()[].,'); return /^[A-Z][A-Z&]{1,6}(?:\s+(?:Bangladesh|BD))?$/.test(x) && !isDept(x) && !hasDegree(x); };
  // Each job starts at a line with dates. The lines just above that line belong to the same job
  // (title and organisation written before the dates). How many lines to take is read from blank lines
  // between jobs; without blank lines, the layout of the first job is used for all of them.
  function segmentJobs(rawLines, isAnchor, maxLead = 3) {
    let L = rawLines.map((l) => (l.trim() ? l : ''));
    // PDFs that put a blank line after every line carry no paragraph information: drop the blanks.
    const nb = L.filter(Boolean).length, gaps = L.filter((l, i) => !l && i > 0 && L[i - 1]).length;
    if (nb && gaps / nb > 0.5) L = L.filter(Boolean);
    const anchors = [];
    L.forEach((l, i) => { if (l && isAnchor(l)) anchors.push(i); });
    if (!anchors.length) return [];
    // "Area of Expertise:" on one line and its value on the next: the value belongs to the job above
    const isLabelValue = (j) => j > 0 && L[j - 1] && /[:;]\s*$/.test(L[j - 1]) && DUTY_LABEL_RE.test(L[j - 1]);
    const back = (a, stop) => { // header-like lines directly above a line, and whether a blank line (or the start) ends the run
      let n = 0, j = a - 1;
      while (j > stop && L[j] && n < maxLead + 1 && isHeaderLike(L[j]) && !isAnchor(L[j]) && !isLabelValue(j)) { n++; j--; }
      return [n, j <= stop || !L[j]];
    };
    const [firstLead] = back(anchors[0], -1);
    const globalLead = Math.min(firstLead, maxLead);
    const starts = [];
    let prev = -1;
    for (const a of anchors) {
      const [n, blankAbove] = back(a, prev);
      let lead = blankAbove ? Math.min(n, maxLead) : Math.min(n, globalLead);
      // When every job sits in its own paragraph, a paragraph start is the job start
      if (!blankAbove && prev >= 0) {
        const between = L.slice(prev + 1, a);
        const blank = between.lastIndexOf('');
        if (blank >= 0 && a - blank - 1 <= maxLead && between.slice(blank + 1).every((x) => isHeaderLike(x))) lead = a - (prev + 1 + blank) - 1;
      }
      starts.push(Math.max(a - lead, prev + 1));
      prev = a;
    }
    return starts.map((st, k) => L.slice(st, k + 1 < starts.length ? starts[k + 1] : L.length).filter(Boolean));
  }
  // A job with a single year: "Junior Executive - Sales  2026", "Creative Associate | MKCRD | 2025 | Remote"
  const ONE_YEAR_RE = new RegExp(`(?:\\s{2,}|\\s*\\|\\s*)(${YEAR})(?=\\s*(?:\\||$))`);
  // Tables: "Period | Organisation. Position: X. Address: ... | Country | Summary": keep the short start of each cell
  let orgPos = [];
  function tableRow(l) {
    orgPos = [];
    if ((l.match(/\|/g) || []).length < 2) return l;
    return l.split('|').map((c) => {
      c = c.trim();
      const pm = c.match(/\b(?:position|designation|post|title)\s*:\s*([^.;|]+?)(?:\.\s|\s{2,}|$)/i);
      let head = c.split(/\.\s+|\s{2,}/)[0];
      if (/^(?:position|designation|post|title)\s*:/i.test(head)) head = '';
      if (head.split(/\s+/).length > 10) head = head.split(/,\s+/)[0];
      if (head.split(/\s+/).length > 10) head = '';
      if (pm) { if (head) orgPos.push(`Organization: ${head.split(/,\s+/)[0]}`); orgPos.push(`Designation: ${pm[1].trim()}`); return '\u0000'; }
      return head;
    }).filter(Boolean).reduce((acc, c, k, all) => (all.includes('\u0000') ? (k === 0 ? [c] : acc) : acc.concat(c)), []).filter((c) => c !== '\u0000').slice(0, 3).join('  |  ');
  }
  function extractExperience(linesIn, notes) {
    const anchor = (l) => RANGE_RE.test(l) || SINCE_RE.test(l) || (ONE_YEAR_RE.test(l) && kwHits(l, TITLE_KW).length > 0 && !hasDegree(l) && !isSymbolBullet(l.replace(/^\s*[•●▪■►▶➢➤✓✔◆◇○◦\*·]\s*(?=.*\|)/, '')));
    const entries = [];
    const lines = [];
    const joined = [];
    // Names broken over lines: "Institute of Research, Innovation," + "Incubation and Commercialization (IRIIC)"; "Project Coordinator at" + "ACME"
    for (const l of linesIn) {
      // "(BYLC)" on its own line finishes the organisation name above it
      if (/^\(\s*[A-Z][A-Za-z&.]{1,10}\s*\)$/.test(l.trim())) {
        let k = joined.length - 1;
        while (k >= 0 && !joined[k].trim()) k--;
        if (k >= 0 && !anchor(l) && joined[k].trim().split(/\s+/).length <= 14 && !/\)\s*$/.test(joined[k])) { joined[k] = joined[k].replace(/\s+$/, '') + ' ' + l.trim(); continue; }
      }
      const prev = joined.length ? joined[joined.length - 1] : '';
      if (prev.trim() && l.trim() && /(?:,|\bat)\s*$/.test(prev) && prev.trim().split(/\s+/).length <= 8 && l.trim().split(/\s+/).length <= 8 && !anchor(l) && !anchor(prev) && !isSymbolBullet(l)) joined[joined.length - 1] = prev.replace(/\s+$/, '') + ' ' + l.trim();
      else {
        const pre = l.replace(new RegExp(`(${YEAR}|${PRESENT})(?=[A-Z][a-z])`, 'g'), '$1  ');
        // "Title | Organisation | Dhaka, Bangladesh  Oct 2025 - Sep 2026": the dates sit after the last cell; keep them
        const dm = (pre.match(/\|/g) || []).length >= 2 ? pre.match(RANGE_RE) || pre.match(SINCE_RE) : null;
        if (dm && dm.index > pre.lastIndexOf('|')) { const row = tableRow(pre.slice(0, dm.index).replace(/\s+$/, '')); joined.push(...orgPos, row + '  ' + dm[0]); }
        else { const row = tableRow(pre); joined.push(...orgPos, row); }
      }
    }
    for (const l of joined) {
      const t = norm(l);
      if (t && !RANGE_RE.test(t) && TOTAL_EXP_RE.test(t) && !/\b(?:officer|manager|assistant|ltd|limited)\b/i.test(t.replace(/\b(?:in|of|as|at)\b.*$/i, ''))) {
        if (notes && /total|year\s+of|experience/i.test(t) && !notes.some((n) => n.startsWith('The CV states'))) { const dy = t.match(/(\d{1,2}(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)\b/i); const mo = dy ? Math.round(parseFloat(dy[1]) * 12) : null; notes.push(`The CV states the total experience as: "${t}"${mo != null && /\./.test(dy[1]) ? ` (about ${ymText(mo)})` : ''}. The total shown is worked out from the job dates.`); }
        continue;
      }
      if (t && (isJobTableHeader(t) || (/\b(?:period|duration)\b/i.test(t) && /organi[sz]ation|employer|company/i.test(t) && !/\d/.test(t)))) continue;
      lines.push(l);
    }
    const kindOf = (t) => (isOrgAcronym(t) ? 'org' : classifyJobPart(t));
    const cleanOrg = (s) => stripTrailingLocation(s.replace(/\s*[·•]\s*[^·•]+$/, (m) => (isLocationOnly(m.replace(/[·•]/g, '')) ? '' : m))).replace(EMP_TYPE_RE, '').trim();
    // "Creative Director at Ignition Marketing Ltd (Full-time)", "Project Officer, Training, Manusher Jonno Foundation":
    // a job title, then the organisation, on one line. Returns [title, organisation] or null.
    const splitTitleOrg = (p, otherOrg) => {
      const q = p.replace(EMP_TYPE_RE, '').trim();
      let m = q.match(/^(.{2,70}?)\s+(?:at|@)\s+([A-Z(].{1,90})$/);
      if (m) {
        const [, a, b] = m;
        const aw = a.split(/\s+/).length;
        if (kindOf(b) !== 'title' && !isLocationOnly(b) && !/\d{3}/.test(a) && (kindOf(a) === 'title' || (aw <= 4 && /^[A-Z]/.test(a) && kindOf(a) !== 'org'))) return [a.trim(), cleanOrg(b)];
      }
      const c = q.split(/,\s+/);
      if (!otherOrg && c.length >= 2 && c.length <= 4 && kindOf(c[0]) === 'title' && !/\b(?:department|dept|division|unit|section|lab|team|wing|cell|desk|experience|production|communications?)\s*\)?$/i.test(c[c.length - 1])) {
        const last = c[c.length - 1];
        if (kindOf(last) !== 'title' && !isDept(last) && !isLocationOnly(last) && /^[A-Z]/.test(last) && last.split(/\s+/).length >= 2 && (kindOf(last) === 'org' || !c.slice(1, -1).some((x) => kindOf(x) === 'org'))) return [c.slice(0, -1).join(', '), cleanOrg(last)];
      }
      return null;
    };
    for (const block of segmentJobs(lines, anchor, 4)) {
      const e = { organisation: '', position: '', start: '', end: '', review: {} };
      // where each piece came from: its line, counted from the line with the dates (negative = above it)
      const parts = [], pipeAt = new Set(); let inDuties = false, anchorAt = null, orgRel = null, posRel = null, labelled = false;
      block.forEach((raw, i) => {
        let line = raw;
        if (!e.start) {
          let m = line.match(RANGE_RE);
          if (m) {
            e.start = normPeriodToken(m.groups.start); e.end = normPeriodToken(m.groups.end); anchorAt = i;
            line = line.slice(0, m.index) + '  ' + line.slice(m.index + m[0].length);
          } else if ((m = line.match(SINCE_RE))) {
            e.start = normPeriodToken(m.groups.start); e.end = 'Present'; anchorAt = i;
            line = line.slice(0, m.index) + '  ' + line.slice(m.index + m[0].length);
          } else if (anchor(line) && (m = line.match(ONE_YEAR_RE))) {
            e.start = m[1]; e.end = m[1]; anchorAt = i;
            line = line.slice(0, m.index) + '  ' + line.slice(m.index + m[0].length);
          }
          // "• Title | Organisation | 2021-2026": a bullet that carries the dates is the job line, not a duty
          if (anchorAt === i) line = line.replace(BULLET_RE, '').replace(/^\s*[•●▪■►▶➢➤✓✔◆◇○◦\-\*·]\s*/, '');
        }
        if (/\S\s*\|\s*\S/.test(raw)) pipeAt.add(i);
        if (DUTY_LABEL_RE.test(line)) { inDuties = true; return; }
        const om = line.match(ORG_LABEL_RE);
        if (om && !e.organisation) { e.organisation = cleanOrg(cleanFragment(om[1])); labelled = true; return; }
        const pm = line.match(POS_LABEL_RE);
        if (pm && !e.position) { e.position = cleanFragment(pm[1]); labelled = true; return; }
        const nl = norm(line);
        const longest = Math.max(...nl.split(/\s*\|\s*/).map((c) => c.split(' ').length));
        if (inDuties || (isSymbolBullet(raw) && anchorAt !== i) || isDutyLine(line) || longest > 12 || endsSentence(nl)) return;
        line = line.replace(/\b(?:duration|period|tenure|total)\s*[:;\-]?/gi, ' ');
        line = line.replace(new RegExp(`\\(?\\s*(?:about\\s+)?${DUR_SRC}(?:\\s*(?:and\\s*)?${DUR_SRC})?\\s*\\)?`, 'gi'), '  ');
        for (let piece of line.split(/\s{2,}|\t|\s\|\s|\|/)) {
          piece = cleanFragment(piece).replace(/\s+at$/i, '');
          if (EMAIL_RE.test(piece) || /https?:|www\.|linkedin/i.test(piece) || BD_MOBILE_RE.test(piece)) continue;
          if (/^[A-Z][\w &,/'’-]{3,45}:\s+\S+(?:\s+\S+){3,}/.test(piece)) continue; // "Campaign Management: Planned and ..." is a duty
          if (piece && /[A-Za-z]{2}/.test(piece) && !DUR_ONLY_RE.test(piece)) parts.push({ t: piece, i });
        }
      });
      const rel = (i) => (anchorAt == null ? null : i - anchorAt);
      const unknown = [];
      let lastTitle = false;
      const setOrg = (s, i) => { e.organisation = cleanOrg(s); orgRel = rel(i); };
      const setPos = (s, i) => { e.position = s; posRel = rel(i); };
      // "Title at Organisation" / "Title, Department, Organisation" on the job's own line (just above or on the date line)
      for (const { t: p, i } of parts) {
        if (e.organisation || e.position || anchorAt == null || i - anchorAt < -2 || i - anchorAt > 1) continue;
        const so = splitTitleOrg(p, parts.some((q) => q.t !== p && ((Math.abs(q.i - anchorAt) <= 2 && (kindOf(q.t) === 'org' || isOrgAcronym(q.t))) || (q.i - anchorAt >= -2 && q.i - anchorAt <= 0 && !isLocationOnly(q.t)))));
        if (so) { setPos(so[0], i); setOrg(so[1], i); e._split = p; }
      }
      // Whole pieces that are clearly an organisation or a title go first, so a part of another piece can't take their place
      for (const { t: p, i } of parts) {
        if (p === e._split) continue;
        const kind = kindOf(p);
        if (kind === 'org' && !e.organisation && !/,\s/.test(cleanOrg(p)) && kindOf(cleanOrg(p)) === 'org') setOrg(p, i);
        else if (kind === 'title' && !e.position && !/,\s|\s[-–—]\s/.test(p)) setPos(p, i);
      }
      for (const { t: p, i } of parts) {
        if (p === e.organisation || p === e.position || cleanOrg(p) === e.organisation || p === e._split) continue;
        const kind = kindOf(p);
        const sub = p.split(/\s+at\s+|\s[-–—]\s|,\s+|\s+in\s+(?=[A-Z])/).map((s) => s.trim()).filter(Boolean);
        const kinds = sub.length > 1 ? new Set(sub.map(kindOf)) : new Set();
        if (sub.length > 1 && ((kinds.has('org') && kinds.has('title')) || kind === null || kind === 'both' || (kinds.has('title') && sub.some(isDept)))) {
          let prevTitle = false;
          for (const s of sub) {
            // "Officer, Accounts" / "Manager - IT": the department belongs to the job title
            if (prevTitle && isDept(s)) { e.position += ', ' + s; continue; }
            const k = kindOf(s);
            prevTitle = false;
            if (k === 'org' && !e.organisation) setOrg(s, i);
            else if (k === 'title' && !e.position) { setPos(s, i); prevTitle = true; }
            else if (k === null && !isLocationOnly(s)) unknown.push({ t: s, i, whole: p });
          }
          continue;
        }
        if (lastTitle && isDept(p)) { e.position += ', ' + p; lastTitle = false; continue; }
        lastTitle = false;
        if (kind === 'org' && !e.organisation) setOrg(p, i);
        else if (kind === 'title' && !e.position) { setPos(p, i); lastTitle = true; }
        else if ((kind === null || kind === 'both') && !isLocationOnly(p)) unknown.push({ t: p, i, whole: p });
      }
      e._u = unknown.map((u) => ({ t: u.t, whole: u.whole, rel: rel(u.i) }));
      e._parts = parts.map(({ t, i }) => ({ t, rel: rel(i), kind: kindOf(t) }));
      e._orgRel = orgRel; e._posRel = posRel; e._labelled = labelled; e._pipe = [...pipeAt].map(rel);
      entries.push(e);
    }
    // Most CVs use one layout for every job (title line, then organisation line, then dates).
    // Learn it from the jobs where both were recognised, and read the other jobs the same way.
    const votes = new Map();
    for (const e of entries) if (e._orgRel != null && e._posRel != null && e._orgRel !== e._posRel) { const k = e._posRel + ',' + e._orgRel; votes.set(k, (votes.get(k) || 0) + 1); }
    let layout = null;
    if (votes.size) { const [[k, n]] = [...votes.entries()].sort((a, b) => b[1] - a[1]); const tot = [...votes.values()].reduce((a, b) => a + b, 0); if (n * 2 > tot) layout = k.split(',').map(Number); }
    for (const e of entries) {
      const unknown = e._u;
      if (layout && !e._labelled) {
        const [pRel, oRel] = layout;
        const at = (r) => e._parts.filter((u) => u.rel === r);
        const O = at(oRel), P = at(pRel);
        // The organisation line of this layout: use it when the organisation is missing or was read from the title line
        if (O.length === 1 && O[0].kind !== 'title' && !isLocationOnly(O[0].t) && (!e.organisation || (e._orgRel === pRel && !(P.length === 1 && P[0].kind === 'org')))) {
          e.organisation = cleanOrg(O[0].t);
          if (e._posRel === oRel) e.position = '';
        }
        // The title line of this layout: use it when the title is missing or was read from the organisation line
        if (P.length === 1 && P[0].kind !== 'org' && (!e.position || (e._posRel === oRel && !(O.length === 1 && O[0].kind === 'title')))) e.position = P[0].t;
        // "Intern, Communication, Information and Library Department": keep the whole title line, not just its first part
        if (P.length === 1 && e.position && P[0].t !== e.position && P[0].t.startsWith(e.position) && e.organisation && !P[0].t.includes(e.organisation) && P[0].kind !== 'org') e.position = P[0].t;
        const used = new Set([norm(e.organisation), norm(e.position)]);
        for (let k = unknown.length - 1; k >= 0; k--) if (used.has(norm(cleanOrg(unknown[k].whole))) || used.has(norm(unknown[k].whole))) unknown.splice(k, 1);
      }
      // "Title" on one line and the organisation on the very next line, before the dates
      if (!e.organisation && e.position && e._posRel != null) {
        const c = unknown.filter((u) => u.rel === e._posRel + 1 && u.rel <= 0 && !isLocationOnly(u.whole));
        if (c.length === 1 && unknown.filter((u) => u.rel === c[0].rel).length === 1) { e.organisation = cleanOrg(c[0].whole); unknown.splice(unknown.indexOf(c[0]), 1); }
      }
      // "Business Development Executive | Toilo | Dhaka, Bangladesh": the one other cell beside the title is the organisation
      if (!e.organisation && e.position && e._posRel != null && e._pipe.includes(e._posRel)) {
        const c = unknown.filter((u) => u.rel === e._posRel && !isLocationOnly(u.whole) && u.t === u.whole);
        if (c.length === 1 && c[0].t.split(/\s+/).length <= 8) { e.organisation = cleanOrg(c[0].t); unknown.splice(unknown.indexOf(c[0]), 1); }
      }
      if (e.position) { const np = e.position.replace(EMP_TYPE_RE, '').trim(); if (np && (np.match(/\(/g) || []).length === (np.match(/\)/g) || []).length) e.position = np; }
      // Common layout: "Company  [dates]" then the role on its own line (e.g. "Customer Support").
      // Only when it really reads like a role: short, no digits, not an all-caps name, not a department alone.
      if (e.organisation && !e.position && unknown.length) {
        const u = unknown[0].t;
        if (u.split(/\s+/).length >= 2 && u.split(/\s+/).length <= 6 && !/\d/.test(u) && !isOrgAcronym(u) && u !== u.toUpperCase()) e.position = u;
        else e.review.position = review(u, 'Could not confirm this is the job title. Please check.');
      }
      if (!e.organisation) {
        e.review.organisation = unknown.length
          ? review(unknown[0].t, 'Could not confirm this is the organisation name. Please check.')
          : review('', 'The organisation name for this job could not be found.');
      }
      if (!e.start && !e.end) e.review.timeline = review('', 'No dates were found for this job.');
      if (e.position && hasDegree(e.position) && !kwHits(e.position, TITLE_KW).length) e._drop = true; // a degree, not a job
      delete e._u; delete e._parts; delete e._orgRel; delete e._posRel; delete e._labelled; delete e._split; delete e._pipe;
    }
    return entries.filter((e) => !e._drop);
  }

  // ---------------------------------------------------------------- education
  function fmtResult(kind, g) {
    // User rule 2026-12-28: the scale ("out of 4.00") is not written.
    if (kind === 'gpa') return `${g[1].toUpperCase()} ${g[2]}`;
    if (kind === 'ratio') return `${g[2].startsWith('4') ? 'CGPA' : 'GPA'} ${g[1]}`;
    if (kind === 'res') return `GPA ${g[1]}`;
    if (kind === 'div') { const w = { '1st': 'First', '2nd': 'Second', '3rd': 'Third' }[g[1].toLowerCase()] || (g[1][0].toUpperCase() + g[1].slice(1).toLowerCase()); return `${w} ${g[2][0].toUpperCase()}${g[2].slice(1).toLowerCase()}`; }
    if (kind === 'grade') return `Grade ${g[1]}`;
    if (kind === 'pct') return `${g[1]}%`;
    return g[1][0].toUpperCase() + g[1].slice(1).toLowerCase();
  }
  // A cell that is only a field label ("Name of Institution", "Board/ University"), with its value in the next cell.
  const EDU_LABEL_ONLY_RE = /^\s*(?:exam(?:ination)?\s*title|degree|name\s+of\s+(?:the\s+)?(?:institution|institute|school|college)|institution|institute|board\W*\s*university|university\W*\s*board|board|university|result|grade|c?gpa|passing\s+year|year\s+of\s+passing|group|major|subject|concentration(?:\/major)?|department|session|duration)\s*[:;\-]?\s*$/i;
  // The major / group / subject written inside the degree name: "BSS in Economics", "HSC (Science)",
  // "Higher Secondary Certificate - Science", "BBA (Marketing, Minor: HRM)". An abbreviation in brackets
  // ("Bachelor of Business Administration (BBA)", "(Hons.)") stays part of the degree.
  function splitMajor(degree, institution) {
    let d = (degree || '').replace(/\(\s*(?:passing\s+year|year\s+of\s+passing|year|result|session)\b[^()]*\)/gi, ' ').replace(/\(\s*s\s*\)/gi, '').replace(/\s+(?:passing\s+year|year\s+of\s+passing)\s*$/i, '').replace(/\s+/g, ' ').replace(/[\s,;:—–-]+$/, '').trim();
    let inst = institution || '', major = '';
    const isAbbr = (x) => /^(?:[A-Z][A-Za-z]{0,3}\.?\s*){1,6}$/.test(x.trim()) && x.replace(/[^A-Za-z]/g, '').length <= 7 && !GROUP_WORDS.has(x.trim().toLowerCase()) || /^(?:hons?\.?|honou?rs|pass(?:\s+course)?)$/i.test(x.trim());
    // "(..., Major: Water Resources Engineering)"
    let m = d.match(/\bmajor(?:ing)?\s*(?:in|:)\s*([^,;()]+)/i);
    if (m) major = m[1].trim();
    // bracketed parts that are not abbreviations
    const br = [...d.matchAll(/\(([^()]*)\)/g)].map((x) => x[1].trim()).filter((x) => x && !isAbbr(x));
    m = d.match(/^(.*?\S)\s+in\s+(.+)$/i);
    if (m && hasDegree(m[1])) { d = m[1].trim(); if (!major) major = m[2].replace(/^\((.*)\)$/, '$1').trim(); }
    else if ((m = d.match(/^(.*?\S)\s+[-–—]\s+(.+)$/)) && hasDegree(m[1]) && !hasDegree(m[2])) { d = m[1].trim(); if (!major) major = m[2].trim(); }
    else if ((m = d.match(/^(.*\S)\s+(science|arts|commerce|humanities|business studies|vocational)$/i)) && hasDegree(m[1]) && /\b(?:s\.?\s?s\.?\s?c|h\.?\s?s\.?\s?c|j\.?s\.?c|dakhil|alim|certificate|secondary|o\s*levels?|a\s*levels?)\.?$/i.test(m[1])) { d = m[1].trim(); if (!major) major = m[2]; }
    else if (br.length && hasDegree(d.replace(/\([^()]*\)/g, ' '))) {
      if (!major) major = br.join(', ');
      for (const b of br) d = d.replace(`(${b})`, ' ');
    }
    d = d.replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').replace(/[\s,;:—–-]+$/, '').trim();
    major = major.replace(/\s+/g, ' ').replace(/^[\s,;:—–-]+|[\s,;:—–-]+$/g, '').trim();
    // "Business Studies — Ideal Commerce College": the group was written in front of the institution
    if ((m = inst.match(/^(.{3,40}?)\s+[—–-]\s+(.+)$/)) && GROUP_WORDS.has(m[1].toLowerCase())) { if (!major) major = m[1]; inst = m[2]; }
    inst = inst.replace(/\s*[—–-]\s*in both$/i, '');
    return { degree: d || degree, major, institution: inst };
  }
  function extractEducation(lines) {
    const isHeaderRow = (l) => {
      const toks = (l.toLowerCase().match(/[a-z][a-z.]*/g) || []).map((t) => stripChars(t, '.'));
      return toks.length > 0 && !/\d/.test(l) && toks.every((t) => EDU_HEADER_TOKENS.has(stripChars(t, '.()')));
    };
    const clean = lines.filter((l) => l.trim() && !isHeaderRow(l));
    const head = lines.find((l) => isHeaderRow(l) && /\b(c?gpa|result)\b/i.test(l)) || '';
    const gpaColumn = head ? ((/\bcgpa\b/i.test(head) && !/(?<!c)gpa/i.test(head)) ? 'CGPA' : 'GPA') : '';
    const entries = [];
    const labelRx = /^\s*(exam(?:ination)?\s*title|exam|degree|level\s+of\s+education|qualification|institute|institution|university|school|college|name\s+of\s+institution|result|grade|c?gpa|passing\s+year|pas\.?\s*year|year|duration|board|group|major|subject|concentration(?:\/major)?|department|session|achievement)(?:\s*[:;\-]|\s{2,})\s*/i;
    // Degree names used as sub-headings ("Bachelor of Business Administration (BBA):") with a paragraph under
    // each that names the degree again: only the sub-headings start a new entry.
    const subHead = (l) => hasDegree(l) && /:\s*$/.test(l);
    const anchor = clean.filter(subHead).length >= 2 ? subHead : hasDegree;
    for (const block of segment(clean, anchor, 2)) {
      const e = { degree: '', institution: '', result: '', start: '', end: '', review: {} };
      const joined = block.join(' | ');
      const m = joined.match(RANGE_RE);
      if (m) {
        e.start = normPeriodToken(m.groups.start); e.end = normPeriodToken(m.groups.end);
        // "Passed in 2016 (Session 2012-2013)": the session is the start; the passing year is the end
        const pw = joined.match(new RegExp(`passed(?:\\s+in)?\\s*[:;\\-]?\\s*(${YEAR})`, 'i'));
        if (pw && /session/i.test(joined)) e.end = pw[1];
      }
      else {
        const pm = joined.match(new RegExp(`(?:passing\\s+year|year\\s+of\\s+passing|pas\\.?\\s*year|passed(?:\\s+in)?|year)\\s*[:;\\-]?\\s*(${YEAR})`, 'i'));
        if (pm) e.end = pm[1];
        else {
          const sm = joined.match(new RegExp(`session\\s*[:;\\-]?\\s*(${YEAR})\\s*[-–/]\\s*(\\d{2,4})`, 'i'));
          const years = uniq([...joined.matchAll(YEAR_G())].map((x) => x[1]));
          if (sm) { e.start = sm[1]; const rest = years.filter((y) => y !== sm[1]); if (rest.length === 1) e.end = rest[0]; }
          else if (years.length === 1) e.end = years[0];
          else if (years.length > 1) { const mx = years.slice().sort().pop(); e.review.year = review(mx, `Several years appear (${years.join(', ')}); suggested the latest as the passing year.`); }
        }
      }
      let resultSpan = null;
      for (const [kind, rx] of RESULT_RES) {
        const rm = joined.match(rx);
        if (rm) { resultSpan = rm[0]; e.result = fmtResult(kind, rm); break; }
      }
      if (!e.result && gpaColumn) {
        // Table with a GPA/CGPA column: a bare "3.50" in the row is the result.
        const rm = joined.match(/(?<![\d.])([1-5]\.\d{1,2})(?![\d.])/);
        if (rm) { resultSpan = rm[0]; e.result = `${gpaColumn} ${rm[1]}`; }
      }
      const cells = [];
      for (const line of block) {
        for (let c of line.split(/\s{2,}|\t|\s*\|\s*/)) {
          c = norm(c);
          if (!c) continue;
          // "MBA, Management Information Systems": the part after the comma is the major, not a new cell
          const cm = c.match(/^([^,]{2,40}),\s*([A-Z][A-Za-z&\s]{3,60})$/);
          if (cm && hasDegree(cm[1]) && !hasDegree(cm[2]) && !INST_KW.test(cm[2]) && !BOARD_RE.test(cm[2]) && !isLocationOnly(cm[2]) && !GROUP_WORDS.has(cm[2].trim().toLowerCase())) { cells.push(`${cm[1].trim()} in ${cm[2].trim()}`); continue; }
          if (hasDegree(c) && (instOutsideDegree(c) || YEAR_RE.test(c) || c.includes(','))) {
            cells.push(...c.split(new RegExp(`,\\s*|\\s+from\\s+|\\s+at\\s+|\\s[-–]\\s|\\(\\s*(?=${YEAR})`)).filter((s) => s.trim()));
          } else cells.push(c);
        }
      }
      // "Subject" and "Economics" in separate cells -> "Subject: Economics"
      const isLabelOnly = (x) => EDU_LABEL_ONLY_RE.test(x);
      const merged = [];
      for (let k = 0; k < cells.length; k++) {
        if (isLabelOnly(cells[k]) && k + 1 < cells.length && !isLabelOnly(cells[k + 1])) { merged.push(stripChars(cells[k], ' :;-') + ': ' + cells[k + 1]); k++; continue; }
        merged.push(cells[k]);
      }
      const unknown = []; let group = '', board = '';
      for (const c of merged) {
        if (isLabelOnly(c)) continue;
        const lab = c.match(labelRx);
        const label = lab ? lab[1].toLowerCase() : '';
        let val = cleanFragment(lab ? c.slice(lab[0].length) : c);
        if (resultSpan && val.includes(resultSpan)) val = cleanFragment(val.replace(resultSpan, ' '));
        const v = cleanFragment(val.replace(RANGE_G(), ' ').replace(YEAR_G(), ' '));
        if (!v || !/[A-Za-z]/.test(v)) continue;
        const st = (...p) => p.some((x) => label.startsWith(x));
        if (st('result', 'grade', 'gpa', 'cgpa', 'passing', 'pas', 'year', 'duration', 'achievement', 'session')) continue;
        if (st('board') || (BOARD_RE.test(v) && !INST_KW.test(v))) { board = board || v; continue; }
        if (st('group', 'major', 'subject', 'concentration', 'department')) { group = group || v; continue; }
        if (st('exam', 'degree', 'level', 'qualification') || (hasDegree(v) && !instOutsideDegree(v))) { if (!e.degree) e.degree = v; continue; }
        if (st('institut', 'universit', 'school', 'college', 'name of') || INST_KW.test(v)) { if (!e.institution) e.institution = v.includes(',') ? stripTrailingLocation(v) : v; continue; }
        if (GROUP_WORDS.has(v.toLowerCase()) || /^(?:\d+\s*years?|\d+)$/i.test(v)) { if (GROUP_WORDS.has(v.toLowerCase())) group = group || v; continue; }
        if (isLocationOnly(v) || v.split(' ').length > 14) continue;
        unknown.push(v);
      }
      e.major = '';
      Object.assign(e, splitMajor(e.degree, e.institution));
      if (group && !e.degree.toLowerCase().includes(group.toLowerCase()) && !e.major.toLowerCase().includes(group.toLowerCase())) e.major = e.major ? `${e.major} (${group})` : group;
      if (!e.institution && board) e.institution = board;
      if (!e.institution) {
        e.review.institution = unknown.length
          ? review(unknown[0], 'Could not confirm this is the institution name. Please check.')
          : review('', 'No institution name was found for this qualification.');
      }
      if (e.degree) entries.push(e);
    }
    return entries;
  }

  // ---------------------------------------------------------------- main
  function extract(text, context) {
    context = context || {};
    text = normalizeBangla(fixOcrDegrees(text.replace(/\u2019/g, "'")));
    const lines = [];
    for (const raw of joinLoneLabels(text.split('\n'))) {
      const l = raw.replace(/\s+$/, '');
      const prev = lines[lines.length - 1];
      // "STATE UNIVERSITY OF" + "BANGLADESH (2022-2023)" is one name broken over two lines
      if (prev && /\b(of|and|&|for|the)$/i.test(prev.trim()) && !/(^|curriculum|vitae|resume|résumé|cv|bio-?data|profile)\s*of$/i.test(prev.trim()) && l.trim() && l.trim().split(/\s+/).length <= 8 && !classifyHeading(l)[0]) lines[lines.length - 1] = prev + ' ' + l.trim();
      else if (l.trim().startsWith(':') && lines.length) {
        // "Name of the company" on one line, ": ACME Ltd" on the next
        let k = lines.length - 1;
        while (k >= 0 && !lines[k].trim()) k--;
        if (k >= 0 && !lines[k].includes(':') && lines[k].trim().split(/\s+/).length <= 6) lines[k] = lines[k].replace(/\s+$/, '') + ' ' + l.trim();
        else lines.push(l);
      } else lines.push(l);
    }
    const [sections, found] = splitSections(lines);
    const nonempty = lines.filter((l) => l.trim());
    const F = {};
    const [own, refs] = ownContactLines(lines);
    F.email = extractEmail(own.join('\n'), refs.join('\n'));
    F.phone = extractPhone(own, refs, context.method === 'ocr' || context.method === 'mixed');
    F.name = extractName(own, own.filter((l) => l.trim()), F.email);
    let permSrc, permKind;
    [F.address, permSrc, permKind] = extractAddressAll(lines);
    F.nid = extractNid(lines);
    [F.dob, F.age] = extractDobAge(lines);
    F.father = extractFather(lines);
    F.skills = { value: found.has('skills') ? extractSkills(sections.skills) : [] };
    // District and thana/upazila of the permanent address
    const place = permSrc ? PLACES.findPlace(permSrc) : { district: { value: '' }, upazila: { value: '' }, thana: { value: '' } };
    if (permKind === 'present' || permKind === 'unsure') {
      for (const k of Object.keys(place)) {
        const v = place[k].value || place[k].suggestion;
        if (v) place[k] = { value: '', suggestion: v, reason: permKind === 'present' ? 'Only a present address was found, not a permanent one. This is from the present address.' : 'Taken from an address that still needs your confirmation.' };
      }
    }
    F.district = place.district; F.upazila = place.upazila; F.thana = place.thana || { value: '' };
    const res = { fields: F, experience: [], education: [], training: [], sectionReview: {}, notes: [] };
    if (found.has('training')) {
      res.training = extractTraining(sections.training);
      const body = sections.training.filter((l) => l.trim()).join('\n').trim();
      if (!res.training.length && body) res.sectionReview.training = review(body.slice(0, 2000), 'A training section was found but the trainings could not be read automatically. Please enter them by hand.');
    }
    if (found.has('experience')) {
      res.experience = extractExperience(sections.experience, res.notes);
      const body = sections.experience.filter((l) => l.trim()).join('\n').trim();
      if (!res.experience.length && body) res.sectionReview.experience = review(body.slice(0, 2000), 'A work experience section was found but the jobs could not be read automatically. Please enter them by hand.');
    }
    if (found.has('education')) {
      res.education = extractEducation(sections.education);
      const body = sections.education.filter((l) => l.trim()).join('\n').trim();
      if (!res.education.length && body) res.sectionReview.education = review(body.slice(0, 2000), 'An education section was found but the degrees could not be read automatically. Please enter them by hand.');
    } else {
      const pool = sections.header.concat(sections.other).filter((l) => hasDegree(l) && (INST_KW.test(l) || YEAR_RE.test(l)));
      const edu = extractEducation(pool);
      for (const e of edu) { e.review.degree = review(e.degree, 'No education heading was found. This line looks like a qualification; please confirm.'); e.degree = ''; }
      res.education = edu;
    }
    // ----- quality flags
    if (BANGLA_RE.test(text)) res.notes.push('Part of this CV is written in Bangla. Bangla text is not read into the fields; check the original for anything missing.');
    for (const key of ['name', 'father', 'address']) {
      const v = F[key].value || F[key].suggestion || '';
      if (v && BANGLA_RE.test(v)) F[key] = { value: '', suggestion: stripChars(v, ' ।|'), reason: 'Written in Bangla and read by OCR. Please check the spelling against the original, or type it in English.' };
    }
    const nameV = F.name.value || '';
    if (nameV && nameV.split(/\s+/).length === 1 && nameV.length >= 12) F.name = { value: '', suggestion: nameV, reason: 'The name looks run together (no spaces). Please add the spaces.' };
    for (const e of res.experience) {
      const pos = e.position || '';
      if (pos && (/^(?:no|none|n\/?a|nil|-+|yes)$/i.test(stripChars(pos.trim(), ' .')) || /^\W*\d+(?:\.\d+)?\s*(?:years?|yrs?|months?)?\W*$/i.test(pos))) {
        e.review.position = review('', `The job title reads '${pos}', which is not a job title.`);
        e.position = '';
      }
    }
    const conf = context.ocrConfidence;
    if ((context.method === 'ocr' || context.method === 'mixed') && conf != null && conf < 70) {
      for (const item of Object.values(F)) {
        if (Array.isArray(item.value) ? item.value.length : item.value) { item.suggestion = item.value; item.value = ''; item.reason = `Read from a scanned image with low clarity (${Math.round(conf)}% confidence). Please check the spelling against the original.`; }
      }
      res.notes.push(`Scanned with low OCR confidence (${Math.round(conf)}%). Check details against the original file.`);
    } else if (context.method === 'ocr' || context.method === 'mixed') {
      res.notes.push('Read from a scanned image. Scans have more reading mistakes than typed PDFs, so double-check the name, phone numbers and email against the original.');
    }
    return res;
  }

  const monthIndex = (tok, end) => { const a = ym(tok, end); return a ? a[0] * 12 + a[1] - 1 : null; };
  const api = { extract, parseDob, normPeriodToken, ymText, jobMonths, totalMonths, ageYm, splitMajor, monthIndex };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CVRules = api;
})(typeof self !== 'undefined' ? self : this);
