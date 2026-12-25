# 269 Code Explainer UI - AI

A local code structure explainer for JavaScript and Python: paste code
and get a summary, complexity notes, unsupported-construct warnings and
a line-by-line explanation. Runs fully offline.

## Honest label
This is a local, pattern-based analyser. It is not a cloud LLM and not
a compiler. It matches text patterns line by line, so it can describe
structure but cannot know what your code is for, whether it is
correct, or what it will output. Unusual syntax may be misread or
flagged as unsupported. Treat every explanation as a reading aid, not
a verdict.

## Features
- Language choice: JavaScript, Python, or auto-detect with the
  detection scores shown so you can see why it chose
- Seeded JavaScript and Python samples, each with a function, a loop,
  a conditional, variables and a return
- Structure summary: non-empty lines, functions, loops with maximum
  nesting, conditionals, variables, returns, function calls and
  unmatched lines, plus the function and variable names found
- Line-by-line table: line number, exact code, detected type and a
  plain-language explanation of what that kind of line does
- Complexity notes: loop nesting translated into rough growth
  (O(1), O(n), O(n squared) and deeper), branch counts, possible
  recursion, missing returns and maximum nesting depth
- Unsupported or risky constructs flagged with line numbers: eval and
  exec, async and await, lambda, decorators, list comprehensions,
  yield, with statements and class inheritance
- Analysis history (last 20) saved in localStorage (guarded), with
  load and delete; loading restores the code and re-runs the analysis
- Validation: empty input rejected, input capped at 50,000 characters
  and 1,000 lines; pasted code is escaped before display so markup in
  it cannot run in the page

## How to run
Open index.html in any browser. No server, no network, no build step.
Works from file:// offline.

## How the analysis works
1. Language detection scores simple signals (def, print, True for
   Python; function, const, console.log, arrow functions for
   JavaScript) and picks the higher score unless you choose manually.
2. Each non-empty line has string contents and trailing comments
   stripped, so keywords inside quotes or comments do not trigger
   patterns. This stripping is approximate, not a real lexer.
3. The stripped line is tested against an ordered pattern list:
   comment, import, class, function, loop, conditional, return, error
   handling, loop control, output, variable, function call, block end,
   ternary, and finally Other.
4. Nesting depth comes from indentation in Python and brace depth in
   JavaScript. A stack of open loops gives the maximum loop nesting,
   which drives the complexity note.
5. Recursion is guessed when a defined function name is called on a
   line that is not its own definition.

## Honest limits
- No parsing, no execution, no type checking. Broken code gets the
  same confident-looking structure report as working code.
- Multi-line expressions, chained calls, methods inside classes,
  destructuring, generators and metaprogramming are read poorly or
  labelled Other.
- Complexity notes are rough growth guesses from loop nesting only.
  A loop over 3 fixed items is not really O(n), and a single library
  call can hide heavy work.
- It cannot explain intent, naming quality, bugs, security, or what
  the program outputs. For that, run the code and read it yourself.
- History lives only in this browser.

Built by MITHAIGHAR TOUFIQ
