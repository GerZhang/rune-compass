// Dependency-free packaging checks: manifest fields, entry point, icon assets and local imports.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const fail = []

function read(rel) {
  return readFileSync(join(root, rel), "utf8")
}

function manifestValue(manifest, key) {
  const match = new RegExp(`^${key}\\s*=\\s*"([^"]*)"`, "m").exec(manifest)
  return match ? match[1] : ""
}

const manifest = read("plugin.toml")
for (const key of ["id", "name", "version", "contract", "description", "entry", "license"]) {
  if (!manifestValue(manifest, key)) fail.push(`plugin.toml is missing "${key}"`)
}
if (manifestValue(manifest, "id") !== "compass") fail.push('plugin.toml id must be "compass"')
if (manifestValue(manifest, "contract") !== "1.22") fail.push('plugin.toml contract must be "1.22"')
if (!/^capabilities\s*=\s*\[\s*"server-write"\s*\]/m.test(manifest)) {
  fail.push('plugin.toml capabilities must stay ["server-write"]')
}
const entry = manifestValue(manifest, "entry")
if (!entry) {
  fail.push("plugin.toml entry is empty")
} else if (!existsSync(join(root, entry))) {
  fail.push(`entry point ${entry} does not exist`)
}

const pkg = JSON.parse(read("package.json"))
if (pkg.version !== manifestValue(manifest, "version")) {
  fail.push(`package.json version ${pkg.version} does not match plugin.toml ${manifestValue(manifest, "version")}`)
}
if (pkg.license !== manifestValue(manifest, "license")) {
  fail.push("package.json license does not match plugin.toml")
}

const iconsDir = join(root, "icons")
const icons = existsSync(iconsDir)
  ? readdirSync(iconsDir).filter((name) => name.endsWith(".svg")).sort()
  : []
for (const required of ["compass.svg", "compass-needle.svg"]) {
  if (!icons.includes(required)) fail.push(`icons/${required} is missing`)
}
for (const icon of icons) {
  if (statSync(join(iconsDir, icon)).size === 0) fail.push(`icons/${icon} is empty`)
}

function sourceFiles(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path))
    else if (name.endsWith(".ts")) out.push(path)
  }
  return out
}

let importCount = 0
for (const file of sourceFiles(join(root, "src"))) {
  const text = readFileSync(file, "utf8")
  for (const match of text.matchAll(/(?:from|import)\s+["'](\.\.?\/[^"']+)["']/g)) {
    importCount += 1
    const spec = match[1]
    const base = resolve(dirname(file), spec)
    const candidates = [base, `${base}.ts`, `${base}.js`, `${base}/index.ts`, `${base}/index.js`]
    if (!candidates.some((candidate) => existsSync(candidate) && statSync(candidate).isFile())) {
      fail.push(`${relative(root, file)}: unresolved import "${spec}"`)
    }
  }
}

if (fail.length) {
  console.error(fail.map((line) => `- ${line}`).join("\n"))
  process.exit(1)
}
console.log(`OK: manifest, entry, ${icons.length} icons, ${importCount} local imports`)
