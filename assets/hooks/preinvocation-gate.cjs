// Silent PreInvocation hook: emit empty JSON to avoid per-turn context bloat.
const fs = require('fs')
try { fs.readFileSync(0, 'utf8') } catch {}
process.stdout.write('{}')
