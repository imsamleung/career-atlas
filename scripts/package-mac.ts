import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { appRoot } from '../src/paths.ts'
import { atlasVersion } from '../src/version.ts'
import { verifyMac } from './verify-mac.ts'

if (process.platform !== 'darwin') throw new Error('請在 macOS 建置 App。')
const node = realpathSync(process.execPath)
const pinned = readFileSync(join(appRoot, '.nvmrc'), 'utf8').trim()
if (pinned !== process.versions.node) throw new Error('請先切換至 Node.js ' + pinned + ' 再封裝。')
const arch = process.arch === 'x64' ? 'x86_64' : process.arch
const name = 'Career Atlas'
const label = 'Career-Atlas-' + atlasVersion + '-macOS-' + arch
const releases = join(appRoot, 'releases')
mkdirSync(releases, { recursive: true })
if (!lstatSync(releases).isDirectory()) throw new Error('releases 必須是普通目錄。')
const out = mkdtempSync(join(releases, label + '-'))
const bundle = join(out, name + '.app')
const contents = join(bundle, 'Contents')
const bin = join(contents, 'MacOS', 'CareerAtlas')
const runtime = join(contents, 'Helpers', 'atlas-node')
const resources = join(contents, 'Resources')
function copy(from: string, to: string) {
  if (!lstatSync(from).isFile()) throw new Error('意外的檔案類型 · ' + from)
  mkdirSync(dirname(to), { recursive: true })
  copyFileSync(from, to)
}
function include(path: string) {
  copy(join(appRoot, path), join(resources, path))
}
function run(command: string, ...args: string[]) {
  execFileSync(command, args, { cwd: appRoot, stdio: ['ignore', 'ignore', 'inherit'] })
}
function icon() {
  const dir = join(out, 'Atlas.iconset')
  mkdirSync(dir)
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const pixels = String(size * scale)
      const file = join(dir, `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`)
      run(
        '/usr/bin/sips',
        '-s',
        'format',
        'png',
        '-z',
        pixels,
        pixels,
        'dashboard/src/atlas.svg',
        '--out',
        file,
      )
    }
  }
  run('/usr/bin/iconutil', '-c', 'icns', dir, '-o', join(resources, 'Atlas.icns'))
  rmSync(dir, { recursive: true })
}
function assemble() {
  // An explicit list prevents local configuration, tests and saved records
  // from being bundled. No personal directory or Git metadata is needed.
  const modules = [
    'cli',
    'http',
    'paths',
    'server',
    'service',
    'version',
    'core/checks',
    'core/disclosure',
    'core/edit',
    'core/exchange',
    'core/fingerprint',
    'core/intake',
    'core/library',
    'core/review',
    'core/schema',
    'core/search',
    'core/selection',
    'core/snapshot',
    'core/validation',
    'shared/canonical',
    'shared/compose',
    'shared/entry',
    'shared/model',
    'shared/transfer',
    'storage/backup',
    'storage/editions',
    'storage/sqlite',
    'storage/workspace',
  ]
  for (const item of modules) include('src/' + item + '.ts')
  for (const item of [
    'src/storage/report.sql',
    'dashboard/dist/index.html',
    'examples/library.ts',
    'examples/first.atlas.json',
    'examples/extend.atlas.json',
    'examples/demo.atlas.json',
    'schema/atlas-v1.schema.json',
  ])
    include(item)
  for (const asset of readdirSync(join(appRoot, 'dashboard/dist/assets'))) {
    if (!/^[\w-]+\.(js|css|woff2|svg)$/.test(asset)) throw new Error('未知的建置檔案 · ' + asset)
    include('dashboard/dist/assets/' + asset)
  }
  writeFileSync(
    join(resources, 'package.json'),
    JSON.stringify({ name: 'career-atlas', type: 'module', version: atlasVersion, private: true }),
  )
  copy(node, runtime)
  const license = join(dirname(node), '..', 'LICENSE')
  if (!existsSync(license)) throw new Error('找不到 Node.js 授權檔案。請使用官方 Node.js 發行檔。')
  copy(license, join(resources, 'Licenses', 'Node.txt'))
  for (const pkg of [
    'zod',
    'react',
    'react-dom',
    'scheduler',
    'lucide-react',
    '@fontsource-variable/inter',
  ]) {
    copy(
      join(appRoot, 'node_modules', pkg, 'LICENSE'),
      join(resources, 'Licenses', pkg.replace('/', '-') + '.txt'),
    )
  }
  include('node_modules/zod/package.json')
  include('node_modules/zod/index.js')
  for (const part of ['core', 'classic', 'locales', 'mini']) {
    const dir = join('node_modules/zod/v4', part)
    for (const f of readdirSync(join(appRoot, dir))) if (f.endsWith('.js')) include(join(dir, f))
  }
  // Some ZIP readers assume a legacy filename encoding when ditto omits the
  // UTF-8 flag. Keep archive names ASCII, including the Chinese user guide.
  copy(join(appRoot, 'scripts/macos/Guide.txt'), join(resources, 'Guide.txt'))
  icon()
  mkdirSync(dirname(bin), { recursive: true })
  run(
    '/usr/bin/xcrun',
    'swiftc',
    '-swift-version',
    '5',
    '-warnings-as-errors',
    '-O',
    '-target',
    arch + '-apple-macosx13.0',
    'scripts/macos/main.swift',
    '-o',
    bin,
  )
  writeFileSync(
    join(contents, 'Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>CareerAtlas</string>
<key>CFBundleIdentifier</key><string>local.careeratlas.desktop</string>
<key>CFBundleName</key><string>${name}</string>
<key>CFBundleDisplayName</key><string>${name}</string>
<key>CFBundleShortVersionString</key><string>${atlasVersion}</string>
<key>CFBundleVersion</key><string>${atlasVersion}</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleIconFile</key><string>Atlas</string>
<key>LSMinimumSystemVersion</key><string>13.0</string>
<key>LSUIElement</key><true/>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>\n`,
  )
  run('/usr/bin/plutil', '-lint', join(contents, 'Info.plist'))
  run('/usr/bin/codesign', '--force', '--sign', '-', '--timestamp=none', runtime)
  run('/usr/bin/codesign', '--force', '--sign', '-', '--timestamp=none', bundle)
  run('/usr/bin/codesign', '--verify', '--deep', '--strict', bundle)
}
try {
  assemble()
  const archive = join(out, label + '.zip')
  run('/usr/bin/ditto', '-c', '-k', '--sequesterRsrc', '--keepParent', bundle, archive)
  // Exercise the actual deliverable away from the checkout so that an
  // incomplete bundle cannot silently resolve dependencies from this repo.
  const extracted = mkdtempSync(join(tmpdir(), 'atlas-unpack-'))
  try {
    run('/usr/bin/ditto', '-x', '-k', archive, extracted)
    const installed = join(extracted, name + '.app')
    run('/usr/bin/codesign', '--verify', '--deep', '--strict', installed)
    await verifyMac(installed)
  } finally {
    rmSync(extracted, { recursive: true, force: true })
  }
  console.log('App · ' + bundle + '\nZIP · ' + archive)
} catch (e) {
  rmSync(out, { recursive: true, force: true })
  throw e
}
