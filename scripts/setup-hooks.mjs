// Turn on the repository's hooks after npm install. Skipped outside a checkout, such as an installed plugin.
import {existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
if(existsSync('.git'))execFileSync('git',['config','core.hooksPath','.githooks']);
