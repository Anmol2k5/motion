// Preserve the public command. The production TypeScript controller uses
// parameter properties, so Node's built-in type transform (not a transpiler
// dependency) is needed by the real controller/native integration fixture.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const impl=fileURLToPath(new URL('test-native-impl.mjs',import.meta.url));
const child=spawnSync(process.execPath,['--experimental-transform-types',impl],{stdio:'inherit',shell:false});
if(child.error)throw child.error;
process.exitCode=child.status??1;
