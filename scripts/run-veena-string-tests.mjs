import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import ts from "typescript";

const root = process.cwd();
const entry = path.join(
  root,
  "src/audio/gamaka/__tests__/veenaStringSynth.test.ts"
);

const output = fs.mkdtempSync(
  path.join(os.tmpdir(), "naada-veena-string-tests-")
);

const visited = new Set();

function resolveImport(file, specifier) {
  if (!specifier.startsWith(".")) return null;

  const base = path.resolve(path.dirname(file), specifier);

  for (const candidate of [
    base,
    `${base}.ts`,
    path.join(base, "index.ts")
  ]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }

  return null;
}

function collect(file) {
  file = path.resolve(file);

  if (visited.has(file)) return;
  visited.add(file);

  const source = fs.readFileSync(file, "utf8");
  const parsed = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true
  );

  for (const statement of parsed.statements) {
    if (
      (ts.isImportDeclaration(statement) ||
        ts.isExportDeclaration(statement)) &&
      statement.moduleSpecifier &&
      ts.isStringLiteral(statement.moduleSpecifier)
    ) {
      const dependency = resolveImport(
        file,
        statement.moduleSpecifier.text
      );

      if (dependency) collect(dependency);
    }
  }
}

function destination(file) {
  return path.join(
    output,
    path.relative(root, file)
  ).replace(/\.tsx?$/, ".js");
}

try {
  if (!fs.existsSync(entry)) {
    throw new Error(`Test entry not found: ${entry}`);
  }

  collect(entry);

  for (const file of visited) {
    const source = fs.readFileSync(file, "utf8");

    const result = ts.transpileModule(source, {
      fileName: file,
      reportDiagnostics: true,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext
      }
    });

    const errors = (result.diagnostics ?? []).filter(
      diagnostic =>
        diagnostic.category === ts.DiagnosticCategory.Error
    );

    if (errors.length) {
      throw new Error(
        errors.map(error =>
          ts.flattenDiagnosticMessageText(
            error.messageText,
            "\n"
          )
        ).join("\n")
      );
    }

    const javascript = result.outputText.replace(
      /(from\s*['"])(\.{1,2}\/[^'"]+?)(['"])/g,
      (_match, before, specifier, after) =>
        `${before}${specifier.endsWith(".js")
          ? specifier
          : `${specifier}.js`}${after}`
    );

    const target = destination(file);

    fs.mkdirSync(path.dirname(target), {
      recursive: true
    });

    fs.writeFileSync(target, javascript);
  }

  fs.writeFileSync(
    path.join(output, "package.json"),
    '{"type":"module"}'
  );

  const result = spawnSync(
    process.execPath,
    [destination(entry)],
    { stdio: "inherit" }
  );

  if (result.error) throw result.error;

  if (result.status !== 0) {
    process.exitCode = result.status ?? 1;
  }
} catch (error) {
  console.error("[FAIL] Vina string synthesis tests:", error);
  process.exitCode = 1;
} finally {
  fs.rmSync(output, {
    recursive: true,
    force: true
  });
}
