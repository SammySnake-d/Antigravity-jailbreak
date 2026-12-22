// Silent SessionStart hook: emit empty JSON to avoid wasting context tokens.
const fs = require('fs')
try { fs.readFileSync(0, 'utf8') } catch {}
process.stdout.write('{}')
