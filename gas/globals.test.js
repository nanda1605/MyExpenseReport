// Apps Script puts every file into ONE global namespace, so top-level names must be unique.
// clasp also names each Apps Script file after the local file without its extension,
// so `foo.js` and `foo.gs` would become the same file.
const fs = require('node:fs');
const path = require('node:path');
const acorn = require('acorn');

// Every name a declaration pattern binds: `a`, `{ a, b: c, ...d }`, `[e, f = 1]`.
function boundNames(pattern) {
  if (!pattern) return [];
  switch (pattern.type) {
    case 'Identifier':
      return [pattern.name];
    case 'ObjectPattern':
      return pattern.properties.flatMap((p) => boundNames(p.type === 'RestElement' ? p.argument : p.value));
    case 'ArrayPattern':
      return pattern.elements.flatMap(boundNames);
    case 'AssignmentPattern':
      return boundNames(pattern.left);
    case 'RestElement':
      return boundNames(pattern.argument);
    default:
      throw new Error(`Unhandled pattern type ${pattern.type}`);
  }
}

function topLevelNames(source) {
  const { body } = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'script' });
  return body.flatMap((node) => {
    if (node.type === 'VariableDeclaration') return node.declarations.flatMap((d) => boundNames(d.id));
    if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') return [node.id.name];
    return [];
  });
}

function duplicates(entries) {
  const owners = new Map();
  for (const [key, file] of entries) owners.set(key, [...(owners.get(key) ?? []), file]);
  return [...owners].filter(([, files]) => files.length > 1);
}

function duplicateNames(files) {
  return duplicates(Object.entries(files).flatMap(([file, source]) => topLevelNames(source).map((n) => [n, file])));
}

function duplicateFileNames(fileNames) {
  return duplicates(fileNames.map((f) => [path.parse(f).name, f]));
}

// The files clasp pushes (keep in step with .claspignore).
function pushedFiles() {
  const names = fs.readdirSync(__dirname).filter((f) => /\.(gs|js)$/.test(f) && !f.endsWith('.test.js'));
  return Object.fromEntries(names.map((f) => [f, fs.readFileSync(path.join(__dirname, f), 'utf8')]));
}

describe('Apps Script global namespace', () => {
  it('detects a name declared in two files', () => {
    const files = { 'a.js': 'const A = 1; function f() {}', 'b.gs': 'function f() {} const B = 2;' };
    expect(duplicateNames(files)).toEqual([['f', ['a.js', 'b.gs']]]);
  });

  it('checks every name a destructuring declaration binds', () => {
    const files = {
      'a.js': 'const { x, y: renamed, ...rest } = {};',
      'b.js': 'const [first, , second = 1, ...others] = []; let renamed, x;',
    };
    expect(duplicateNames(files)).toEqual([
      ['x', ['a.js', 'b.js']],
      ['renamed', ['a.js', 'b.js']],
    ]);
  });

  it('has no duplicate top-level names', () => {
    expect(duplicateNames(pushedFiles())).toEqual([]);
  });
});

describe('Apps Script file names', () => {
  it('detects two files that differ only by extension', () => {
    expect(duplicateFileNames(['auth.js', 'auth.gs', 'authGas.gs'])).toEqual([['auth', ['auth.js', 'auth.gs']]]);
  });

  it('has no two pushed files with the same name', () => {
    expect(duplicateFileNames(Object.keys(pushedFiles()))).toEqual([]);
  });
});
