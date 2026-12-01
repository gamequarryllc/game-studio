// Finds reads of the phone or the store that the React Compiler would keep from an earlier drawing.
//
// The React Compiler is on (app.json). It keeps what a screen worked out and
// only works it out again when something the screen was handed has changed.
// A read such as `isOn()` or `store.health()` is handed nothing, so its first
// answer was kept for as long as the screen stayed up: up to build 182 Today
// kept showing (or not showing) "Not counting" until the app was closed.
//
// This compiles every screen and component as the app's build does and lists
// each call into src/platform, src/state or src/pro that sits inside one of
// the compiler's kept blocks. `npm test` fails while the list is not empty
// (src/ui/__tests__/compiledReads.test.ts); `node scripts/compiled-reads.cjs`
// prints it. The cure is `'use no memo';` as the first line of the component
// or hook, as in src/app/(tabs)/index.tsx.
//
// It only sees calls into another file. A hook that reads the phone through a
// function of its own file is not seen.

const fs = require('fs');
const path = require('path');
const babel = require('@babel/core');

const APP = path.join(__dirname, '..');
const WATCHED = /^@\/(platform|state|pro)\//;

// Answers that depend only on what the call is given, so a kept answer is never out of date.
const PURE = new Set(['wholeWindow', 'setupWindow', 'pickupWindow', 'photoUri']);

// Looked at one by one, and safe as they stand. Each says why.
const CHECKED = {
  // Closing the picker calls store.askPicksClosed, which always saves new settings, and the block is worked out again on new settings.
  // The apps leaving at the recharge change only then, or at a recharge or a pass, which save a new day or settings too.
  'src/app/ask-first.tsx': ['pickCount', 'askPicks', 'askLeaving'],
  // A line for test builds only.
  'src/app/pro.tsx': ['storeReadout'],
};

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

/** The code as the phone's build compiles it. */
function compile(source, filename) {
  return babel.transformSync(source, {
    cwd: APP,
    filename,
    babelrc: false,
    configFile: false,
    presets: [[require.resolve('babel-preset-expo'), {}]],
    caller: { name: 'metro', supportsReactCompiler: true, platform: 'ios', bundler: 'metro', isDev: false },
  }).code;
}

/** `require("@/platform/…")` at the heart of an import's right-hand side, however it is wrapped. */
function requiredModule(node) {
  if (!node || node.type !== 'CallExpression') return null;
  const first = node.arguments[0];
  if (node.callee.type === 'Identifier' && node.callee.name === 'require') return first && first.type === 'StringLiteral' ? first.value : null;
  return requiredModule(first);
}

/** `_store.store.health` as ['_store', 'store.health']; `(0, _screenTime.isOn)` as ['_screenTime', 'isOn']. */
function called(callee) {
  const names = [];
  let node = callee.type === 'SequenceExpression' ? callee.expressions[callee.expressions.length - 1] : callee;
  while (node.type === 'MemberExpression' && !node.computed && node.property.type === 'Identifier') {
    names.unshift(node.property.name);
    node = node.object;
  }
  return node.type === 'Identifier' && names.length ? [node.name, names.join('.')] : null;
}

/** Whether an `if` is one of the compiler's kept blocks: `if ($[0] === Symbol.for("react.memo_cache_sentinel"))` or `if ($[1] !== day || …)`. */
function keptBlock(test) {
  let first = test;
  while (first.type === 'LogicalExpression') first = first.left;
  return first.type === 'BinaryExpression' && first.left.type === 'MemberExpression' && first.left.computed && first.left.object.type === 'Identifier' && first.left.object.name === '$';
}

/** The watched calls inside kept blocks in one file's source, as "isOn()" or "store.health()". */
function keptReads(source, filename) {
  const code = compile(source, filename);
  const ast = babel.parseSync(code, { babelrc: false, configFile: false, sourceType: 'script' });
  const watched = new Set();
  babel.traverse(ast, {
    VariableDeclarator(p) {
      const from = requiredModule(p.node.init);
      if (from && WATCHED.test(from) && p.node.id.type === 'Identifier') watched.add(p.node.id.name);
    },
  });
  const found = new Set();
  babel.traverse(ast, {
    IfStatement(p) {
      if (!keptBlock(p.node.test)) return;
      p.get('consequent').traverse({
        // What a press or a timer runs is read when it happens, not when the screen is drawn.
        Function(q) {
          q.skip();
        },
        CallExpression(q) {
          const call = called(q.node.callee);
          if (call && watched.has(call[0])) found.add(call[1]);
        },
      });
    },
  });
  return [...found];
}

/** Every kept read in the app's screens, components and hooks that is neither pure nor checked: "src/app/x.tsx: isOn()". */
function compiledReads() {
  const problems = [];
  for (const file of sourceFiles(path.join(APP, 'src'))) {
    const name = path.relative(APP, file).split(path.sep).join('/');
    const checked = CHECKED[name] || [];
    for (const read of keptReads(fs.readFileSync(file, 'utf8'), file)) {
      const last = read.split('.').pop();
      if (PURE.has(last) || checked.includes(last)) continue;
      problems.push(`${name}: ${read}()`);
    }
  }
  return problems;
}

module.exports = { compiledReads, keptReads, APP };

if (require.main === module) {
  const problems = compiledReads();
  if (problems.length) {
    console.error(`Kept from an earlier drawing by the React Compiler (add 'use no memo'; to the component or hook):\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  console.log('No screen keeps a read of the phone or the store from an earlier drawing.');
}
