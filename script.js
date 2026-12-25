'use strict';
/* 269 Code Explainer UI - local pattern-based analyser, not a cloud LLM
   and not a compiler. It matches text patterns line by line and cannot
   know intent, correctness, or program output. */
var STORAGE_KEY = 'tousi269_history_v1';

var SAMPLE_JS = [
  'function totalPrice(items, taxRate) {',
  '  let total = 0;',
  '  for (let i = 0; i < items.length; i++) {',
  '    if (items[i].price > 100) {',
  '      total += items[i].price * 0.9;',
  '    } else {',
  '      total += items[i].price;',
  '    }',
  '  }',
  '  const tax = total * taxRate;',
  '  return total + tax;',
  '}',
  'console.log(totalPrice([{price: 50}, {price: 200}], 0.18));'
].join('\n');

var SAMPLE_PY = [
  'def average_marks(marks):',
  '    total = 0',
  '    for mark in marks:',
  '        if mark >= 40:',
  '            total += mark',
  '        else:',
  '            print("failed subject")',
  '    count = len(marks)',
  '    return total / count',
  '',
  'result = average_marks([72, 35, 88])',
  'print(result)'
].join('\n');

function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}

function detectLanguage(code){
  var py=0, js=0;
  if (/^\s*def\s+\w+\s*\(/m.test(code)) py+=3;
  if (/^\s*(elif|except)\b/m.test(code)) py+=2;
  if (/\bprint\s*\(/.test(code)) py+=2;
  if (/\b(True|False|None|self)\b/.test(code)) py+=2;
  if (/^\s*(from\s+\w+\s+import|import\s+\w+)\s*$/m.test(code)) py+=1;
  if (/\bfunction\s+\w+\s*\(/.test(code)) js+=3;
  if (/\b(const|let|var)\s+\w+/.test(code)) js+=2;
  if (/console\.log\s*\(/.test(code)) js+=3;
  if (/=>/.test(code)) js+=2;
  if (/===|!==/.test(code)) js+=2;
  if (/\b(null|undefined)\b/.test(code)) js+=1;
  return { language: py>js ? 'python' : 'javascript', pythonScore:py, javascriptScore:js };
}

/* Remove string contents and trailing comments so keywords inside them
   do not trigger patterns. This is approximate, not a real lexer. */
function stripLine(line, lang){
  var out='', quote=null;
  for (var i=0;i<line.length;i++){
    var ch=line[i];
    if (quote){
      if (ch==='\\') { i++; continue; }
      if (ch===quote) quote=null;
      continue;
    }
    if (ch==='"' || ch==="'" || ch==='`'){ quote=ch; out+='""'; continue; }
    if (lang==='javascript' && ch==='/' && line[i+1]==='/') break;
    if (lang==='python' && ch==='#') break;
    out+=ch;
  }
  return out;
}

function classify(rawTrim, code, lang){
  var m;
  /* "} else {" and "} catch (e) {" close one block and open another */
  code = code.replace(/^\}\s+(?=(else|catch|finally|while)\b)/, '');
  if (/^(\/\/|#|\/\*|\*)/.test(rawTrim))
    return { type:'Comment', text:'A comment for human readers. It does not run.' };
  if (/^(import\s|from\s+\w+\s+import\s)/.test(code) || /\brequire\s*\(/.test(code))
    return { type:'Import', text:'Brings in code from another module or library so its names can be used here.' };
  m = code.match(/^class\s+([A-Za-z_$][\w$]*)/);
  if (m) return { type:'Class', name:m[1], text:'Defines a class named '+m[1]+', a blueprint for creating objects with shared data and behaviour.' };
  m = code.match(/^def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/) ||
      code.match(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/) ||
      code.match(/^(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(([^)]*)\)\s*=>/) ||
      code.match(/^(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?function\s*\(([^)]*)\)/);
  if (m){
    var params=m[2].trim() ? m[2].split(',').map(function(p){return p.trim();}).filter(Boolean) : [];
    return { type:'Function', name:m[1], params:params,
      text:'Defines a function named '+m[1]+' taking '+(params.length?params.length+' parameter(s): '+params.join(', '):'no parameters')+'. The indented or braced lines after it are its body, which runs only when the function is called.' };
  }
  if (/^(for|while)\b/.test(code) || /\.(forEach|map|filter|reduce)\s*\(/.test(code)){
    var kind = /^while\b/.test(code) ? 'while loop, which repeats while its condition stays true'
      : /\.(forEach|map|filter|reduce)\s*\(/.test(code) ? 'iteration over a collection using a built-in method'
      : 'for loop, which repeats over a range or collection';
    return { type:'Loop', text:'Starts a '+kind+'. The block under it runs once per iteration.' };
  }
  if (/^(if|elif|else\s+if)\b/.test(code))
    return { type:'Conditional', text:'A branch: the block under it runs only if this condition is true.' };
  if (/^else\b/.test(code))
    return { type:'Conditional', text:'The fallback branch: runs when the condition above it was false.' };
  if (/^(switch|case|default)\b/.test(code))
    return { type:'Conditional', text:'Part of a switch statement that picks a branch by matching a value.' };
  if (/^return\b/.test(code)){
    var value=code.replace(/^return\b/,'').replace(/;$/,'').trim();
    return { type:'Return', text: value ? 'Ends the current function and sends back the value: '+value+'.'
      : 'Ends the current function early, sending back no value.' };
  }
  if (/^(try|catch|except|finally)\b/.test(code))
    return { type:'Error handling', text:'Part of a try block structure that catches errors instead of crashing the program.' };
  if (/^(break|continue)\b/.test(code))
    return { type:'Loop control', text: /^break/.test(code) ? 'Stops the surrounding loop immediately.' : 'Skips the rest of this iteration and moves to the next one.' };
  if (/^(console\.log|print)\s*\(/.test(code))
    return { type:'Output', text:'Prints a value to the console, usually for the user or for debugging.' };
  m = code.match(/^(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?:=\s*(.+?))?;?$/);
  if (m) return { type:'Variable', name:m[1], text:'Declares a variable named '+m[1]+(m[2]?' and gives it the starting value: '+m[2].replace(/;$/,''):'')+'.' };
  m = code.match(/^([A-Za-z_][\w.[\]]*)\s*(\+=|-=|\*=|\/=|=)\s*(.+)$/);
  if (m && m[2]!=='=' || (m && !/==|<=|>=|!=/.test(code.slice(0, code.indexOf('=')+2)))){
    var base=m[1].split(/[.[]/)[0];
    return { type:'Variable', name:base, text: m[2]==='='
      ? 'Assigns a value to '+m[1]+': '+m[3].replace(/;$/,'')+'.'
      : 'Updates '+m[1]+' using '+m[2]+', combining its current value with: '+m[3].replace(/;$/,'')+'.' };
  }
  m = code.match(/^([A-Za-z_$][\w$.]*)\s*\(/);
  if (m) return { type:'Function call', name:m[1], text:'Calls the function '+m[1]+' with the arguments in brackets and uses whatever it does or returns.' };
  if (/^[}\])]+;?$/.test(code))
    return { type:'Block end', text:'Closes the block opened above (function, loop or branch).' };
  if (/\?[^:]+\s*:/.test(code))
    return { type:'Conditional', text:'Contains a ternary expression: value-if-true ? ... : value-if-false.' };
  return { type:'Other', text:'Not matched by the built-in patterns. It may be an expression, a data literal, or syntax this analyser does not understand.' };
}

var UNSUPPORTED = [
  { re:/\beval\s*\(|\bexec\s*\(/, label:'eval/exec runs code from a string; this analyser cannot see inside it, and it is a security risk with untrusted input.' },
  { re:/\basync\b|\bawait\b/, label:'async/await: timing and ordering of asynchronous code are not modelled here.' },
  { re:/\blambda\b/, label:'lambda: anonymous Python function; its body is not explained separately.' },
  { re:/^\s*@\w+/, label:'decorator: it wraps the definition below it in ways this analyser cannot follow.' },
  { re:/\[.+\bfor\b.+\bin\b.+\]/, label:'list comprehension: a loop hidden inside brackets; loop counts may understate it.' },
  { re:/\byield\b/, label:'yield: generator function; values are produced lazily, which is not modelled here.' },
  { re:/^\s*with\b/, label:'with statement: resource setup and cleanup around the block are not explained.' },
  { re:/\bclass\s+\w+\s*\(/, label:'class inheritance: behaviour inherited from the parent class is not visible in this code.' }
];

function analyzeCode(code, langChoice){
  var rawLines=String(code||'').split('\n');
  var detected=detectLanguage(code);
  var lang=(langChoice==='javascript'||langChoice==='python') ? langChoice : detected.language;
  var counts={ lines:0, functions:0, loops:0, conditionals:0, variables:0, returns:0, calls:0, classes:0, other:0 };
  var functionNames=[], variableNames={}, callNames=[], lines=[], warnings=[];
  var braceDepth=0, loopStack=[], maxLoopNesting=0, maxDepth=0;

  rawLines.forEach(function(raw, idx){
    var rawTrim=raw.trim();
    if (!rawTrim) return;
    counts.lines+=1;
    var stripped=stripLine(raw, lang).trim();
    var indent=(raw.match(/^[\t ]*/)[0].replace(/\t/g,'    ').length);
    var level = lang==='python' ? Math.floor(indent/4) : braceDepth;
    maxDepth=Math.max(maxDepth, level);
    while (loopStack.length && loopStack[loopStack.length-1]>=level) loopStack.pop();

    var info=classify(rawTrim, stripped, lang);
    if (info.type==='Function'){ counts.functions+=1; functionNames.push(info.name); }
    else if (info.type==='Loop'){ counts.loops+=1; loopStack.push(level); maxLoopNesting=Math.max(maxLoopNesting, loopStack.length); }
    else if (info.type==='Conditional') counts.conditionals+=1;
    else if (info.type==='Variable'){ if(!variableNames[info.name]){ variableNames[info.name]=true; counts.variables+=1; } }
    else if (info.type==='Return') counts.returns+=1;
    else if (info.type==='Function call'){ counts.calls+=1; callNames.push(info.name); }
    else if (info.type==='Class') counts.classes+=1;
    else if (info.type==='Other') counts.other+=1;

    UNSUPPORTED.forEach(function(u){
      if (u.re.test(stripped) || u.re.test(rawTrim))
        warnings.push({ line:idx+1, text:u.label });
    });
    lines.push({ number:idx+1, code:rawTrim, type:info.type, explanation:info.text, level:level });
    if (lang==='javascript'){
      var opens=(stripped.match(/\{/g)||[]).length, closes=(stripped.match(/\}/g)||[]).length;
      braceDepth=Math.max(0, braceDepth+opens-closes);
    }
  });

  var recursive=functionNames.filter(function(name){
    var re=new RegExp('\\b'+name.replace(/[$]/g,'\\$')+'\\s*\\(');
    var hits=0;
    rawLines.forEach(function(raw){
      var s=stripLine(raw, lang);
      if (re.test(s) && !/^\s*(def|function)\s+/.test(s) &&
          !new RegExp('^\\s*(const|let|var)\\s+'+name+'\\s*=').test(s)) hits+=1;
    });
    return hits>0;
  });

  var notes=[];
  if (counts.loops===0) notes.push('No loops detected. Apart from whatever the called functions do internally, this code runs straight through once, roughly O(1) per call.');
  else if (maxLoopNesting===1) notes.push('Single-level loops only. If a loop walks over n input items, expect roughly O(n) work.');
  else if (maxLoopNesting===2) notes.push('Loops nested 2 deep detected. If both loops grow with the input size n, work grows roughly like O(n squared), which gets slow quickly on large inputs.');
  else notes.push('Loops nested '+maxLoopNesting+' deep detected. If every level grows with the input size n, work grows roughly like O(n to the power '+maxLoopNesting+'), a common cause of timeouts.');
  if (counts.conditionals) notes.push(counts.conditionals+' conditional branch(es) detected. Each branch is a different path through the code, so testing should cover both the true and false side of each important condition.');
  if (counts.functions) notes.push(counts.functions+' function(s) defined: '+functionNames.join(', ')+'. Functions keep logic reusable, but this analyser cannot check that they are called with the right arguments.');
  if (recursive.length) notes.push('Possible recursion: '+recursive.join(', ')+' appears to call itself. Recursion needs a base case that stops it, or the call stack will overflow.');
  if (counts.returns===0 && counts.functions>0) notes.push('No return statement found inside the defined function(s). They may only cause side effects such as printing, or a return may be missing by mistake.');
  if (counts.other) notes.push(counts.other+' line(s) matched no pattern and are labelled Other. They may be data literals, chained expressions, or syntax outside this analyser. Read those lines manually.');
  notes.push('Maximum nesting depth estimated at '+maxDepth+' level(s) from '+(lang==='python'?'indentation':'brace depth')+'. Deep nesting usually means the code is harder to test and change.');

  return { language:lang, detected:detected, counts:counts, lines:lines, notes:notes,
           warnings:warnings, functionNames:functionNames,
           variableNames:Object.keys(variableNames), maxLoopNesting:maxLoopNesting,
           maxDepth:maxDepth, recursive:recursive };
}

function storageGet(){ try{ var raw=localStorage.getItem(STORAGE_KEY); var v=raw?JSON.parse(raw):[]; return Array.isArray(v)?v:[]; }catch(e){ return []; } }
function storageSet(v){ try{ localStorage.setItem(STORAGE_KEY,JSON.stringify(v)); return true; }catch(e){ return false; } }
function byId(id){ return document.getElementById(id); }
var historyItems=storageGet();

function renderResult(result){
  byId('resultCard').hidden=false; byId('linesCard').hidden=false;
  byId('detectedNote').textContent='Language used: '+(result.language==='python'?'Python':'JavaScript')+
    ' (auto-detect scores: Python '+result.detected.pythonScore+', JavaScript '+result.detected.javascriptScore+').'+
    (result.functionNames.length?' Functions: '+result.functionNames.join(', ')+'.':'')+
    (result.variableNames.length?' Variables: '+result.variableNames.join(', ')+'.':'');
  var c=result.counts;
  byId('stats').innerHTML=
    '<div class="stat"><b>'+c.lines+'</b><span>Non-empty lines</span></div>'+
    '<div class="stat"><b>'+c.functions+'</b><span>Functions</span></div>'+
    '<div class="stat"><b>'+c.loops+'</b><span>Loops (max nesting '+result.maxLoopNesting+')</span></div>'+
    '<div class="stat"><b>'+c.conditionals+'</b><span>Conditionals</span></div>'+
    '<div class="stat"><b>'+c.variables+'</b><span>Variables</span></div>'+
    '<div class="stat"><b>'+c.returns+'</b><span>Returns</span></div>'+
    '<div class="stat"><b>'+c.calls+'</b><span>Function calls</span></div>'+
    '<div class="stat"><b>'+c.other+'</b><span>Unmatched lines</span></div>';
  byId('notesList').innerHTML=result.notes.map(function(n){return '<li>'+esc(n)+'</li>';}).join('');
  byId('warningsList').innerHTML=result.warnings.length
    ? result.warnings.map(function(w){return '<li>Line '+w.line+': '+esc(w.text)+'</li>';}).join('')
    : '<li>None of the flagged constructs (eval, async, lambda, decorators, comprehensions, yield, with, inheritance) were detected. That does not prove the code is simple or safe.</li>';
  byId('linesBody').innerHTML=result.lines.map(function(l){
    return '<tr><td>'+l.number+'</td><td class="code">'+esc(l.code)+'</td><td class="type">'+esc(l.type)+'</td><td>'+esc(l.explanation)+'</td></tr>';
  }).join('');
}

function renderHistory(){
  byId('historyList').innerHTML=historyItems.length ? historyItems.slice().reverse().map(function(h){
    return '<div class="historyItem"><span><strong>'+esc(h.title)+'</strong><br>'+esc(h.date)+' - '+esc(h.language)+
      ' - '+h.counts.lines+' lines, '+h.counts.functions+' function(s), '+h.counts.loops+' loop(s)</span>'+
      '<span class="btns"><button type="button" data-load="'+esc(h.id)+'">Load</button>'+
      '<button type="button" data-del="'+esc(h.id)+'">Delete</button></span></div>';
  }).join('') : '<p class="muted">No analyses saved yet.</p>';
  Array.prototype.forEach.call(byId('historyList').querySelectorAll('[data-load]'), function(btn){
    btn.addEventListener('click', function(){
      var item=historyItems.filter(function(h){return String(h.id)===btn.getAttribute('data-load');})[0];
      if (!item) return;
      byId('codeInput').value=item.code; byId('langSelect').value=item.language;
      updateLineCount(); doAnalyze(false);
    });
  });
  Array.prototype.forEach.call(byId('historyList').querySelectorAll('[data-del]'), function(btn){
    btn.addEventListener('click', function(){
      historyItems=historyItems.filter(function(h){return String(h.id)!==btn.getAttribute('data-del');});
      storageSet(historyItems); renderHistory();
    });
  });
}

function updateLineCount(){
  var v=byId('codeInput').value;
  byId('lineCount').textContent=(v?v.split('\n').length:0)+' lines, '+v.length+' characters';
}
function doAnalyze(save){
  var code=byId('codeInput').value;
  if (!code.trim()){ byId('errorMsg').textContent='Paste some code first, or load a sample.'; return null; }
  if (code.length>50000){ byId('errorMsg').textContent='That code is over 50,000 characters. Paste a smaller section.'; return null; }
  if (code.split('\n').length>1000){ byId('errorMsg').textContent='That code is over 1,000 lines. Paste a smaller section.'; return null; }
  byId('errorMsg').textContent='';
  var result=analyzeCode(code, byId('langSelect').value);
  renderResult(result);
  if (save!==false){
    var first=code.split('\n').filter(function(l){return l.trim();})[0]||'Untitled code';
    historyItems.push({ id:Date.now(), title:first.trim().slice(0,70),
      date:new Date().toISOString().slice(0,10), language:result.language,
      counts:result.counts, code:code });
    if (historyItems.length>20) historyItems=historyItems.slice(historyItems.length-20);
    if (!storageSet(historyItems))
      byId('errorMsg').textContent='Analysis done, but browser storage was unavailable, so it was not saved to history.';
    renderHistory();
  }
  return result;
}

function init(){
  byId('codeInput').value=SAMPLE_JS; updateLineCount();
  byId('codeInput').addEventListener('input', updateLineCount);
  byId('btnSampleJs').addEventListener('click', function(){ byId('codeInput').value=SAMPLE_JS; byId('langSelect').value='javascript'; updateLineCount(); });
  byId('btnSamplePy').addEventListener('click', function(){ byId('codeInput').value=SAMPLE_PY; byId('langSelect').value='python'; updateLineCount(); });
  byId('btnClear').addEventListener('click', function(){
    byId('codeInput').value=''; updateLineCount();
    byId('resultCard').hidden=true; byId('linesCard').hidden=true; byId('errorMsg').textContent='';
  });
  byId('btnAnalyze').addEventListener('click', function(){ doAnalyze(true); });
  byId('btnClearHistory').addEventListener('click', function(){ historyItems=[]; storageSet(historyItems); renderHistory(); });
  renderHistory();
}
if (typeof document!=='undefined') document.addEventListener('DOMContentLoaded', init);
if (typeof window!=='undefined') window.App269={analyzeCode:analyzeCode,detectLanguage:detectLanguage,SAMPLE_JS:SAMPLE_JS,SAMPLE_PY:SAMPLE_PY};
